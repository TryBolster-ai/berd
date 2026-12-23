import { EngineError, EngineErrorCode, localEngine } from "@embedpdf/engine";

/* The words in a PDF. Runs in worker.mjs only.

   The same engine as in the browser, as WebAssembly: that one build runs everywhere
   HQ does and cannot reach anything outside its own memory. */
const engine = localEngine({ runtime: { prefer: "wasm" } });
/** HQ decides who may do what, so what a PDF itself forbids does not count. */
const EVERYTHING = { scope: ["*"], identity: { userId: "hq" } };

/** Search keeps no more of a file than this. */
const ENOUGH_TEXT = 500_000;

/** What is filled in, or null for a button, a signature and a password. */
function answerIn(field) {
  switch (field.kind) {
    case "text":
      return field.password ? null : field.value;
    case "combobox":
      return field.value;
    case "listbox":
      return field.selectedValues.join(", ");
    case "checkbox":
      return field.checked ? "yes" : "";
    case "radio":
      return field.value === "Off" ? "" : field.value;
    default:
      return null;
  }
}

/** The empty fields too: an agent that fills them in has to know their names. */
const lineFor = (field) => {
  const answer = answerIn(field);
  if (answer === null) return null;
  const options = field.options?.map((o) => o.label).join(" / ");
  return `${field.name}${options ? ` (${options})` : ""}: ${answer ?? ""}`;
};

/**
 * Each page, with the notes people put on it, and then the form. The editor gives an
 * agent the same, see editors/pdf/textOf.ts. Empty when the PDF is locked with a
 * password or only has pictures of text.
 */
export async function pdfText(bytes) {
  let doc;
  try {
    doc = await engine.open({ kind: "bytes", bytes }, EVERYTHING);
    return await wordsIn(doc);
  } catch (err) {
    if (EngineError.is(err, EngineErrorCode.DocPasswordRequired)) return "";
    throw err;
  } finally {
    await doc?.close();
  }
}

async function wordsIn(doc) {
  const parts = [];
  let length = 0;
  const { pages } = await doc.pages.list();
  for (const [i, { ref }] of pages.entries()) {
    if (length > ENOUGH_TEXT) break;
    const page = doc.page(ref);
    const { text } = await page.text.get();
    const { annotations } = await page.annotations.list();
    const notes = annotations
      .filter((a) => a.contents?.trim() && a.subtype !== "popup")
      .map((a) => `Note: ${a.contents.trim()}`);
    const words = [text.trim(), ...notes].filter(Boolean).join("\n");
    if (!words) continue;
    parts.push(`# Page ${i + 1}\n${words}`);
    length += words.length;
  }
  const { fields } = await doc.forms.list();
  const form = fields.map(lineFor).filter(Boolean);
  if (form.length) parts.push(`# Form\n${form.join("\n")}`);
  return parts.join("\n\n");
}
