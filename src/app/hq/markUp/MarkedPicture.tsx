import { type ReactNode, useEffect, useRef, useState } from "react";
import { DrawingLayer } from "@/features/bolster-hq/markup/DrawingLayer";
import type { Point } from "@/features/bolster-hq/markup/geometry";
import { MarkLayer } from "@/features/bolster-hq/markup/MarkLayer";
import {
  LINE,
  type Mark,
  type MarkTool,
  NUMBER,
} from "@/features/bolster-hq/markup/marks";
import type { Size } from "@/features/bolster-hq/markup/view";
import { World } from "@/features/bolster-hq/markup/World";
import { useWidth } from "@/features/bolster-hq/products/health/useWidth";

function useAddressOf(picture: Blob) {
  const [address, setAddress] = useState<string>();
  useEffect(() => {
    const made = URL.createObjectURL(picture);
    setAddress(made);
    return () => URL.revokeObjectURL(made);
  }, [picture]);
  return address;
}

/** The picture as wide as its place, with the marks on it. That way it lies exactly over
    what it was taken of. When the panel is made wider or narrower, the picture and its
    marks go along together. */
export function MarkedPicture({
  picture,
  alt,
  size,
  onSize,
  marks,
  tool,
  onDraw,
  children,
}: {
  picture: Blob;
  alt: string;
  /** Of the picture, in its own pixels. null until it is there. */
  size: Size | null;
  onSize: (size: Size) => void;
  marks: Mark[];
  tool: MarkTool;
  onDraw: (mark: Mark) => void;
  /** What stands at a mark, at so many screen pixels for one of the picture. */
  children: (zoom: number) => ReactNode;
}) {
  const address = useAddressOf(picture);
  const place = useRef<HTMLDivElement>(null);
  const width = useWidth(place, size?.width ?? 1);
  const zoom = size ? width / size.width : 1;
  const view = { x: 0, y: 0, zoom };

  /* A hand that slides off the picture still draws along its edge. Numbers keep their
     distance from it, because half a number cannot be read on what the agent gets. */
  const pointAt = (e: { clientX: number; clientY: number }): Point => {
    const { left = 0, top = 0 } = place.current?.getBoundingClientRect() ?? {};
    const edge = tool === "box" ? LINE / 2 : NUMBER.radius;
    const inside = (at: number, room: number) =>
      Math.max(edge, Math.min(at, room * zoom - edge));
    return {
      x: inside(e.clientX - left, size?.width ?? 0),
      y: inside(e.clientY - top, size?.height ?? 0),
    };
  };

  return (
    <div ref={place} className="relative overflow-hidden select-none">
      {address && (
        <img
          src={address}
          alt={alt}
          draggable={false}
          onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
            onSize({ width: naturalWidth, height: naturalHeight })
          }
          className="block w-full h-auto"
        />
      )}
      {size && (
        <>
          <World view={view}>
            <MarkLayer marks={marks} isNumbered />
          </World>
          <DrawingLayer
            tool={tool}
            view={view}
            pointAt={pointAt}
            isNumbered
            onDraw={onDraw}
          />
          {children(zoom)}
        </>
      )}
    </div>
  );
}
