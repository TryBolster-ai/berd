import type { ReactNode } from "react";
import { ModMount, useActiveMods } from "./ModHost";
import { maySee } from "./runtime/sdk";
import { isBroken, type ModAnchorName, type ModProps, winner } from "./types";
import { useMods } from "./useMods";
import { useSees } from "./useSees";

/** Above every screen, so a mod stays there and is only not told which channel. */
const ON_EVERY_SCREEN: ModAnchorName = "page.top";

/**
 * A part of HQ that mods can add to or take over. `children` is what HQ has there;
 * without any, the spot stays empty until a mod adds something.
 *
 * Every mod's additions show, in the order the mods were made. Only one mod can
 * stand in for the built-in part, and that part comes back when the mod breaks.
 *
 * In a private channel or on a private page only mods the person wrote
 * themselves draw. A colleague's used to: standing in for the message box, it got
 * to see what was typed there.
 */
export function ModSlot({
  name,
  props = {},
  children = null,
}: {
  name: ModAnchorName;
  props?: ModProps;
  children?: ReactNode;
}) {
  const problems = useMods((s) => s.problems);
  const mods = useActiveMods();
  const allowed = new Set(
    useSees(() =>
      mods
        .filter((mod) => maySee(mod, props))
        .map((mod) => mod.id)
        .join(),
    ).split(","),
  );
  const here = mods.flatMap((mod) => {
    if (!allowed.has(mod.id) && name !== ON_EVERY_SCREEN) return [];
    const { channelId: _channel, filePath: _file, ...rest } = props;
    return mod.manifest.inject
      .filter(({ anchor }) => anchor === name)
      .map(({ position, component }) => ({
        mod,
        position,
        component,
        props: allowed.has(mod.id) ? props : rest,
      }));
  });
  const draw = (position: string) =>
    here
      .filter((i) => i.position === position)
      .map(({ mod, component, props }) => (
        <ModMount
          key={`${mod.id}/${component}`}
          mod={mod}
          component={component}
          props={props}
        />
      ));
  const instead = winner(
    here.filter(
      (i) =>
        i.position === "replace" && !isBroken(problems[i.mod.id], i.component),
    ),
  );
  return (
    <>
      {draw("before")}
      {draw("prepend")}
      {instead ? (
        <ModMount
          key={`${instead.mod.id}/${instead.component}`}
          mod={instead.mod}
          component={instead.component}
          props={instead.props}
        />
      ) : (
        children
      )}
      {draw("append")}
      {draw("after")}
    </>
  );
}
