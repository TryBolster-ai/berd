/* The colour of what an agent suggests in a document: the same one for everybody who has
   the document open, so that people can talk about "the blue one".

   The editor has such a colour itself, but gives only two of the three shades it draws
   with, and only for the person who asked. Their next click on a suggestion then ended in
   an error, and everybody else saw some other colour. */

/** What the editor calls whoever suggests under the name in commands/document/inside.js. */
const AGENT = "uid-Agent";
const COLOR = { r: 8, g: 145, b: 178 };
/** Light, normal and dark, as the editor asks for them. */
const SHADES = [-1, false, true];

/** @param frame the window that the editor runs in */
export function showAgentColor(frame) {
  const common = frame.AscCommon;
  const show = () => {
    for (const shade of SHADES)
      Object.assign(common.getUserColorById(AGENT, "", shade), COLOR);
  };
  show();
  // The editor would put its own two shades here every time an agent begins.
  common.setUserColorById = show;
}
