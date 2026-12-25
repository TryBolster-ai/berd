import { LINE, type Mark, NOTE, NUMBER, noteLines, numberAt } from "./marks";

/* Marks as part of a picture. A picture is drawn and not copied from the page, so what
   MarkLayer shows with the page's own means is drawn here a second time. */

/** HQ's own colours and font, read from the page so that dark looks dark here too. */
export interface Ink {
  page: string;
  card: string;
  line: string;
  text: string;
  muted: string;
  mark: string;
  note: string;
  noteText: string;
  font: string;
}

export function inkOf(element: Element): Ink {
  const style = getComputedStyle(element);
  const colour = (name: string) => style.getPropertyValue(name).trim();
  return {
    page: colour("--b-page"),
    card: colour("--b-white"),
    line: colour("--b-line-card"),
    text: colour("--b-pitch"),
    muted: colour("--b-pitch-600"),
    mark: colour("--b-red"),
    note: colour("--b-yellow"),
    noteText: colour("--b-fixed-black"),
    font: style.fontFamily,
  };
}

export function newCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No canvas to draw on");
  return { canvas, ctx };
}

/** `number` puts that on it, and then a point is nothing else: the comments go along in
    words, and would hide what they are about. */
export function drawMark(
  ctx: CanvasRenderingContext2D,
  ink: Ink,
  mark: Mark,
  number?: number,
) {
  if (mark.kind !== "note" || number === undefined) drawShape(ctx, ink, mark);
  if (number !== undefined) drawNumber(ctx, ink, mark, number);
}

function drawNumber(
  ctx: CanvasRenderingContext2D,
  ink: Ink,
  mark: Mark,
  number: number,
) {
  const at = numberAt(mark);
  ctx.save();
  ctx.translate(at.x, at.y);
  ctx.scale(mark.scale, mark.scale);
  ctx.beginPath();
  ctx.arc(0, 0, NUMBER.radius - NUMBER.ring / 2, 0, Math.PI * 2);
  ctx.fillStyle = ink.note;
  ctx.fill();
  ctx.strokeStyle = ink.mark;
  ctx.lineWidth = NUMBER.ring;
  ctx.stroke();
  ctx.fillStyle = ink.noteText;
  ctx.font = `600 ${NUMBER.font}px ${ink.font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(number), 0, 0.5);
  ctx.restore();
}

function drawShape(ctx: CanvasRenderingContext2D, ink: Ink, mark: Mark) {
  ctx.save();
  if (mark.kind === "note") {
    const lines = noteLines(mark.text);
    ctx.translate(mark.at.x, mark.at.y);
    ctx.scale(mark.scale, mark.scale);
    ctx.font = `500 ${NOTE.font}px ${ink.font}`;
    const width = Math.max(...lines.map((l) => ctx.measureText(l).width));
    ctx.beginPath();
    ctx.roundRect(
      0,
      0,
      width + NOTE.padX * 2,
      lines.length * NOTE.line + NOTE.padY * 2,
      NOTE.radius,
    );
    ctx.fillStyle = ink.note;
    ctx.fill();
    ctx.fillStyle = ink.noteText;
    ctx.textBaseline = "middle";
    lines.forEach((line, i) => {
      ctx.fillText(line, NOTE.padX, NOTE.padY + (i + 0.5) * NOTE.line);
    });
  } else {
    ctx.strokeStyle = ink.mark;
    ctx.lineWidth = LINE * mark.scale;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    if (mark.kind === "box") {
      const { x, y, width, height } = mark.box;
      ctx.roundRect(x, y, width, height, NOTE.radius * mark.scale);
    } else for (const { x, y } of mark.points) ctx.lineTo(x, y);
    ctx.stroke();
  }
  ctx.restore();
}
