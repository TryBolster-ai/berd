/* Colours, sizes and places, as agents name them. */

/** A color of the theme changes with the theme, so those are better than a fixed one.
    @param name "accent1" to "accent6", "text", "background", "text2", "background2", or
    "#rrggbb" */
export function colorOf(name) {
  const THEME = {
    text: "tx1",
    background: "bg1",
    text2: "tx2",
    background2: "bg2",
  };
  const wanted = String(name).trim().toLowerCase();
  if (THEME[wanted] || /^accent[1-6]$/.test(wanted))
    return Api.CreateSchemeColor(THEME[wanted] ?? wanted);
  const [r, g, b] = partsOf(wanted);
  return Api.CreateRGBColor(r, g, b);
}

/** Red, green and blue of "#rrggbb" or "#rgb". */
export function partsOf(name) {
  const short = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(name)?.slice(1);
  const parts =
    short?.map((n) => n + n) ??
    /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(name)?.slice(1);
  if (!parts)
    throw new Error(
      `"${name}" is no colour. Use accent1 to accent6, text, background, text2, background2 or one like #1f6feb`,
    );
  return parts.map((n) => parseInt(n, 16));
}

/** @param name see `colorOf`, or "none" */
export function fillWith(name) {
  return name === "none"
    ? Api.CreateNoFill()
    : Api.CreateSolidFill(colorOf(name));
}

/** @param name see `colorOf`, or "none"
    @param points how thick */
export function strokeOf(name, points = 1) {
  const EMU = 12_700;
  return name === "none"
    ? Api.CreateStroke(0, Api.CreateNoFill())
    : Api.CreateStroke(points * EMU, fillWith(name));
}

/** What to do with each piece of a text so that it looks as asked. What is not said
    stays as it is. */
export function lookOf({ size, color, bold }) {
  return (run) => {
    if (size !== undefined) run.SetFontSize(size * 2);
    if (color !== undefined) run.SetFill(fillWith(color));
    if (bold !== undefined) run.SetBold(bold);
  };
}

/** From percent of the slide to the editor's own measure. What sticks out of the slide
    is cut to its edge: nobody asks for that. What is not on it at all is refused. It
    mostly means that the agent counted in something else than percent.
    @param least how thin it may be. Only a line can be flat
    @returns {x, y, width, height} */
export function areaOf({ x, y, w, h }, least = 0.5) {
  if (![x, y, w, h].every(Number.isFinite))
    throw new Error(
      'A place needs four numbers in percent of the slide, as in {"x": 5, "y": 25, "w": 40, "h": 60}',
    );
  if (x >= 100 || y >= 100 || x + w < 0 || y + h < 0)
    throw new Error(
      "That is not on the slide. Places are in percent of it, from 0 to 100",
    );
  const show = Api.GetPresentation();
  const [left, top] = [x, y].map((n) => Math.min(Math.max(n, 0), 100 - least));
  const [width, height] = [
    Math.min(Math.max(w, least), 100 - left),
    Math.min(Math.max(h, least), 100 - top),
  ];
  const across = show.GetWidth() / 100;
  const down = show.GetHeight() / 100;
  return {
    x: Math.round(left * across),
    y: Math.round(top * down),
    width: Math.round(width * across),
    height: Math.round(height * down),
  };
}

/** Where a thing is, in the editor's own measure. */
export function boxOf(thing) {
  return {
    x: thing.GetPosX(),
    y: thing.GetPosY(),
    width: thing.GetWidth(),
    height: thing.GetHeight(),
  };
}

export function putAt(thing, { x, y, width, height }) {
  thing.SetSize(width, height);
  thing.SetPosition(x, y);
}

/** The other way round, for the agent to read and to change one of the four.
    @returns {x, y, w, h} in percent of the slide */
export function percentOf(thing) {
  const show = Api.GetPresentation();
  const { x, y, width, height } = boxOf(thing);
  const [across, down] = [show.GetWidth() / 100, show.GetHeight() / 100];
  const round = (n) => Math.round(n * 10) / 10;
  return {
    x: round(x / across),
    y: round(y / down),
    w: round(width / across),
    h: round(height / down),
  };
}

/** The colours of the deck's theme, as "#rrggbb" by the names agents use. */
export function themeColors(master = Api.GetPresentation().GetMaster(0)) {
  const scheme = JSON.parse(master.GetTheme().GetColorScheme().ToJSON());
  const NAMES = {
    text: "dk1",
    background: "lt1",
    text2: "dk2",
    background2: "lt2",
    accent1: "accent1",
    accent2: "accent2",
    accent3: "accent3",
    accent4: "accent4",
    accent5: "accent5",
    accent6: "accent6",
  };
  const hex = ({ red, green, blue }) =>
    `#${[red, green, blue].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
  return Object.fromEntries(
    Object.entries(NAMES).map(([name, key]) => [
      name,
      hex(scheme[key].color?.rgba ?? scheme[key].rgba),
    ]),
  );
}

/** The one of the deck's two main colours that can be read on this one.
    @param name see `colorOf` */
export function readableOn(name) {
  const colors = themeColors();
  // How bright a colour looks to people.
  const bright = (color) => {
    const [r, g, b] = partsOf(colors[String(color).toLowerCase()] ?? color);
    return r * 0.299 + g * 0.587 + b * 0.114;
  };
  const far = (color) => Math.abs(bright(color) - bright(name));
  return far("background") > far("text") ? "background" : "text";
}
