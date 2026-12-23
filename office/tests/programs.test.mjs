import assert from "node:assert/strict";
import { test } from "node:test";
import { stopPrograms } from "../src/editor/programs.js";

/** As the editors have them, each writing down that it ran. */
function editor() {
  const ran = [];
  const method = (name) => () => void ran.push(name);
  class CDocumentMacros {}
  Object.assign(CDocumentMacros.prototype, {
    run: method("run"),
    runAuto: method("runAuto"),
    GetData: () => '{"macrosArray":[]}',
  });
  class spreadsheet_api {}
  Object.assign(spreadsheet_api.prototype, {
    registerCustomFunctionsLibrary: method("register"),
    SetCustomFunctions: method("set"),
    pluginMethod_GetCustomFunctions: () => "{}",
  });
  const frame = {
    AscCommon: { CDocumentMacros },
    Asc: { spreadsheet_api },
  };
  return { ran, frame };
}

test("nothing in a file runs, and none of it is saved", () => {
  const { ran, frame } = editor();
  stopPrograms(frame);
  const macros = new frame.AscCommon.CDocumentMacros();
  macros.run("1");
  macros.runAuto();
  assert.equal(macros.GetData(), "");
  const sheets = new frame.Asc.spreadsheet_api();
  sheets.SetCustomFunctions("{}");
  sheets.registerCustomFunctionsLibrary({});
  assert.equal(sheets.pluginMethod_GetCustomFunctions(), "");
  assert.deepEqual(ran, []);
});

test("documents and slides have no functions of their own", () => {
  const { frame } = editor();
  frame.Asc = {};
  stopPrograms(frame);
});

test("editors that call it something else do not start", () => {
  const { frame } = editor();
  delete frame.AscCommon.CDocumentMacros.prototype.runAuto;
  assert.throws(() => stopPrograms(frame), /runAuto/);
});
