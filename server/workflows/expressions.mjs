/**
 * The small language workflows use to pass data between steps:
 * `{{trigger.title}}` and `{{steps.issue.url}}`.
 *
 * It only looks values up. It runs no code, because anyone who can edit a
 * workflow, including an agent, writes these. A missing value renders as empty
 * text, so an optional form field never stops a run.
 */
const TOKEN = /\{\{\s*([\w.-]+)\s*\}\}/g;
const ONLY_TOKEN = /^\{\{\s*([\w.-]+)\s*\}\}$/;

function lookup(path, context) {
  let value = context;
  for (const key of path.split(".")) {
    if (
      value === null ||
      typeof value !== "object" ||
      !Object.hasOwn(value, key)
    )
      return undefined;
    value = value[key];
  }
  return value;
}

function toText(value) {
  if (value === undefined || value === null) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** A string that is only one token keeps the value's type, such as a number. */
export function render(value, context) {
  if (typeof value === "string") {
    const only = value.match(ONLY_TOKEN);
    if (only) return lookup(only[1], context) ?? "";
    return value.replace(TOKEN, (_, path) => toText(lookup(path, context)));
  }
  if (Array.isArray(value)) return value.map((v) => render(v, context));
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, render(v, context)]),
    );
  }
  return value;
}

export const CONDITION_OPS = {
  equals: (a, b) => a.toLowerCase() === b.toLowerCase(),
  not_equals: (a, b) => a.toLowerCase() !== b.toLowerCase(),
  contains: (a, b) => a.toLowerCase().includes(b.toLowerCase()),
  is_empty: (a) => a.trim() === "",
  is_not_empty: (a) => a.trim() !== "",
};

/** All conditions must hold. Text compares without case, as people type it. */
export function conditionsMet(conditions, context) {
  return (conditions ?? []).every(({ left, op, right }) =>
    CONDITION_OPS[op](
      toText(render(left ?? "", context)),
      toText(render(right ?? "", context)),
    ),
  );
}
