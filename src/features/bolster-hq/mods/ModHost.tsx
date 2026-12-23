import {
  Component,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { ModProcess } from "./runtime/ModProcess";
import { type RenderContext, renderTree } from "./runtime/renderTree";
import { seesScreen } from "./runtime/sdk";
import {
  isBroken,
  type ModNode,
  type ModPageSpec,
  type ModProps,
  type RunningMod,
  winner,
} from "./types";
import { MODS_OFF, runningMods, useMods } from "./useMods";
import { useSees } from "./useSees";

interface ActiveMod extends RunningMod {
  process: ModProcess;
}

const ActiveMods = createContext<ActiveMod[]>([]);

/* Runs the person's mods and gives each ModSlot what to draw. Mods draw and
   style nothing while Settings is open, so the place that turns them off always
   works. They keep running, so nothing is lost on the way back. */
export function ModHost({ children }: { children: ReactNode }) {
  const mods = useMods((s) => s.mods);
  const userId = useBolsterHqStore((s) => s.currentUserId);
  const paused = useBolsterHqStore((s) => s.view === "settings");
  const [active, setActive] = useState<ActiveMod[]>([]);
  const processes = useRef(new Map<string, ActiveMod>());

  const wanted = useMemo(
    () => (MODS_OFF ? [] : runningMods(mods, userId)),
    [mods, userId],
  );

  useEffect(() => {
    const running = processes.current;
    const keep = new Set<string>();
    const next = wanted.map((mod) => {
      // Any change to a mod restarts it. Everything else keeps running.
      const key = JSON.stringify(mod);
      keep.add(key);
      const existing = running.get(key);
      if (existing) return existing;
      const { addProblem, clearProblem } = useMods.getState();
      clearProblem(mod.id);
      const started = {
        ...mod,
        process: new ModProcess(mod, (message, broken) =>
          addProblem(mod.id, message, broken),
        ),
      };
      running.set(key, started);
      return started;
    });
    for (const [key, { process }] of running) {
      if (keep.has(key)) continue;
      process.stop();
      running.delete(key);
    }
    setActive(next);
  }, [wanted]);

  useEffect(() => {
    const running = processes.current;
    return () => {
      for (const { process } of running.values()) process.stop();
      running.clear();
    };
  }, []);

  return (
    <ActiveMods.Provider value={paused ? [] : active}>
      {!paused && active.map((mod) => <ModStyles key={mod.id} mod={mod} />)}
      {children}
    </ActiveMods.Provider>
  );
}

/* The server has already refused anything that loads or leaves its scope. The
   parts of HQ that control mods stay out of reach of a restyle: `data-mod-safe`
   keeps its rules out, and `b-own-colors` the variables it changes. */
function ModStyles({ mod: { id, manifest } }: { mod: RunningMod }) {
  const variables = Object.entries(useMods((s) => s.styles[id]) ?? {});
  return (
    <style>
      {`@scope (.bolster-hq-root) to ([data-mod-safe]) {\n${manifest.appCss}\n}
@scope ([data-mod="${id}"]) {\n${manifest.css}\n}
.bolster-hq-root {\n${variables
        // HQ sets these again for dark mode, with more weight.
        .map(([name, value]) => `${name}: ${value} !important;`)
        .join("\n")}\n}`}
    </style>
  );
}

/** The mods that are running and may draw now, oldest first. */
export const useActiveMods = () => useContext(ActiveMods);

interface DrawingProps extends RenderContext {
  tree: ModNode[];
  onError: (message: string) => void;
}
const Drawing = ({ tree, ...ctx }: DrawingProps) => renderTree(tree, ctx);

/** What a mod sent, drawn. It can send anything, and what cannot be drawn used to
    take all of HQ down with it. Now that part stays empty until its next drawing. */
class SafeDrawing extends Component<DrawingProps, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  componentDidCatch(err: Error) {
    this.props.onError(err.message);
  }
  componentDidUpdate(before: DrawingProps) {
    if (this.state.failed && before.tree !== this.props.tree)
      this.setState({ failed: false });
  }
  render() {
    return this.state.failed ? null : <Drawing {...this.props} />;
  }
}

/**
 * One component of a mod.
 *
 * While a private conversation or file is open that it may not see, it gets clicks and
 * ticks only: its text fields and lists are off, and it does not hear where the mouse
 * goes. A mod's app_css can put its own field over HQ's message box, and used to get
 * what was meant for a colleague.
 */
export function ModMount({
  mod,
  component,
  props,
  fill,
}: {
  mod: ActiveMod;
  component: string;
  props: ModProps;
  fill?: boolean;
}) {
  const { process } = mod;
  const mayType = useSees(() => seesScreen(mod));
  const [tree, setTree] = useState<ModNode[]>([]);
  const handle = useRef<ReturnType<ModProcess["mount"]> | null>(null);
  const latest = useRef(props);
  const propsKey = JSON.stringify(props);

  useEffect(() => {
    const mounted = process.mount({
      component,
      props: latest.current,
      onTree: setTree,
    });
    handle.current = mounted;
    return () => mounted.unmount();
  }, [process, component]);
  useEffect(() => {
    const next = JSON.parse(propsKey) as ModProps;
    if (JSON.stringify(latest.current) === propsKey) return;
    latest.current = next;
    handle.current?.update(next);
  }, [propsKey]);

  if (tree.length === 0 && !fill) return null;
  return (
    <div
      data-mod={mod.id}
      className={fill ? "h-full overflow-y-auto b-scroll" : undefined}
      // Clips what the mod draws to its own box. Set here, where the mod's
      // stylesheet cannot undo it. Its app_css can still move that box.
      style={{ contain: "layout paint" }}
      ref={(el) => {
        el?.style.setProperty("contain", "layout paint", "important");
      }}
    >
      <SafeDrawing
        tree={tree}
        linkHosts={mod.manifest.linkHosts}
        mayType={mayType}
        send={(type, handler, detail) =>
          handle.current?.event(type, handler, detail)
        }
        onError={(message) =>
          useMods.getState().addProblem(mod.id, message, component)
        }
      />
    </div>
  );
}

/** Every page the running mods add, in the order they were made. */
export const useModPages = () =>
  useContext(ActiveMods).flatMap((mod) =>
    mod.manifest.pages.map((page) => ({
      mod,
      page,
      key: `${mod.id}/${page.id}`,
    })),
  );

/** The page a mod added, opened from the sidebar. */
export function ModPage() {
  const activePage = useBolsterHqStore((s) => s.activeModPage);
  const found = useModPages().find(({ key }) => key === activePage);
  if (!found)
    return (
      <div className="h-full grid place-items-center text-sm">
        This page is not available.
      </div>
    );
  return (
    <ModMount
      key={found.key}
      mod={found.mod}
      component={found.page.component}
      props={{}}
      fill
    />
  );
}

/** A built-in screen, or the mod page that stands in for it. */
export function ReplaceableView({
  view,
  children,
}: {
  view: NonNullable<ModPageSpec["replaces"]>;
  children: ReactNode;
}) {
  const problems = useMods((s) => s.problems);
  // The built-in screen comes back when the mod breaks.
  const found = winner(
    useModPages().filter(
      ({ page, mod }) =>
        page.replaces === view && !isBroken(problems[mod.id], page.component),
    ),
  );
  if (!found) return children;
  return (
    <ModMount
      key={found.key}
      mod={found.mod}
      component={found.page.component}
      props={{}}
      fill
    />
  );
}
