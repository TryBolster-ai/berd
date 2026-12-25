import { useEffect, useRef, useState } from "react";
import { inkOf } from "@/features/bolster-hq/markup/drawMarks";
import {
  type Mark,
  type MarkTool,
  withWords,
} from "@/features/bolster-hq/markup/marks";
import { type Pen, PenTools } from "@/features/bolster-hq/markup/PenTools";
import type { Size } from "@/features/bolster-hq/markup/view";
import { Muted, useAction } from "@/features/bolster-hq/products/parts";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import { ErrorText } from "@/features/bolster-hq/workflows/fields";
import { CommentField } from "./CommentField";
import { drawMarkUp } from "./drawMarkUp";
import { markUpInWords, NAMES } from "./inWords";
import { MarkedPicture } from "./MarkedPicture";
import { MarkList } from "./MarkList";
import { dropMarkUp, editMarks, type OpenMarkUp, useMarkUp } from "./markUps";

/** The box comes first, because most of what people want changed has edges. */
const PENS: Pen[] = [
  { id: "box", icon: "square", label: NAMES.box },
  { id: "pen", icon: "pencil", label: NAMES.pen },
  { id: "note", icon: "message", label: NAMES.note },
];

interface MarkUpProps {
  changeId: string;
  /** For the message: a short address, or a path in the project. */
  of: string;
  /** Said when the agent is not given pictures. */
  onlyWords?: string;
  /** Why it cannot go into the message now. The marks stay until it can. */
  cannotPut?: string;
  /** Pressed "Put it in the message". The picture and its marks are gone afterwards. */
  onPut: (text: string, picture: File) => void;
  /** Pressed "Cancel", and only then. */
  onClose: () => void;
}

/** Shows the coding agent what should change: the picture that `beginMarkUp` was given,
    boxes, lines and points on it, and a comment on each. It lies over all of the element
    it is put in, and shows nothing while no picture was taken.

    It only fills the message box. Nothing is sent, so the person reads and changes what
    goes to the agent. It works without a mark too, for people who cannot draw or would
    rather say it in the message box. */
export function MarkUp(props: MarkUpProps) {
  const open = useMarkUp(props.changeId);
  return open ? <Open {...props} {...open} /> : null;
}

function Open({
  changeId,
  of,
  onlyWords,
  cannotPut,
  onPut,
  onClose,
  picture,
  marks,
}: MarkUpProps & OpenMarkUp) {
  const region = useRef<HTMLElement>(null);
  const [size, setSize] = useState<Size | null>(null);
  const [tool, setTool] = useState<MarkTool>("box");
  /** The field is open at the newest mark. */
  const [isAsking, setIsAsking] = useState(false);
  const { busy, error, run } = useAction();
  const newest = marks.at(-1);
  const change = (next: (marks: Mark[]) => Mark[]) => editMarks(changeId, next);
  const undo = () => change((all) => all.slice(0, -1));

  // What it covers must not go on taking letters, and closing the field at a mark must not
  // leave the keyboard nowhere.
  const takeKeyboard = () => region.current?.focus({ preventScroll: true });
  useEffect(takeKeyboard, []);

  const put = () =>
    run(async () => {
      if (!region.current || !size) return;
      const file = await drawMarkUp(
        picture,
        marks,
        inkOf(region.current),
      ).catch(() => {
        throw new Error("HQ could not make the picture. Try again");
      });
      onPut(markUpInWords(of, marks, size), file);
      dropMarkUp(changeId);
    });

  return (
    <section
      ref={region}
      aria-label="Mark up"
      tabIndex={-1}
      className="absolute inset-0 z-10 flex flex-col focus-override outline-none [box-shadow:none]"
    >
      <div className="relative flex-1 min-h-0">
        <div
          className="h-full overflow-y-auto b-scroll"
          // Until the picture is there, what it was taken of shows through, so that
          // nothing flashes.
          style={size ? { background: "var(--b-page)" } : undefined}
        >
          <MarkedPicture
            picture={picture}
            alt={`Picture of ${of}`}
            size={size}
            onSize={setSize}
            marks={marks}
            tool={tool}
            onDraw={(mark) => {
              change((all) => [...all, mark]);
              setIsAsking(true);
            }}
          >
            {(zoom) =>
              isAsking &&
              newest &&
              size && (
                <CommentField
                  key={marks.length}
                  mark={newest}
                  size={size}
                  zoom={zoom}
                  onSay={(words) =>
                    change((all) => [
                      ...all.slice(0, -1),
                      ...all.slice(-1).map((mark) => withWords(mark, words)),
                    ])
                  }
                  // Leaving the field is what closes it.
                  onKeep={takeKeyboard}
                  onTakeBack={() => {
                    takeKeyboard();
                    undo();
                  }}
                  onLeave={() => setIsAsking(false)}
                />
              )
            }
          </MarkedPicture>
          {/* Lets the lower end of the picture be scrolled out from under the tools. */}
          <div className="h-16" />
        </div>
        <div className="absolute inset-x-2 bottom-3 flex justify-center pointer-events-none">
          <PenTools
            label="Draw on the picture"
            pens={PENS}
            tool={tool}
            onTool={setTool}
            marked={marks.length > 0}
            onUndo={undo}
          />
        </div>
      </div>
      <div
        className="shrink-0 px-4 py-3 space-y-2.5"
        style={{
          background: "var(--b-white)",
          borderTop: "1px solid var(--b-line-card)",
        }}
      >
        {marks.length ? (
          <MarkList marks={marks} onMarks={change} />
        ) : (
          <Muted className="block">
            Draw on the picture and say what should change. Or put it in the
            message as it is.
          </Muted>
        )}
        {(cannotPut || onlyWords) && (
          <Muted className="block">{cannotPut || onlyWords}</Muted>
        )}
        <ErrorText>{error}</ErrorText>
        <div className="flex items-center justify-end gap-2">
          <Button
            kind="quiet"
            onClick={() => {
              dropMarkUp(changeId);
              onClose();
            }}
          >
            Cancel
          </Button>
          <Button
            kind="main"
            disabled={busy || !size || Boolean(cannotPut)}
            onClick={put}
          >
            Put it in the message
          </Button>
        </div>
      </div>
    </section>
  );
}
