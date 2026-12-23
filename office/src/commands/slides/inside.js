import { deck } from "./names.js";
import { runsOf } from "./texts.js";
import { eachParagraph } from "./things.js";

/* What the steps for slides need and the editors' published interface has not. Every
   internal name of the editors in commands/slides/ is in this file, so after an update
   of the editors this is the place to look.

   A `thing` is anything on a slide, as the published interface gives it: a shape, a
   picture, a table, a chart or a group. Its `Drawing` is the editor's own object. */

/** Shapes in a group. The published interface can only take a group apart. */
export function childrenOf(group) {
  return group.Drawing.spTree.map(AscBuilder.GetApiDrawing).filter(Boolean);
}

/** Stays the same for as long as somebody has the file open, for everybody. */
export function idOf(slide) {
  return slide.Slide.Id;
}

/** Which slide opens when the script is done. A new one opens by itself, so without this
    somebody who asked for six slides would see the last one first. */
export function openSlide(slide) {
  const { Presentation: show } = Api.GetPresentation();
  show.CurPage = slide.GetSlideIndex();
  show.bGoToPage = true;
}

/** Two things from the published interface can be about the same shape. */
export function isSame(one, other) {
  return one.Drawing === other.Drawing;
}

/** Whether it still says "Click to add text". */
export function isEmptyPlace(thing) {
  return Boolean(thing.Drawing.isEmptyPlaceholder?.());
}

/** The place of the layout that a shape stands in, or null. The editor's own call throws
    for a shape whose creation was half undone, and an agent could then read nothing of
    the whole deck. Such a shape is in no place. */
export function placeholderOf(thing) {
  try {
    return thing.GetPlaceholder?.() ?? null;
  } catch {
    return null;
  }
}

/** 0 for the first level of a list. */
export function levelOf(paragraph) {
  return paragraph.Paragraph.Pr.Lvl ?? 0;
}
export function setLevel(paragraph, level) {
  paragraph.Paragraph.Set_PresentationLevel(level);
}

/** What stands before a line on the slide, whether the layout says so or the line does:
    "- ", "1. " or nothing. */
export function markerOf(paragraph) {
  const [NONE, BULLET, PICTURE] = [100, 101, 102];
  const { m_nType: type } = paragraph.Paragraph.Get_PresentationNumbering();
  if (type === NONE) return "";
  return type === BULLET || type === PICTURE ? "- " : "1. ";
}
/** What the numbers of the list that a line is in begin with. */
export function startOf(paragraph) {
  return paragraph.Paragraph.Pr.Bullet?.bulletType?.startAt ?? 1;
}
/** Numbers a line. The published interface only has bullets for slides.
    @param start the first number of the list, the same for all of its lines */
export function numberLine(paragraph, start) {
  const bullet = new AscFormat.CBullet();
  bullet.bulletType = new AscFormat.CBulletType();
  bullet.bulletType.type = AscFormat.BULLET_TYPE_BULLET_AUTONUM;
  bullet.bulletType.AutoNumType =
    AscFormat.numbering_presentationnumfrmt_ArabicPeriod;
  if (start > 1) bullet.bulletType.startAt = start;
  paragraph.Paragraph.Set_Bullet(bullet);
}

/** Draws every slide again with new colours or fonts in the theme. After a change that a
    script made, the editor only does so for some of what is on them. */
export function drawAgain() {
  const { Presentation: show } = Api.GetPresentation();
  const layouts = show.slideMasters.flatMap((master) => master.sldLayoutLst);
  for (const part of [...show.slideMasters, ...layouts, ...show.Slides])
    part.checkSlideTheme();
  show.Recalculate({ Drawings: { All: true, Map: {} } });
}

/** In points, as it is meant. Text that did not fit can be drawn smaller. */
export function textSizeOf(paragraph) {
  return paragraph.Paragraph.Get_CompiledPr2(false).TextPr.FontSize;
}

/** Makes the text smaller when it does not fit its box, now and later. Without this it
    runs over the edge and across whatever is below. How much smaller has to be in the
    file, because PowerPoint only works it out when somebody types.

    A title only shrinks by a tenth this way, as in PowerPoint. When that is not enough
    its letters get smaller, but stay large enough for a title.

    Text that nobody can read any more is still put there, and `finish` says so. Refusing
    it would take the other nine slides of a new deck away as well. Of places that were
    that full before the agent came nothing is said. */
export function fitText(shape) {
  const SHRINK = 2;
  /** In points. */
  const [LEAST, LEAST_TITLE] = [10, 20];
  const STEP = 0.9;
  /** A hair over the edge is not worth smaller letters. */
  const SLACK = 1.05;
  const { Drawing: box } = shape;
  const scale = () => (box.getBodyPr().textFit?.fontScale ?? 100_000) / 100_000;
  const shrink = () => {
    box.recalculate();
    box.checkExtentsByDocContent(true, true);
  };
  const isOver = () =>
    box.getDocContent().GetSummaryHeight() > box.extY * SLACK;
  const before = scale();
  if (box.getTextFitType() !== SHRINK) box.setTextFitType(SHRINK);
  // A new one has not been measured yet.
  shrink();
  if (largestLetterIn(shape) * scale() < LEAST) {
    if (scale() < before)
      deck().full.push({
        thing: shape,
        why: "has more text than anybody can read there",
      });
    return;
  }
  while (isOver() && largestLetterIn(shape) * STEP >= LEAST_TITLE) {
    eachParagraph(shape, (paragraph) => {
      for (const run of runsOf(paragraph))
        run.SetFontSize(Math.round(letterOf(run) * STEP) * 2);
    });
    shrink();
  }
}

/** The size of a piece of text in points, before it is drawn smaller to fit. */
export function letterOf(run) {
  return run.Run.Get_CompiledPr(false).FontSize;
}
export function largestLetterIn(shape) {
  const sizes = [0];
  eachParagraph(shape, (paragraph) => {
    sizes.push(...runsOf(paragraph).map(letterOf));
  });
  return Math.max(...sizes);
}

/** A shape comes with the edge, the shadow and the letters of the theme. A text box has
    none of those. */
export function dropStyle(shape) {
  shape.Drawing.setStyle(null);
}

/** With everything in it at its full size. Rows grow with their text. It is measured
    again every time: the editor only notices after the script what changed in it. */
export function heightOf(table) {
  const EMU = 36_000;
  const { Drawing: frame, Table: grid } = table;
  grid.RecalcInfo.Reset(true);
  frame.recalcInfo.recalculateTable = true;
  frame.recalcInfo.recalculateSizes = true;
  frame.recalculate();
  return frame.extY * EMU;
}

/** What is behind everything on a slide, as "#rrggbb". For a picture or colours that run
    into each other, one that is in the middle of them. */
export function backgroundOf(slide) {
  slide.Slide.recalculateBackground();
  const { R, G, B } = slide.Slide.backgroundFill?.getRGBAColor() ?? {
    R: 255,
    G: 255,
    B: 255,
  };
  return `#${[R, G, B].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

/** The colour of a shape as people name it: one of the theme's, or "#rrggbb". */
export function fillOf(shape) {
  const color = shape.Drawing.brush?.fill?.color;
  if (!color?.RGBA) return null;
  const { R, G, B } = color.RGBA;
  return `#${[R, G, B].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

/** Cuts off what is too much on two sides, so a picture fills its place and nobody looks
    squeezed.
    @param picture its own size, in any unit
    @param place the size it gets */
export function cropTo(image, picture, place) {
  const wide = picture.width / picture.height;
  const wanted = place.width / place.height;
  const [ALL, SIDES] = [100, 2];
  const across = Math.max(0, (ALL * (1 - wanted / wide)) / SIDES);
  const down = Math.max(0, (ALL * (1 - wide / wanted)) / SIDES);
  const fill = image.Drawing.blipFill.createDuplicate();
  fill.srcRect = new AscFormat.CSrcRect();
  fill.srcRect.setLTRB(across, down, ALL - across, ALL - down);
  image.Drawing.setBlipFill(fill);
}

/** A column has its width in the table and in each of its cells. The editor goes by the
    cells and other programs by the table, so both get the same.
    @param widths one for each column, in any unit. Together they stay as wide as now */
export function setColumns(table, widths) {
  const MILLIMETRES = 1;
  const { Table: grid } = table;
  const sum = (list) => list.reduce((all, width) => all + width, 0);
  const scale = sum(grid.TableGrid) / sum(widths);
  const columns = widths.map((width) => width * scale);
  grid.SetTableGrid(columns);
  for (const row of rowsOf(table))
    columns.forEach((width, c) => {
      const { Cell: cell } = row.GetCell(c);
      const measure = cell.Get_W().Copy();
      cell.Set_W(Object.assign(measure, { Type: MILLIMETRES, W: width }));
    });
}

/** The published interface gives a row of a table by number and not how many there are. */
export function rowsOf(table) {
  return Array.from({ length: table.Table.GetRowsCount() }, (_, i) =>
    table.GetRow(i),
  );
}

/** The numbers in a chart. The published interface can only change them. */
export function numbersOf(chart) {
  const values = (cache) =>
    Array.from(
      { length: cache?.ptCount ?? 0 },
      (_, i) => cache.pts.find(({ idx }) => idx === i)?.val ?? "",
    );
  const cacheOf = (from) =>
    from?.numRef?.numCache ??
    from?.strRef?.strCache ??
    from?.numLit ??
    from?.strLit;
  return chart.Drawing.getAllSeries().map((series) => ({
    name: series.getSeriesName?.() ?? "",
    categories: values(cacheOf(series.cat ?? series.xVal)),
    values: values(cacheOf(series.val ?? series.yVal)),
  }));
}

/** What a picture shows, for whoever cannot see it. */
export function describe(thing, words) {
  thing.Drawing.setDescription(words);
}
export function descriptionOf(thing) {
  return thing.Drawing.getCNvProps?.()?.descr ?? "";
}

/** @param layer "front" or "back" */
export function moveLayer(slide, thing, layer) {
  const { Slide: page } = slide;
  if (thing.Drawing.group)
    throw new Error(
      "What is in a group cannot go in front or behind by itself",
    );
  page.removeFromSpTreeById(thing.Drawing.Get_Id());
  page.addToSpTreeToPos(
    layer === "back" ? 0 : page.cSld.spTree.length,
    thing.Drawing,
  );
}
