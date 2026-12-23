/* The keys of Google Slides for what the editor only has buttons for, or other keys:
   a new slide, lists, how text looks and lines up, putting things in front of each other,
   moving them a little, and making groups. The editor's own keys go on working, Cmd+G for
   a group and Cmd+E for the middle. As in documents, Cmd+Shift+L makes a list and does not
   go to the left. */

/** The editor's numbers: which kind of list, the first look of that kind, or none. */
const DOTS = 0;
const NUMBERS = 1;
const FIRST = 1;
const NO_LIST = -1;

export function addSlideKeys({ core, frame }) {
  const show = core.WordControl.m_oLogicDocument;
  const { align_Center, align_Right, align_Justify } = frame.AscCommon;

  let list = NO_LIST;
  core.asc_registerCallback("asc_onListType", (now) => {
    list = now.get_ListSubType() === NO_LIST ? NO_LIST : now.get_ListType();
  });
  const toggle = (kind) =>
    core.put_ListType(kind, list === kind ? NO_LIST : FIRST);

  /** For text, wherever the cursor is, and for all text in what is selected. */
  const ON_TEXT = {
    Digit7: () => toggle(NUMBERS),
    Digit8: () => toggle(DOTS),
    KeyE: () => core.put_PrAlign(align_Center),
    KeyR: () => core.put_PrAlign(align_Right),
    KeyJ: () => core.put_PrAlign(align_Justify),
    KeyX: () =>
      core.put_TextPrStrikeout(!show.GetCalculatedTextPr()?.Strikeout),
    Period: () => core.FontSizeIn(),
    Comma: () => core.FontSizeOut(),
  };
  /** Only while something is selected as a whole. In a text and in the list of slides the
      arrows go to the first and last line, and move slides. */
  const onThings = (e) => {
    if (e.code === "KeyG" && e.altKey)
      return e.shiftKey
        ? () => show.canUnGroup() && show.unGroupShapes()
        : () => show.canGroup() && show.groupShapes();
    if (e.altKey) return null;
    if (e.code === "ArrowUp")
      return () => (e.shiftKey ? show.bringToFront() : show.bringForward());
    if (e.code === "ArrowDown")
      return () => (e.shiftKey ? show.sendToBack() : show.bringBackward());
    return null;
  };

  /** With Shift, an arrow moves what is selected by a hair and not by a step. */
  const A_HAIR = true;
  const NUDGES = {
    ArrowLeft: () => show.MoveCursorLeft(false, A_HAIR),
    ArrowRight: () => show.MoveCursorRight(false, A_HAIR),
    ArrowUp: () => show.MoveCursorUp(false, A_HAIR),
    ArrowDown: () => show.MoveCursorDown(false, A_HAIR),
  };

  const isCommand = (e) => e.metaKey || e.ctrlKey;
  /** Ctrl also on a Mac, where Cmd+M puts the window away. In a text the editor moved the
      line in, as Word does. So whoever wrote a slide could not go on to the next one
      without the mouse. */
  const isNewSlide = (e) =>
    e.code === "KeyM" && e.ctrlKey && !(e.metaKey || e.shiftKey || e.altKey);

  const workOf = (e) => {
    const shapes = show.GetCurrentSlide()?.graphicObjects;
    if (show.IsFocusOnThumbnails() || !shapes) return null;
    if (isNewSlide(e)) return () => core.AddSlide();
    const isInText = Boolean(shapes.getTargetDocContent());
    if (!isInText && shapes.selectedObjects.length === 0) return null;
    if (!isCommand(e))
      return !isInText && e.shiftKey && !e.altKey ? NUDGES[e.code] : null;
    if (e.shiftKey && !e.altKey && ON_TEXT[e.code]) return ON_TEXT[e.code];
    return isInText ? null : onThings(e);
  };

  frame.addEventListener(
    "keydown",
    (e) => {
      // Only the slide takes these, and not the fields of dialogs.
      const isHere = e.target.id === "area_id";
      const work = isHere && workOf(e);
      if (!work) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      work();
    },
    true,
  );
}
