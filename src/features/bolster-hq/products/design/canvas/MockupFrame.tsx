import { memo } from "react";
import { type Device, REAL_SIZE } from "./layout";
import { mockupDocument } from "./mockupDocument";

/** A mock-up at its real size, scaled down to `width`. It can be looked at and nothing
    else: an empty sandbox runs no scripts and opens no links, and inert keeps the
    keyboard and screen readers out. What is on top of it says what it is. */
export const MockupFrame = memo(function MockupFrame({
  html,
  css,
  device,
  width,
}: {
  html: string;
  css: string;
  device: Device;
  width: number;
}) {
  const real = REAL_SIZE[device];
  return (
    <iframe
      sandbox=""
      srcDoc={mockupDocument(html, css)}
      title={`Mock-up, ${device}`}
      loading="lazy"
      inert
      className="block border-0 origin-top-left pointer-events-none"
      style={{
        width: real.width,
        height: real.height,
        transform: `scale(${width / real.width})`,
      }}
    />
  );
});
