import type { ReactNode } from "react";
import { ModMount, useActiveMods } from "./ModHost";
import { type ModAnchorName, type ModProps, winner } from "./types";
import { useMods } from "./useMods";

/**
 * A part of HQ that mods can add to or take over. `children` is what HQ has there;
 * without any, the spot stays empty until a mod adds something.
 *
 * Every mod's additions show, in the order the mods were made. Only one mod can
 * stand in for the built-in part, and that part comes back when the mod breaks.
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
  const here = useActiveMods().flatMap((mod) =>
    mod.manifest.inject
      .filter((i) => i.anchor === name)
      .map(({ position, component }) => ({ mod, position, component })),
  );
  const draw = (position: string) =>
    here
      .filter((i) => i.position === position)
      .map(({ mod, component }) => (
        <ModMount
          key={`${mod.id}/${component}`}
          mod={mod}
          component={component}
          props={props}
        />
      ));
  const instead = winner(
    here.filter((i) => i.position === "replace" && !problems[i.mod.id]),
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
          props={props}
        />
      ) : (
        children
      )}
      {draw("append")}
      {draw("after")}
    </>
  );
}
