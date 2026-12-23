/* What several scripts need. Only the text of these gets into the editor, see run.js, so
   they can use nothing but each other, `Api` and `Grid`. */

/** @param name of a sheet, or nothing for the one that is open */
export function sheetCalled(name) {
  if (!name) return Api.GetActiveSheet();
  const all = Api.GetSheets();
  // Large or small letters make no other name, as in formulas.
  const sheet = all.find(
    (one) => one.GetName().toLowerCase() === name.toLowerCase(),
  );
  if (sheet) return sheet;
  const names = all.map((s) => `"${s.GetName()}"`);
  throw new Error(`There is no sheet "${name}", only ${names.join(", ")}`);
}

export function addressOf(range) {
  return range.GetAddress(false, false, "xlA1", false).replace(/^.*!/, "");
}

/** With the sheet, as charts and lists want it. */
export function fullAddressOf(sheet, range) {
  const [, name, cells] = /^(?:'?(.+?)'?!)?([^!]+)$/.exec(range);
  const there = sheetCalled(name ? name.replace(/''/g, "'") : sheet);
  const box = there.GetRange(cells).GetAddress(true, true, "xlA1", false);
  return `'${there.GetName().replace(/'/g, "''")}'!${box.replace(/^.*!/, "")}`;
}

export function colorOf(text) {
  const parts = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(text);
  if (!parts) throw new Error(`"${text}" is not a colour like #fff3e2`);
  const [r, g, b] = parts.slice(1).map((part) => parseInt(part, 16));
  return Api.CreateColorFromRGB(r, g, b);
}

/** @returns what `known` has for a word
    @param what the word is about, for the mistake when there is nothing */
export function oneOf(known, word, what) {
  const name = word.toLowerCase();
  if (Object.hasOwn(known, name)) return known[name];
  throw new Error(
    `${what} "${word}" is not one of ${Object.keys(known).join(", ")}`,
  );
}
