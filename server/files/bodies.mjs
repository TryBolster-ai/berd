import { FileError } from "./errors.mjs";

/* What HQ's own screens send is always in the right form. A script, a mod or an agent can
   send something else, such as `null` where there should be a request. That used to end in
   an error deep inside the server, answered as "something went wrong in HQ", and whoever
   sent it tried the same again and again. */

const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const no = (words) => {
  throw new FileError(words);
};

/** The whole request. */
export const objectIn = (body) =>
  isObject(body) ? body : no("HQ expected an object with settings there");

/** A list of things that each have settings, such as rows. */
export const objectsIn = (list) =>
  Array.isArray(list) && list.every(isObject)
    ? list
    : no("HQ expected a list of objects there");

/** The ids of files. None is fine. */
export function idsIn(list = []) {
  return Array.isArray(list) ? list : no("HQ expected a list there");
}

/** A short setting in words, or null when it is left out. */
export const wordsIn = (value) =>
  typeof (value ?? "") === "string"
    ? value?.slice(0, 2_000) || null
    : no("HQ expected words there");
