/* No program ever runs because a file has it, or because somebody else in the file sends
   it. Nobody is asked about that either.

   The editors can run what somebody wrote for them: macros, and functions made for a
   spreadsheet. Their switch against macros, which is off as well, does not cover all of
   it. Functions run as soon as the file opens or somebody adds one, on every screen, and
   the browser even kept them for all other files. files/macros.js takes programs out of a
   file, but what people send while it is open never goes through there. So the editors
   cannot do it at all any more. What agents do is not affected, see write.js. */

const nothing = () => {};
const noText = () => "";

/** @param frame of the editor, before it opens the file. Throws when the editors have
    these under other names, because then they would run. */
export function stopPrograms(frame) {
  const stop = (object, name, instead) => {
    if (typeof object?.[name] !== "function")
      throw new Error(`The editors have no ${name}`);
    object[name] = instead;
  };
  const macros = frame.AscCommon.CDocumentMacros?.prototype;
  stop(macros, "run", nothing);
  stop(macros, "runAuto", nothing);
  // What is not said to be there is not saved either.
  stop(macros, "GetData", noText);

  const sheets = frame.Asc.spreadsheet_api?.prototype;
  if (!sheets) return;
  stop(sheets, "registerCustomFunctionsLibrary", nothing);
  stop(sheets, "SetCustomFunctions", nothing);
  stop(sheets, "pluginMethod_GetCustomFunctions", noText);
}
