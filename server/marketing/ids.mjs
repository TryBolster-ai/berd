import crypto from "node:crypto";

/** For things that people see and name, such as `cr-9f2c…`. */
export const newId = (prefix) =>
  `${prefix}-${crypto.randomBytes(5).toString("hex")}`;

/** For a link that opens something without signing in. Whoever has it gets in, so nobody
    may be able to work it out. These used to be made from the id of the hub, which is in
    the tag on the company's website for everyone to read. */
export const newToken = (prefix) =>
  `${prefix}_${crypto.randomBytes(24).toString("base64url")}`;

/** Whether it is one of these, and not one of the short ones from before. */
export const isToken = (text) => /^[a-z]+_[\w-]{32}$/.test(text ?? "");
