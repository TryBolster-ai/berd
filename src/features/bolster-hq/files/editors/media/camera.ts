/* Where a picture is in its frame. All of it is measured from the middle of the
   frame, in pixels on screen. */

export interface Size {
  width: number;
  height: number;
}

export interface Camera {
  /** Pixels on screen for one pixel of the picture. */
  scale: number;
  x: number;
  y: number;
  /** Quarter turns to the right. Only for looking: the file stays as it is. */
  turns: number;
}

/** Room around a picture that fits. Its edges can be seen, and at the bottom the
    buttons are not over it. */
const BESIDE = 24;
const ABOVE = 72;
const MOST = 32;
/** How little of the size that fits it can be made. */
const LEAST = 0.25;

/** What the picture takes up when it is turned. */
const turned = ({ width, height }: Size, turns: number): Size =>
  turns % 2 ? { width: height, height: width } : { width, height };

/** The scale at which all of it can be seen. A small photo is not blown up, but a
    drawing made of lines is as sharp at any size, so `grows` fills the frame. */
export function fitScale(
  picture: Size,
  frame: Size,
  turns = 0,
  grows = false,
): number {
  const { width, height } = turned(picture, turns);
  const scale = Math.min(
    (frame.width - 2 * BESIDE) / width,
    (frame.height - 2 * ABOVE) / height,
  );
  return Math.max(0.01, grows ? scale : Math.min(1, scale));
}

/** Keeps the picture in reach: its edges can come in as far as the room around one
    that fits, and one that is smaller stays in the middle. */
export function keepInFrame(
  camera: Camera,
  picture: Size,
  frame: Size,
): Camera {
  const { width, height } = turned(picture, camera.turns);
  const hold = (at: number, size: number, room: number, around: number) => {
    const most = Math.max(0, (size * camera.scale - room) / 2 + around);
    return Math.min(most, Math.max(-most, at));
  };
  return {
    ...camera,
    x: hold(camera.x, width, frame.width, BESIDE),
    y: hold(camera.y, height, frame.height, ABOVE),
  };
}

/** Closer or further, while the place under the pointer stays where it is. */
export function zoomTo(
  camera: Camera,
  scale: number,
  at: { x: number; y: number },
  fit: number,
): Camera {
  const next = Math.min(
    Math.max(MOST, fit),
    Math.max(Math.min(1, fit) * LEAST, scale),
  );
  const by = next / camera.scale;
  return {
    ...camera,
    scale: next,
    x: at.x - (at.x - camera.x) * by,
    y: at.y - (at.y - camera.y) * by,
  };
}

/** A place on screen as a part of the picture, from 0 to 1 each way. Null outside. */
export function placeIn(
  picture: Size,
  camera: Camera,
  at: { x: number; y: number },
): { x: number; y: number } | null {
  const angle = (-camera.turns * Math.PI) / 2;
  const [dx, dy] = [at.x - camera.x, at.y - camera.y];
  const x =
    (dx * Math.cos(angle) - dy * Math.sin(angle)) /
      (picture.width * camera.scale) +
    0.5;
  const y =
    (dx * Math.sin(angle) + dy * Math.cos(angle)) /
      (picture.height * camera.scale) +
    0.5;
  return x < 0 || y < 0 || x > 1 || y > 1 ? null : { x, y };
}
