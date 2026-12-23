import vm from "node:vm";
import {
  ANCHORS,
  ICONS,
  PERMISSIONS,
  READS,
  ACTIONS,
  POSITIONS,
  REPLACEABLE_VIEWS,
} from "./catalog.mjs";
import { checkServer } from "./serverManifest.mjs";
import { ModError } from "./errors.mjs";

export { ModError };

const MAX_CHARS = 200_000;
const NAME = /^[A-Z][A-Za-z0-9]{0,39}$/;
const PAGE_ID = /^[a-z][a-z0-9-]{0,39}$/;
const HOST = /^([a-z0-9-]+\.)+[a-z]{2,}$/;

/** Where in its anchor something goes when the mod does not say. */
const defaultPosition = (anchor) => ANCHORS[anchor]?.position ?? "append";

/**
 * A saved mod as today's HQ expects it. Mods saved before positions existed have
 * none. Reading does not check a mod again: one that ran yesterday has to run
 * today, even when what may be saved has become stricter.
 */
export const readManifest = (json) => {
  const manifest = JSON.parse(json);
  return {
    ...manifest,
    inject: manifest.inject.map((i) => ({
      ...i,
      position: i.position ?? defaultPosition(i.anchor),
    })),
  };
};

/**
 * Checks a mod and returns only the parts HQ knows. Every message says what to
 * change, because the writing agent corrects itself from them.
 *
 * This is about mistakes and reach. What keeps a mod contained is the sandbox it
 * runs in and the app's own checks on each call, which do not trust this.
 */
export function checkManifest(raw) {
  const fail = (message) => {
    throw new ModError(message);
  };
  const text = (value) => (typeof value === "string" ? value : "");
  const list = (value, max, name) => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > max)
      fail(`"${name}" must be a list of at most ${max}`);
    return value;
  };

  const name = text(raw?.name).trim().slice(0, 60);
  if (!name) fail("Give the mod a name");
  const code = text(raw.code);
  const serverCode = text(raw.serverCode ?? raw.server?.code);
  const css = text(raw.css);
  const appCss = text(raw.appCss);
  if (code.length + serverCode.length + css.length + appCss.length > MAX_CHARS)
    fail(`The mod is too long. Keep it under ${MAX_CHARS} characters`);

  checkCss("css", css);
  checkCss("app_css", appCss);
  checkCode(code);

  const components = new Set(
    [...code.matchAll(/mod\.component\(\s*["'`](\w+)["'`]/g)].map((m) => m[1]),
  );
  const component = (value, where) => {
    if (!NAME.test(text(value)) || !components.has(value))
      fail(
        `${where} uses component "${value}", but the code does not register it with mod.component("${value}", …)`,
      );
    return value;
  };

  const inject = list(raw.inject, 20, "inject").map((i) => {
    if (!Object.hasOwn(ANCHORS, text(i?.anchor)))
      fail(
        `"${i?.anchor}" is not an anchor. Use one of: ${Object.keys(ANCHORS).join(", ")}`,
      );
    const position = i.position ?? defaultPosition(i.anchor);
    if (!POSITIONS.includes(position))
      fail(`"position" is one of: ${POSITIONS.join(", ")}`);
    return {
      anchor: i.anchor,
      position,
      component: component(i.component, "inject"),
    };
  });

  const pageIds = new Set();
  const pages = list(raw.pages, 10, "pages").map((p) => {
    if (!PAGE_ID.test(text(p?.id)) || pageIds.has(p.id))
      fail(`Page id "${p?.id}" must be unique, lower case, like "bug-board"`);
    pageIds.add(p.id);
    if (p.replaces && !REPLACEABLE_VIEWS.includes(p.replaces))
      fail(`A page can only replace: ${REPLACEABLE_VIEWS.join(", ")}`);
    return {
      id: p.id,
      title: text(p.title).trim().slice(0, 40) || p.id,
      icon: ICONS.includes(p.icon) ? p.icon : "grid",
      component: component(p.component, `Page "${p.id}"`),
      ...(p.replaces ? { replaces: p.replaces } : {}),
    };
  });

  const permissions = [
    ...new Set(list(raw.permissions, 40, "permissions").map(String)),
  ];
  for (const p of permissions)
    if (!Object.hasOwn(PERMISSIONS, p))
      fail(
        `"${p}" is not a permission. Use: ${Object.keys(PERMISSIONS).join(", ")}`,
      );
  const server = checkServer(raw.server, serverCode);
  const calls = [...code.matchAll(/hq\.server\(\s*["'`](\w+)["'`]/g)].map(
    (m) => m[1],
  );
  for (const fn of calls)
    if (!server?.functions.includes(fn))
      fail(
        `The code calls hq.server("${fn}"), but the server code has no such function`,
      );
  for (const needed of [
    ...usedPermissions(code),
    ...(server ? usedPermissions(server.code) : []),
  ])
    if (!permissions.includes(needed))
      fail(`The code needs "${needed}" in "permissions"`);

  const linkHosts = list(raw.linkHosts, 10, "linkHosts").map((h) => {
    if (!HOST.test(text(h)))
      fail(`"${h}" is not a host name like "github.com"`);
    return h;
  });

  const runsAlone = server && (server.schedules.length > 0 || server.webhook);
  if (inject.length + pages.length === 0 && !appCss.trim() && !runsAlone)
    fail(
      "The mod changes nothing. Add inject, pages, app_css, a schedule or a webhook",
    );

  return {
    name,
    description: text(raw.description).trim().slice(0, 300),
    permissions,
    inject,
    pages,
    linkHosts,
    code,
    css,
    appCss,
    ...(server ? { server } : {}),
  };
}

/** Compiles without running, so a typo is caught here and not on screen. */
function checkCode(code) {
  try {
    new vm.Script(`(function(h, hq, mod){\n${code}\n})`);
  } catch (err) {
    throw new ModError(`The code does not parse: ${err.message}`);
  }
}

function usedPermissions(code) {
  const needed = new Set();
  for (const [, what] of code.matchAll(
    /hq\.(?:read|watch)\(\s*["'`](\w+)["'`]/g,
  ))
    if (Object.hasOwn(READS, what)) needed.add(`read:${what}`);
    else throw new ModError(`hq.read has no "${what}"`);
  for (const [, action] of code.matchAll(/hq\.do\(\s*["'`](\w+)["'`]/g))
    if (Object.hasOwn(ACTIONS, action)) needed.add(`do:${action}`);
    else throw new ModError(`hq.do has no "${action}"`);
  for (const [call, permission] of [
    ["storage\\.", "storage"],
    ["style\\.", "style"],
    ["post\\(", "server:post"],
    ["ai\\(", "server:ai"],
  ])
    if (new RegExp(`hq\\.${call}`).test(code)) needed.add(permission);
  return needed;
}

/* Attributes whose values HQ sets itself. */
const OPEN_ATTRIBUTES =
  "data-part|data-mod|class|type|role|disabled|open|aria-(?:selected|expanded|pressed|current|checked|disabled)";
const OPEN_SELECTOR = new RegExp(
  `^\\s*(?:${OPEN_ATTRIBUTES})\\s*(?:[~|^$*]?=\\s*[\\w-]*\\s*[is]?\\s*)?$`,
  "i",
);

/**
 * CSS may restyle anything but never load anything: an address in a stylesheet
 * can carry what is on screen to someone else's server. Backslashes are refused
 * because an escape can spell a blocked word another way.
 *
 * It selects by few attributes only. Others hold what people typed, passwords too,
 * and a rule for each letter that moves something under the mouse tells the mod.
 */
function checkCss(where, css) {
  const banned = css.match(
    /\\|<|@import|@font-face|@namespace|@charset|(?:url|src|image|image-set|cross-fade|element|attr)\(/i,
  );
  if (banned) throw new ModError(`${where} may not contain "${banned[0]}"`);
  // The app wraps each sheet in a scope. A stray brace would close it early.
  const bare = css
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/"[^"\n]*"|'[^'\n]*'/g, "");
  if (/["']|\/\*/.test(bare))
    throw new ModError(`${where} has an unclosed quote or comment`);
  for (const [, selector] of bare.matchAll(/\[([^\]]*)/g))
    if (!OPEN_SELECTOR.test(selector))
      throw new ModError(
        `${where} may not select by "[${selector}]". Use class, data-part, type, role or a state such as aria-selected`,
      );
  let depth = 0;
  for (const ch of bare) {
    if (ch === "{") depth += 1;
    if (ch === "}") depth -= 1;
    if (depth < 0) break;
  }
  if (depth !== 0)
    throw new ModError(`${where} has braces that do not match up`);
}
