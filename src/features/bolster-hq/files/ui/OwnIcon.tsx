import { useEffect, useRef } from "react";
import {
  HQ_PICTURE,
  showPicture,
} from "../editors/page/features/inline/common/pictures";

/** The icon someone chose for a file: an emoji, or a picture of their own. */
export function OwnIcon({
  icon,
  className = "inline-block h-[1em] w-[1em] rounded-[2px] object-cover",
}: {
  icon: string;
  /** Of a picture. An emoji is as large as the text around it. */
  className?: string;
}) {
  return icon.startsWith(HQ_PICTURE) ? (
    <Picture key={icon} src={icon} className={className} />
  ) : (
    icon
  );
}

function Picture({ src, className }: { src: string; className: string }) {
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (img.current) return showPicture(img.current, src);
  }, [src]);
  return <img ref={img} alt="" className={className} />;
}
