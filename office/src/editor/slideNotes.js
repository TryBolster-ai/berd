/* Speaker notes when HQ is dark. They are written in the text colour of the deck, on a
   place that is as dark as the rest of HQ. The editor only turns black around, so notes in
   the dark grey that most decks have could not be read, nor could the cursor be seen. Now
   every dark colour is drawn light there. What is in the file stays as it is. */

/** Of 255. Red, green and blue below it make a colour too dark for a dark place. */
const DARK = 128;
/** What the editor fills and draws with. */
const PAINTS = ["b_color1", "b_color2", "p_color"];

export function lightNotes({ core, frame }) {
  const { AscCommon } = frame;
  const { m_oLogicDocument: show, m_oDrawingDocument: screen } =
    core.WordControl;
  const readable = (color) =>
    AscCommon.GlobalSkin.Type === "dark" && color.every((part) => part < DARK)
      ? AscCommon.darkModeCorrectColor2(...color)
      : null;

  const { Notes_Draw: draw } = show;
  show.Notes_Draw = function (slide, page) {
    for (const name of PAINTS) {
      const { [name]: paint } = page;
      page[name] = function (r, g, b, a) {
        const { R, G, B } = readable([r, g, b]) ?? { R: r, G: g, B: b };
        return paint.call(this, R, G, B, a);
      };
    }
    return draw.call(this, slide, page);
  };

  const { GetTargetColor: cursorColor } = screen;
  screen.GetTargetColor = function (isOnSlide) {
    const { R, G, B } = cursorColor.call(this, isOnSlide);
    return (isOnSlide === false && readable([R, G, B])) || { R, G, B };
  };
}
