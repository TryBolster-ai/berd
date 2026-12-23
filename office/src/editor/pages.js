/* The pages of a file as the editor lays them out, for a PDF.

   The converter can write a PDF, but it does not know where a page ends: only the editor
   lays them out. So the editor draws every page into a list of what is where, as for
   printing, and the converter makes a PDF of that, with the fonts the editor used. */

/** Somebody who has a hundred pages with pictures waits this long at most. */
const PATIENCE_MS = 90_000;
const LOADED = 0;

/** The fonts that were loaded for this file, under the names the pages give them. */
function fontsOf({ AscFonts }) {
  const fonts = [];
  for (const file of AscFonts.g_font_files) {
    if (file?.Status !== LOADED || !(file.stream_index >= 0)) continue;
    const stream = AscFonts.getFontStream(file.stream_index);
    if (!stream?.size) continue;
    const name = String(file.Id).replace(/[^\w.-]/g, "_");
    fonts.push([
      /\.\w+$/.test(name) ? name : `${name}.ttf`,
      stream.data.slice(0, stream.size),
    ]);
  }
  return fonts;
}

/** A spreadsheet is drawn with all its sheets and not only the open one: a file with
    the name of the whole one should have the whole one in it. */
function optionsFor(kind, { Asc }) {
  const options = new Asc.asc_CDownloadOptions(null, false);
  if (kind !== "sheet") return options;
  const adjust = new Asc.asc_CAdjustPrint();
  adjust.asc_setPrintType(Asc.c_oAscPrintType.EntireWorkbook);
  options.asc_setAdvancedOptions(adjust);
  return options;
}

/** Call when the editor is at rest.
    @returns {{pages, fonts}} for converter/convert.js */
export async function drawPages({ kind, core, frame }) {
  const pages = await new Promise((resolve, reject) => {
    const slow = setTimeout(
      () => reject(new Error("The pages took too long")),
      PATIENCE_MS,
    );
    // CryptPad hands over here what would go to the editor's server.
    window.APP.printPdf = ({ data }, done) => {
      clearTimeout(slow);
      done();
      resolve(data);
    };
    core.asc_Print(optionsFor(kind, frame));
  });
  return {
    pages:
      typeof pages === "string"
        ? new TextEncoder().encode(pages)
        : pages.slice(),
    fonts: fontsOf(frame),
  };
}
