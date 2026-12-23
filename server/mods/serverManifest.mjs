import vm from "node:vm";
import { matchesCron } from "../services/routineEngine.mjs";
import { SERVER_READS } from "./backend/host.mjs";
import { ModError } from "./errors.mjs";

const HOST = /^([a-z0-9-]+\.)+[a-z]{2,}$/;
const KEY_NAME = /^[a-z][a-zA-Z0-9]{0,39}$/;
const HEADER = /^[A-Za-z0-9-]{1,60}$/;
/** Set by HQ itself, or able to change where a request goes. */
const HEADERS_NOT_FOR_KEYS =
  /^(host|cookie|content-length|transfer-encoding|connection)$/i;
const MIN_GAP_MINUTES = 15;

const text = (v) => (typeof v === "string" ? v.trim() : "");
const fail = (message) => {
  throw new ModError(message);
};
const list = (value, max, name) => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max)
    fail(`"server.${name}" must be a list of at most ${max}`);
  return value;
};

/** Checks the part of a mod that runs on the server. Null when it has none. */
export function checkServer(raw, code) {
  if (!code.trim()) {
    if (raw && Object.keys(raw).some((k) => k !== "code"))
      fail("The settings have a server part, but there is no server code");
    return null;
  }
  try {
    new vm.Script(`(function(server, hq){"use strict";\n${code}\n})`);
  } catch (err) {
    fail(`The server code does not parse: ${err.message}`);
  }
  const functions = [
    ...new Set(
      [...code.matchAll(/server\.fn\(\s*["'`](\w+)["'`]/g)].map((m) => m[1]),
    ),
  ];
  if (functions.length === 0)
    fail('The server code registers nothing. Use server.fn("name", …)');
  const known = (fn, where) =>
    functions.includes(fn)
      ? fn
      : fail(`${where} runs "${fn}", but the server code does not have it`);

  for (const [, what] of code.matchAll(/hq\.read\(\s*["'`](\w+)["'`]/g))
    if (!SERVER_READS.includes(what))
      fail(
        `Server code cannot read "${what}". It can read: ${SERVER_READS.join(", ")}`,
      );
  for (const [, call] of code.matchAll(/hq\.(do|watch|toast|style|server)\b/g))
    fail(`hq.${call} works only on the page, not in server code`);

  const hosts = list(raw?.hosts, 10, "hosts").map((h) =>
    HOST.test(text(h))
      ? h.trim()
      : fail(`"${h}" is not a host name like "api.example.com"`),
  );
  if (/hq\.fetch\(/.test(code) && hosts.length === 0)
    fail('hq.fetch needs the hosts it calls in "server.hosts"');

  const keyNames = new Set();
  const keys = list(raw?.keys, 10, "keys").map((k) => {
    const name = text(k?.name);
    if (!KEY_NAME.test(name) || keyNames.has(name))
      fail(`Key name "${name}" must be a unique camelCase word`);
    keyNames.add(name);
    const host = text(k.host);
    if (host && !hosts.includes(host))
      fail(`Key "${name}" is for "${host}", which is not in "server.hosts"`);
    const header = text(k.header);
    if (header && (!HEADER.test(header) || HEADERS_NOT_FOR_KEYS.test(header)))
      fail(`"${header}" cannot carry a key`);
    return {
      name,
      label: text(k.label).slice(0, 80) || name,
      host,
      // Sent as a bearer token when no header is named.
      header: /^authorization$/i.test(header) ? "" : header,
    };
  });

  const names = new Set();
  const schedules = list(raw?.schedules, 5, "schedules").map((s) => {
    const name = text(s?.name).slice(0, 60);
    if (!name || names.has(name)) fail("Each schedule needs its own name");
    names.add(name);
    const cron = text(s.cron);
    if (cron.split(/\s+/).length !== 5)
      fail(`"${cron}" is not a schedule. Use five fields, like "0 9 * * 1-5"`);
    if (tooOften(cron))
      fail(`"${name}" may run at most every ${MIN_GAP_MINUTES} minutes`);
    return { name, cron, fn: known(s.fn, `Schedule "${name}"`) };
  });

  return {
    code,
    functions,
    hosts,
    keys,
    schedules,
    webhook: raw?.webhook ? known(raw.webhook, "The webhook") : null,
  };
}

/** Whether the minutes of a schedule come closer together than allowed. */
function tooOften(cron) {
  const [minutes] = cron.split(/\s+/);
  const at = [];
  for (let m = 0; m < 60; m += 1)
    if (matchesCron(`${minutes} * * * *`, new Date(2026, 0, 1, 0, m)))
      at.push(m);
  if (at.length === 0) fail(`"${cron}" never runs`);
  return at.some(
    (m, i) => (i ? m - at[i - 1] : m + 60 - at.at(-1)) < MIN_GAP_MINUTES,
  );
}
