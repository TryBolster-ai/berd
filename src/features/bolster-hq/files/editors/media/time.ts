/* A moment in a video or a recording: "1:05", or "1:02:05" in long ones. */

export function timeText(seconds: number): string {
  const all = Math.max(0, Math.floor(seconds));
  const [h, m, s] = [
    Math.floor(all / 3600),
    Math.floor(all / 60) % 60,
    all % 60,
  ];
  const two = (n: number) => String(n).padStart(2, "0");
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** "time=65", in links. */
export const spotOf = (seconds: number) => `time=${Math.floor(seconds)}`;
export const timeIn = (spot: string | null): number | null => {
  const found = /^time=(\d+)$/.exec(spot ?? "");
  return found ? Number(found[1]) : null;
};
