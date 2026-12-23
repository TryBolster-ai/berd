import type { Command, Transaction } from "@tiptap/pm/state";
import { flipToggles } from "../looks/openToggles";
import { isToggle, type Unit } from "../model/units";
import { addLine } from "../select/keys";
import { chosenUnits } from "../select/chosen";
import { step } from "./step";

const isTodo = ({ node }: Unit) => node.type.name === "taskItem";

/** Ticks all of them, or takes the ticks away when all have one. */
function tickAll(tr: Transaction, todos: Unit[]) {
  const checked = todos.some((u) => !u.node.attrs.checked);
  for (const { pos } of todos) tr.setNodeAttribute(pos, "checked", checked);
}

const change = step((tr, state) => {
  const units = chosenUnits(state);
  const todos = units.filter(isTodo);
  if (todos.length > 0) tickAll(tr, todos);
  // The only key that always leads out of code, wherever the caret is in it.
  else if (units.length === 1 && units[0].node.type.spec.code)
    addLine(tr, units[0], "below");
  // Used up either way, or the browser would break the line.
  return true;
});

/** Mod+Enter ticks a to-do, opens or closes a toggle, and leads out of code. */
export const act: Command = (state, dispatch, view) => {
  const toggles = chosenUnits(state).filter((u) => isToggle(u.node));
  if (toggles.length === 0) return change(state, dispatch, view);
  if (dispatch)
    flipToggles(
      state,
      dispatch,
      toggles.map((u) => u.node),
    );
  return true;
};
