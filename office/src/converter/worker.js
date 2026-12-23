/* Turns one office file into another form, and then ends. The converter is a large
   program that keeps what it read, so each file gets a fresh one, and a file that brings
   it down takes nothing else along.

   Every name in here is ours. The name that someone gave their file, or that a file
   gives a picture, never becomes a path. */

const ROOT = "/working";
/** Text with commas in it is read as UTF-8, whatever language the computer is in. */
const UTF8 = 46;
/** What the converter ends with when a file has a password. */
const PASSWORD = [90, 91];
const DELIMITERS = { "\t": 1, ";": 2, ",": 4 };

const tag = (name, value) => `<${name}>${value}</${name}>`;
const orders = ({ from, to, fonts, delimiter }) =>
  [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<TaskQueueDataConvert xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
    ' xmlns:xsd="http://www.w3.org/2001/XMLSchema">',
    tag("m_sFileFrom", `${ROOT}/input.${from}`),
    tag("m_sFileTo", `${ROOT}/output.${to}`),
    tag("m_sThemeDir", `${ROOT}/themes`),
    fonts ? tag("m_sFontDir", `${ROOT}/fonts/`) : "",
    delimiter
      ? tag("m_nCsvTxtEncoding", UTF8) +
        tag("m_nCsvDelimiter", DELIMITERS[delimiter])
      : "",
    tag("m_bIsNoBase64", "false"),
    "</TaskQueueDataConvert>",
  ].join("");

async function start(base) {
  const wasmBinary = await (await fetch(`${base}x2t.wasm`)).arrayBuffer();
  await new Promise((resolve, reject) => {
    self.Module = {
      wasmBinary,
      onRuntimeInitialized: resolve,
      onAbort: (why) => reject(new Error(`The converter stopped: ${why}`)),
      // It says a lot about files that are fine.
      print: () => {},
      printErr: () => {},
    };
    importScripts(`${base}x2t.js`);
  });
  return self.Module;
}

self.onmessage = async ({ data: job }) => {
  try {
    const converter = await start(job.base);
    const { FS } = converter;
    for (const folder of ["", "/media", "/fonts", "/themes"])
      if (!FS.analyzePath(ROOT + folder).exists) FS.mkdir(ROOT + folder);
    const put = (name, bytes) => FS.writeFile(`${ROOT}/${name}`, bytes);
    put(`input.${job.from}`, job.bytes);
    for (const [name, bytes] of job.media ?? []) put(`media/${name}`, bytes);
    for (const [name, bytes] of job.fonts ?? []) put(`fonts/${name}`, bytes);
    // Pages as the editor laid them out, for a PDF.
    if (job.pages) put("pdf.bin", job.pages);
    put("params.xml", new TextEncoder().encode(orders(job)));

    const failed = converter.ccall(
      "main1",
      "number",
      ["string"],
      [`${ROOT}/params.xml`],
    );
    if (PASSWORD.includes(failed)) throw new Error("password");
    if (failed) throw new Error(`The converter gave up with ${failed}`);
    const bytes = FS.readFile(`${ROOT}/output.${job.to}`);
    const media =
      job.to === "bin"
        ? FS.readdir(`${ROOT}/media`)
            .filter((name) => !name.startsWith("."))
            .map((name) => [name, FS.readFile(`${ROOT}/media/${name}`)])
        : [];
    self.postMessage({ bytes, media });
  } catch (err) {
    self.postMessage({ error: String(err?.message ?? err) });
  }
};
