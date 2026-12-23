import { HqMark } from "./HqMark";

/** Shown until HQ knows whose workspace it is, on a device that has no copy of it. Dark
    like the sign-in screen, which is what most often comes next. The mark is in the same
    place as while HQ downloads (entry.css), so it doesn't jump. */
export function OpeningScreen() {
  return (
    <div
      className="bolster-hq-root bolster-dark relative h-screen"
      style={{ background: "var(--b-page)", color: "var(--b-pitch-500)" }}
      data-tauri-drag-region
      role="status"
    >
      <span
        className="absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-[10px]"
        style={{ background: "var(--b-yellow)" }}
      >
        <HqMark size={28} />
      </span>
      <span className="absolute inset-x-0 top-1/2 mt-10 text-center text-sm">
        Opening Bolster HQ…
      </span>
    </div>
  );
}
