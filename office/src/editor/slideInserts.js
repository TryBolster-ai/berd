/* A chart, a table, a picture or a diagram from the toolbar goes into the empty place that
   the layout has for one, as in PowerPoint. The editor only did so for the small buttons
   in the place itself. From the toolbar it put things small in the middle of the slide,
   with "Slide text" and those buttons showing through.

   Which place takes what is up to the editor: the first one that has a button for it. With
   no such place, or with several pictures at once, everything is as it was. */

/** By what the editor does, where the place stands among what it is told, and how many
    things it puts in. */
const WAYS_IN = [
  { action: "addChart", kind: "Chart", at: 2 },
  { action: "Add_FlowTable", kind: "Table", at: 2 },
  {
    action: "addImages",
    kind: "Image",
    at: 1,
    count: (what) => what[0].length,
  },
];

export function fillPlaces({ core, frame }) {
  const { PlaceholderButtonType: BUTTONS } = frame.AscCommon;
  const show = core.WordControl.m_oLogicDocument;
  const placeFor = (kind) => {
    const places = show.GetCurrentSlide()?.getPlaceholdersControls() ?? [];
    return places.find(({ buttons }) => buttons.includes(BUTTONS[kind]));
  };
  for (const { action, kind, at, count = () => 1 } of WAYS_IN) {
    const { [action]: put } = show;
    show[action] = function (...what) {
      if (!what[at] && count(what) === 1) what[at] = placeFor(kind);
      return put.apply(this, what);
    };
  }
  const { _createSmartArt: putDiagram } = core;
  core._createSmartArt = function (diagram, place) {
    return putDiagram.call(this, diagram, place ?? placeFor("SmartArt"));
  };
}
