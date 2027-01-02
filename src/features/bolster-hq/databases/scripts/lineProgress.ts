import {
  type Extension,
  RangeSet,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type Text,
} from "@codemirror/state";
import { color } from "@codemirror/theme-one-dark";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  GutterMarker,
  gutter,
  WidgetType,
} from "@codemirror/view";
import type { DbStatement } from "../types";
import { howItWent } from "./words";

/* How a run goes, on the lines of the script itself: a mark beside each statement, the one
   that runs now lit up, and after each what it took and did. An error stands below the
   statement that has it. HQ used to say nothing at all until a whole script was done. */

export interface Progress {
  /** Another one for each run. */
  key: string;
  /** What ran. */
  text: string;
  statements: readonly DbStatement[];
}

/** Shows a run, or none. Nothing shows when the script is no longer the one that ran,
    because the lines would be wrong. What is typed during the run moves the marks along. */
export const showProgress = StateEffect.define<Progress | null>();

type Place = Pick<DbStatement, "from" | "to">;

interface Shown {
  key: string;
  statements: readonly DbStatement[];
  /** Where each of them is now. */
  places: readonly Place[];
  marks: RangeSet<GutterMarker>;
  lines: DecorationSet;
}

type Status = DbStatement["status"];

/** Several can begin on one line. Then it says the worst, or what goes on. */
const ORDER: readonly Status[] = ["failed", "running", "waiting", "done"];

const PATHS: Partial<Record<Status, string>> = {
  done: "M3 8.5 6.5 12 13 4.5",
  failed: "M4 4 12 12M12 4 4 12",
};
const SAYS: Record<Status, string> = {
  waiting: "Waits for the ones before it",
  running: "Running",
  done: "Done",
  failed: "Failed",
};

class Mark extends GutterMarker {
  constructor(readonly status: Status) {
    super();
  }
  eq(other: Mark) {
    return other.status === this.status;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = `hq-run-mark hq-run-${this.status}`;
    el.title = SAYS[this.status];
    const path = PATHS[this.status];
    if (path)
      el.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${path}"/></svg>`;
    // It has no words in it, and only Tailwind knows who wants no motion.
    else if (this.status === "running")
      el.className += " animate-spin motion-reduce:animate-none";
    return el;
  }
}
const MARKS = Object.fromEntries(
  ORDER.map((status) => [status, new Mark(status)]),
) as Record<Status, Mark>;

class Said extends WidgetType {
  constructor(
    readonly text: string,
    readonly failed: boolean,
  ) {
    super();
  }
  eq(other: Said) {
    return other.text === this.text && other.failed === this.failed;
  }
  toDOM() {
    const el = document.createElement(this.failed ? "div" : "span");
    el.className = this.failed ? "hq-run-error" : "hq-run-said";
    if (this.failed) el.setAttribute("role", "alert");
    el.textContent = this.text;
    return el;
  }
}

const ofLine = Object.fromEntries(
  ORDER.map((status) => [
    status,
    Decoration.line({ class: `hq-run-line-${status}` }),
  ]),
) as Record<Status, Decoration>;

function drawn(
  doc: Text,
  statements: readonly DbStatement[],
  places: readonly Place[],
): Pick<Shown, "marks" | "lines"> {
  /** By the line they begin on, in the order of the script. */
  const groups = new Map<number, { to: number; of: DbStatement[] }>();
  statements.forEach((statement, i) => {
    const { from, to } = places[i];
    // Somebody deleted it meanwhile.
    if (from >= to) return;
    const line = doc.lineAt(from).from;
    const group = groups.get(line);
    if (group) {
      group.to = Math.max(group.to, to);
      group.of.push(statement);
    } else groups.set(line, { to, of: [statement] });
  });

  const marks = new RangeSetBuilder<GutterMarker>();
  const decorations: ReturnType<Decoration["range"]>[] = [];
  for (const [from, { to, of }] of groups) {
    const status = ORDER.find((s) => of.some((it) => it.status === s));
    if (!status) continue;
    marks.add(from, from, MARKS[status]);
    for (let at = from; at <= to; ) {
      const line = doc.lineAt(at);
      decorations.push(ofLine[status].range(line.from));
      at = line.to + 1;
    }
    const end = doc.lineAt(to).to;
    const went = howItWent(of);
    if (went)
      decorations.push(
        Decoration.widget({ widget: new Said(went, false), side: 1 }).range(
          end,
        ),
      );
    for (const { error } of of)
      if (error)
        decorations.push(
          Decoration.widget({
            widget: new Said(error, true),
            side: 2,
            block: true,
          }).range(end),
        );
  }
  return { marks: marks.finish(), lines: Decoration.set(decorations, true) };
}

const shown = StateField.define<Shown | null>({
  create: () => null,
  update(before, tr) {
    let now = before;
    if (now && tr.docChanged) {
      const places = now.places.map(({ from, to }) => ({
        from: tr.changes.mapPos(from, 1),
        to: tr.changes.mapPos(to, -1),
      }));
      now = { ...now, places, ...drawn(tr.newDoc, now.statements, places) };
    }
    for (const effect of tr.effects) {
      if (!effect.is(showProgress)) continue;
      const { key, text, statements } = effect.value ?? {};
      if (!key || !statements) now = null;
      else {
        const places =
          now?.key === key && now.places.length === statements.length
            ? now.places
            : tr.newDoc.toString() === text
              ? statements.map(({ from, to }) => ({ from, to }))
              : null;
        now = places && {
          key,
          statements,
          places,
          ...drawn(tr.newDoc, statements, places),
        };
      }
    }
    return now;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (it) => it?.lines ?? Decoration.none),
});

/** Where the statement is that runs now or failed, while the marks show. */
export function activePlace(view: EditorView): number | null {
  const it = view.state.field(shown);
  const i = it?.statements.findIndex(
    (s) => s.status === "running" || s.status === "failed",
  );
  return it && i !== undefined && i >= 0 ? it.places[i].from : null;
}

/* The editor is dark in both looks of HQ, so these are the colors of its own theme. */
const tint = (of: string, part: number) =>
  `color-mix(in srgb, ${of} ${part}%, transparent)`;

const look = EditorView.theme({
  ".hq-run-gutter": { width: "22px" },
  ".hq-run-gutter .cm-gutterElement": {
    display: "grid",
    placeItems: "center",
  },
  ".hq-run-mark": { display: "block", width: "13px", height: "13px" },
  ".hq-run-mark svg": {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.6",
    strokeLinecap: "round",
    strokeLinejoin: "round",
  },
  ".hq-run-done": { color: color.sage },
  ".hq-run-failed": { color: color.coral },
  ".hq-run-waiting": {
    width: "5px",
    height: "5px",
    borderRadius: "50%",
    background: color.stone,
  },
  ".hq-run-running": {
    borderRadius: "50%",
    border: `1.6px solid ${tint(color.malibu, 30)}`,
    borderTopColor: color.malibu,
  },
  ".hq-run-line-running": { background: tint(color.malibu, 16) },
  ".hq-run-line-failed": { background: tint(color.coral, 14) },
  ".hq-run-said": {
    marginLeft: "24px",
    fontSize: "11px",
    color: color.stone,
    userSelect: "none",
  },
  ".hq-run-error": {
    padding: "4px 12px 8px",
    // Or a long one would make the whole script as wide as itself.
    contain: "inline-size",
    fontFamily: "var(--b-font-body)",
    fontSize: "12px",
    whiteSpace: "pre-wrap",
    color: color.coral,
    background: tint(color.coral, 14),
  },
});

export const lineProgress: Extension = [
  shown,
  gutter({
    class: "hq-run-gutter",
    markers: (view) => view.state.field(shown)?.marks ?? RangeSet.empty,
  }),
  look,
];
