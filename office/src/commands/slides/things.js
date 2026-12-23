import { lineUp } from "./arrange.js";
import {
  backgroundOf,
  describe,
  dropStyle,
  fitText,
  moveLayer,
  rowsOf,
} from "./inside.js";
import {
  areaOf,
  fillWith,
  lookOf,
  percentOf,
  putAt,
  readableOn,
  strokeOf,
} from "./look.js";
import { numberOf, slideAt, thingAt } from "./names.js";
import { fillChart, fillTable } from "./numbers.js";
import { putOn } from "./room.js";
import { runsOf, writeText } from "./texts.js";

/* Steps about what is on a slide, see slides.js. */

export const THINGS = {
  setText: {
    run: ({ slide, shape, text, size, color, bold }) => {
      const thing = thingAt(slide, shape);
      if (!thing.GetDocContent)
        throw new Error(`"${shape}" on slide ${numberOf(slide)} has no text`);
      writeText(thing.GetDocContent(), text, lookOf({ size, color, bold }));
      fitText(thing);
      return `Changed "${shape}" on slide ${numberOf(slide)}.`;
    },
  },
  addShape: {
    run: ({
      slide,
      kind,
      at,
      text,
      name,
      fill,
      line,
      size,
      color,
      bold,
      align,
    }) => {
      const KINDS = {
        text: "rect",
        rectangle: "rect",
        "rounded rectangle": "roundRect",
        ellipse: "ellipse",
        triangle: "triangle",
        diamond: "diamond",
        arrow: "rightArrow",
        "down arrow": "downArrow",
        chevron: "chevron",
        star: "star5",
        "speech bubble": "wedgeRoundRectCallout",
        line: "line",
      };
      const type = KINDS[kind];
      if (!type)
        throw new Error(
          `There is no shape "${kind}". Use ${Object.keys(KINDS).join(", ")}`,
        );
      const isText = kind === "text";
      const isLine = kind === "line";
      const box = areaOf(at, isLine ? 0 : undefined);
      const inside = fill ?? (isText || isLine ? "none" : "accent1");
      const shape = Api.CreateShape(
        type,
        box.width,
        box.height,
        fillWith(inside),
        strokeOf(line ?? (isLine ? "text" : "none"), 1.5),
      );
      if (isText) dropStyle(shape);
      slideAt(slide).AddObject(shape);
      putAt(shape, box);
      shape.SetName(name ?? kind[0].toUpperCase() + kind.slice(1));
      if (text) {
        const written = readableOn(
          inside === "none" ? backgroundOf(slideAt(slide)) : inside,
        );
        writeText(
          shape.GetDocContent(),
          text,
          lookOf({
            size: size ?? (isText ? 18 : 16),
            color: color ?? written,
            bold,
          }),
        );
        shape.SetVerticalTextAlign(isText ? "top" : "center");
        alignText(shape, align ?? (isText ? "left" : "center"));
        fitText(shape);
      }
      return `Added ${kind[0] === "e" ? "an" : "a"} ${isText ? "text box" : kind} to slide ${numberOf(slide)}.`;
    },
  },
  changeShape: {
    run: ({
      slide,
      shape,
      at,
      fill,
      line,
      size,
      color,
      bold,
      align,
      layer,
    }) => {
      const thing = thingAt(slide, shape);
      if (at) putAt(thing, areaOf({ ...percentOf(thing), ...at }));
      if (fill !== undefined) {
        if (!thing.SetFill) throw new Error(`"${shape}" cannot have a fill`);
        thing.SetFill(fillWith(fill));
      }
      if (line !== undefined) thing.SetOutLine(strokeOf(line, 1.5));
      const look = { size, color, bold };
      if (Object.values(look).some((value) => value !== undefined))
        eachParagraph(thing, (paragraph) =>
          runsOf(paragraph).forEach(lookOf(look)),
        );
      if (align) alignText(thing, align);
      if ((at || size) && thing.GetDocContent) fitText(thing);
      if (layer) moveLayer(slideAt(slide), thing, layer);
      return `Changed "${shape}" on slide ${numberOf(slide)}.`;
    },
  },
  deleteShapes: {
    run: ({ slide, shapes }) => {
      for (const shape of shapes) thingAt(slide, shape).Delete();
      return `Took ${shapes.map((shape) => `"${shape}"`).join(", ")} off slide ${numberOf(slide)}.`;
    },
  },
  alignShapes: {
    run: ({ slide, shapes, to }) => {
      lineUp(
        shapes.map((shape) => thingAt(slide, shape)),
        to,
      );
      return `Lined up ${shapes.length} things on slide ${numberOf(slide)}.`;
    },
  },
  addTable: {
    run: ({ slide, rows, at }) => {
      const columns = Math.max(...rows.map((row) => row.length));
      if (!(columns > 0)) throw new Error("A table needs rows with cells");
      // Not measured on the table: that one is as high as its rows.
      let room;
      const table = putOn(slide, at, (box) => {
        room = box;
        return Api.CreateTable(columns, rows.length);
      });
      table.SetName("Table");
      fillTable(table, rows, room);
      return `Added a table to slide ${numberOf(slide)}.`;
    },
  },
  setCell: {
    run: ({ slide, shape, row, column, text }) => {
      const table = thingAt(slide, shape);
      if (table.GetClassType() !== "table")
        throw new Error(
          `"${shape}" on slide ${numberOf(slide)} is not a table`,
        );
      const cell = rowsOf(table)[row - 1]?.GetCell(column - 1);
      if (!cell) throw new Error(`"${shape}" has no such cell`);
      writeText(cell.GetContent(), text);
      return `Changed a cell in "${shape}" on slide ${numberOf(slide)}.`;
    },
  },
  addChart: {
    run: ({ slide, kind, categories, series, title, at }) => {
      const chart = putOn(slide, at, (box) =>
        fillChart({ kind, categories, series, title }, box),
      );
      chart.SetName("Chart");
      return `Added a chart to slide ${numberOf(slide)}.`;
    },
  },
  addPicture: {
    run: ({ slide, picture, at, alt }) => {
      const image = putOn(
        slide,
        at,
        (box) => Api.CreateImage(picture.url, box.width, box.height),
        picture,
      );
      image.SetName("Picture");
      if (alt) describe(image, alt);
      return `Added a picture to slide ${numberOf(slide)}.`;
    },
  },
};

export function eachParagraph(thing, work) {
  const content = thing.GetDocContent?.();
  if (!content) throw new Error("There is no text in it");
  for (let i = 0; i < content.GetElementsCount(); i++)
    if (content.GetElement(i).GetClassType() === "paragraph")
      work(content.GetElement(i));
}

export function alignText(thing, align) {
  const SIDES = ["left", "center", "right"];
  if (!SIDES.includes(align))
    throw new Error(`Text can be ${SIDES.join(", ")} and not "${align}"`);
  eachParagraph(thing, (paragraph) => paragraph.SetJc(align));
}
