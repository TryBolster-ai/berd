import {
  createElement,
  type ReactNode,
  type SyntheticEvent,
  useState,
} from "react";
import { FaIcon, type FaIconName } from "../../components/FaIcon";
import type { ModNode } from "../types";

/* Turns what a mod describes into real elements. Only what is named here gets
   through: a mod can draw anything, but not run script, load an address, open a
   dialog above the app, or draw a password field. */
const TAGS = new Set(
  (
    "a article aside b blockquote br button caption code col colgroup dd details div dl dt em fieldset figcaption figure footer form " +
    "h1 h2 h3 h4 h5 h6 header hr i img input kbd label legend li main mark meter nav ol optgroup option output p pre progress s section " +
    "select small span strong sub summary sup table tbody td textarea tfoot th thead time tr u ul " +
    "svg g path rect circle ellipse line polyline polygon text tspan defs linearGradient radialGradient stop clipPath"
  ).split(" "),
);
const VOID_TAGS = new Set(["br", "col", "hr", "img", "input"]);

const ATTRS = new Set(
  (
    "title role alt placeholder disabled readOnly required rows cols min max step maxLength colSpan rowSpan scope span open multiple " +
    "tabIndex draggable dir lang dateTime label selected start reversed wrap low high optimum " +
    "viewBox d fill stroke strokeWidth strokeLinecap strokeLinejoin strokeDasharray strokeDashoffset fillRule clipRule opacity transform " +
    "cx cy r rx ry x y x1 x2 y1 y2 dx dy width height points offset stopColor stopOpacity textAnchor dominantBaseline " +
    "preserveAspectRatio gradientUnits gradientTransform fontSize fontWeight"
  ).split(" "),
);
/** People write these the HTML way. React wants its own names. */
const RENAMED: Record<string, string> = {
  class: "className",
  className: "className",
  tabindex: "tabIndex",
  colspan: "colSpan",
  rowspan: "rowSpan",
  maxlength: "maxLength",
  readonly: "readOnly",
  "stroke-width": "strokeWidth",
  "stroke-linecap": "strokeLinecap",
  "stroke-linejoin": "strokeLinejoin",
  "stroke-dasharray": "strokeDasharray",
  "text-anchor": "textAnchor",
  "dominant-baseline": "dominantBaseline",
  "font-size": "fontSize",
  "stop-color": "stopColor",
};
const INPUT_TYPES = new Set(
  "text search number checkbox radio date time month week datetime-local range color email tel url".split(
    " ",
  ),
);
/** Fields that take a choice and no text. */
const CHOICES = new Set(["checkbox", "radio", "range", "color"]);
const EVENTS: Record<string, string> = {
  onClick: "click",
  onDoubleClick: "click",
  onInput: "input",
  onChange: "change",
  onSubmit: "submit",
  onKeyDown: "keydown",
  onFocus: "focus",
  onBlur: "blur",
  onMouseEnter: "enter",
  onMouseLeave: "leave",
  onPointerDown: "pointer",
  onPointerMove: "pointer",
  onPointerUp: "pointer",
  onDragStart: "drag",
  onDragOver: "drag",
  onDrop: "drop",
};
/** What someone does with the mod itself, as opposed to passing over it. */
const CHOSEN = new Set(["click", "input", "change", "submit"]);
const IMAGE = /^data:image\/(png|jpeg|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i;
/** The same words the server refuses in stylesheets, for the same reason. */
const LOADS = /\\|(?:url|src|image|image-set|cross-fade|element)\(/i;

export interface RenderContext {
  linkHosts: string[];
  /** Whether the mod may get what is typed, and where the mouse goes. */
  mayType: boolean;
  send: (type: string, handler: number, detail: unknown) => void;
}

/** Everything in one drawing. Many times more takes the whole tab down. */
const MAX_PARTS = 20_000;

/** Throws when it cannot be drawn. */
export const renderTree = (nodes: ModNode[], ctx: RenderContext) =>
  renderNodes(nodes, { ...ctx, partsLeft: MAX_PARTS });

interface Drawing extends RenderContext {
  partsLeft: number;
}

function renderNodes(nodes: ModNode[], ctx: Drawing): ReactNode[] {
  ctx.partsLeft -= nodes.length;
  if (ctx.partsLeft < 0) throw new Error("It draws too much at once");
  return nodes.map((node, index) =>
    typeof node === "string" ? node : renderNode(node, index, ctx),
  );
}

function renderNode(
  node: Exclude<ModNode, string>,
  index: number,
  ctx: Drawing,
): ReactNode {
  const { type, props } = node;
  const key =
    typeof props.key === "string" ? `k-${props.key}` : (props.key ?? index);
  if (type === "icon") {
    return (
      <FaIcon
        key={String(key)}
        name={String(props.name) as FaIconName}
        className={String(props.class ?? props.className ?? "w-4 h-4")}
      />
    );
  }
  if (!TAGS.has(type)) return null;

  const out: Record<string, unknown> = { key: String(key) };
  for (const [rawName, value] of Object.entries(props)) {
    const name = RENAMED[rawName] ?? rawName;
    if (name === "className") out.className = String(value);
    else if (name === "style") out.style = safeStyle(value);
    else if (/^aria-[a-z]+$/.test(name)) out[name] = String(value);
    else if (ATTRS.has(name) && typeof value !== "object" && !loads(value))
      out[name] = value;
  }
  if (type === "a") Object.assign(out, link(props.href, ctx.linkHosts));
  if (type === "img")
    out.src = IMAGE.test(String(props.src)) ? props.src : undefined;
  if (type === "button")
    out.type = props.type === "submit" ? "submit" : "button";
  for (const [name, handler] of Object.entries(node.on)) {
    const event = Object.hasOwn(EVENTS, name) ? EVENTS[name] : null;
    if (event && (ctx.mayType || CHOSEN.has(event)))
      out[name] = (e: SyntheticEvent) => {
        if (event === "submit" || event === "drop" || name === "onDragOver")
          e.preventDefault();
        ctx.send(event, handler, detailOf(e));
      };
  }
  // Without a handler a form would still reload the whole app.
  if (type === "form" && !out.onSubmit)
    out.onSubmit = (e: SyntheticEvent) => e.preventDefault();

  if (type === "input" || type === "textarea" || type === "select") {
    if (type === "input")
      out.type = INPUT_TYPES.has(String(props.type)) ? props.type : "text";
    // A list too: it jumps to what is typed, so it can tell letter by letter.
    if (!ctx.mayType && (type === "select" || !CHOICES.has(String(out.type))))
      out.disabled = true;
    out.name = props.name === undefined ? undefined : String(props.name);
    out.autoComplete = "off";
    return (
      <ModField
        key={String(key)}
        tag={type}
        value={props.value}
        checked={props.checked}
        attrs={out}
      >
        {type === "select" ? renderNodes(node.children, ctx) : undefined}
      </ModField>
    );
  }
  if (type === "option" || type === "progress" || type === "meter")
    out.value = props.value;
  return VOID_TAGS.has(type)
    ? createElement(type, out)
    : createElement(type, out, ...renderNodes(node.children, ctx));
}

/* Keeps what is typed here instead of waiting for the mod to send it back, which
   would drop letters and move the cursor. The mod's value wins when it changes. */
function ModField({
  tag,
  value,
  checked,
  attrs: { key: _key, onInput, onChange, ...attrs },
  children,
}: {
  tag: string;
  value: unknown;
  checked: unknown;
  attrs: Record<string, unknown>;
  children?: ReactNode;
}) {
  const given = value === undefined ? "" : String(value);
  const [state, setState] = useState({
    given,
    text: given,
    givenChecked: Boolean(checked),
    checked: Boolean(checked),
  });
  let current = state;
  if (
    state.given !== given ||
    (checked !== undefined && state.givenChecked !== Boolean(checked))
  ) {
    current = {
      given,
      text: given,
      givenChecked: Boolean(checked),
      checked: Boolean(checked),
    };
    setState(current);
  }
  const isToggle = attrs.type === "checkbox" || attrs.type === "radio";
  return createElement(
    tag,
    {
      ...attrs,
      ...(isToggle
        ? { checked: current.checked, value: given || undefined }
        : { value: current.text }),
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
        const { value: next, checked: on } = e.target;
        setState((s) => ({
          ...s,
          text: isToggle ? s.text : next,
          checked: on,
        }));
        for (const handler of [onInput, onChange])
          (handler as ((e: SyntheticEvent) => void) | undefined)?.(e);
      },
    },
    children,
  );
}

const loads = (value: unknown) => LOADS.test(String(value));

function safeStyle(value: unknown) {
  if (typeof value !== "object" || value === null) return undefined;
  return Object.fromEntries(
    Object.entries(value).filter(
      ([, v]) => (typeof v === "string" || typeof v === "number") && !loads(v),
    ),
  );
}

/* An address can carry data out, so links go only to the hosts shown to whoever
   published the mod. */
function link(href: unknown, hosts: string[]) {
  let url: URL;
  try {
    url = new URL(String(href));
  } catch {
    return {};
  }
  return url.protocol === "https:" && hosts.includes(url.hostname) && !url.port
    ? { href: url.href, target: "_blank", rel: "noreferrer" }
    : {};
}

function detailOf(e: SyntheticEvent) {
  const el = e.target as Partial<HTMLInputElement>;
  const native = e.nativeEvent as Partial<PointerEvent & KeyboardEvent>;
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
  return {
    value: typeof el.value === "string" ? el.value : undefined,
    checked: el.checked,
    key: native.key,
    x: native.clientX === undefined ? undefined : native.clientX - box.left,
    y: native.clientY === undefined ? undefined : native.clientY - box.top,
    formData:
      e.type === "submit"
        ? Object.fromEntries(
            [...new FormData(e.currentTarget as HTMLFormElement)].map(
              ([k, v]) => [k, String(v)],
            ),
          )
        : undefined,
  };
}
