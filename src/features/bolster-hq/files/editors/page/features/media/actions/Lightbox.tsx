import * as Dialog from "@radix-ui/react-dialog";
import type { Editor } from "@tiptap/core";
import { useEffect, useState } from "react";
import {
  FaIcon,
  type FaIconName,
} from "@/features/bolster-hq/components/FaIcon";
import { cn } from "@/shared/lib/cn";
import { blocksWith } from "../../inline/common/blocks";
import { pictureUrl } from "../../inline/common/pictures";
import { mediaState } from "../state";
import { downloadBlock } from "./files";

function usePictureUrl(src: string) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let isOld = false;
    const picture = pictureUrl(src);
    picture.url.then(
      (made) => !isOld && setUrl(made),
      () => {},
    );
    return () => {
      isOld = true;
      setUrl(null);
      picture.release();
    };
  }, [src]);
  return url;
}

/** One picture on the whole screen. The arrows go to the others of the page. */
export function Lightbox({ editor }: { editor: Editor }) {
  const id = mediaState.use(editor, (s) => s.picture);
  if (!id) return null;
  const pictures = blocksWith(editor.state.doc, ["image"]).map((b) => b.node);
  const at = pictures.findIndex((p) => p.attrs.blockId === id);
  const picture = pictures[at];
  if (!picture) return null;
  const show = (picked: string | null) =>
    mediaState.set(editor, { picture: picked });
  const step = (by: number) => {
    const next = pictures[(at + by + pictures.length) % pictures.length];
    show(next.attrs.blockId);
  };
  return (
    <Dialog.Root open onOpenChange={(open) => !open && show(null)}>
      <Dialog.Portal
        container={document.querySelector<HTMLElement>(".bolster-hq-root")}
      >
        <Dialog.Overlay className="b-lightbox-back" />
        <Dialog.Content
          className="b-lightbox"
          aria-describedby={undefined}
          // The arrows work at once, and no button looks chosen.
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            editor.view.focus();
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowRight") step(1);
            if (e.key === "ArrowLeft") step(-1);
          }}
        >
          <Dialog.Title className="sr-only">
            {picture.attrs.title || picture.attrs.alt || "Picture"}
          </Dialog.Title>
          <Large
            key={id}
            src={String(picture.attrs.src)}
            alt={String(picture.attrs.alt ?? "")}
            onOutside={() => show(null)}
          />
          {picture.attrs.title && (
            <p className="b-lightbox-caption">{picture.attrs.title}</p>
          )}
          <div className="b-lightbox-tools">
            {pictures.length > 1 && (
              <>
                <span className="px-2 text-sm tabular-nums">
                  {at + 1} of {pictures.length}
                </span>
                <Tool
                  icon="arrowLeft"
                  label="Previous"
                  onClick={() => step(-1)}
                />
                <Tool icon="arrowRight" label="Next" onClick={() => step(1)} />
              </>
            )}
            <Tool
              icon="download"
              label="Download"
              onClick={() => void downloadBlock(picture)}
            />
            <Tool icon="x" label="Close" onClick={() => show(null)} />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Fits the screen. A click shows it in its real size, and scrolling moves it. */
function Large({
  src,
  alt,
  onOutside,
}: {
  src: string;
  alt: string;
  onOutside: () => void;
}) {
  const url = usePictureUrl(src);
  const [isReal, setIsReal] = useState(false);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape and the button close it too
    // biome-ignore lint/a11y/noStaticElementInteractions: a wide target beside the button
    <div
      className={cn("b-lightbox-stage", isReal && "is-real")}
      onClick={(e) => e.target === e.currentTarget && onOutside()}
    >
      {url && (
        // biome-ignore lint/a11y/useKeyWithClickEvents: it only makes it larger
        <img src={url} alt={alt} onClick={() => setIsReal(!isReal)} />
      )}
    </div>
  );
}

const Tool = ({
  icon,
  label,
  onClick,
}: {
  icon: FaIconName;
  label: string;
  onClick: () => void;
}) => (
  <button
    type="button"
    className="b-lightbox-tool"
    aria-label={label}
    title={label}
    onClick={onClick}
  >
    <FaIcon name={icon} className="h-4 w-4" />
  </button>
);
