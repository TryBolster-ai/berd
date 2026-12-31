import { memo } from "react";
import { type Device, REAL_SIZE } from "./layout";
import { mockupDocument } from "./mockupDocument";

/** A mock-up at its real size, scaled directly to its on-screen pixel width (`width`).
    Rendered outside `<World>`'s CSS scale transform so WebKit rasterizes the live vector
    DOM and SVGs at full resolution at every zoom level instead of stretching a tiny
    thumbnail texture. */
export const MockupFrame = memo(function MockupFrame({
  html,
  css,
  device,
  width,
}: {
  html: string;
  css: string;
  device: Device;
  /** Target on-screen CSS pixel width (already multiplied by canvas zoom). */
  width: number;
}) {
  const real = REAL_SIZE[device];
  return (
    <iframe
      sandbox=""
      srcDoc={mockupDocument(html, css)}
      title={`Mock-up, ${device}`}
      width={real.width}
      height={real.height}
      tabIndex={-1}
      aria-hidden="true"
      className="block border-0 origin-top-left pointer-events-none max-w-none"
      style={{
        width: real.width,
        height: real.height,
        maxWidth: "none",
        transform: `scale(${width / real.width})`,
      }}
    />
  );
});
