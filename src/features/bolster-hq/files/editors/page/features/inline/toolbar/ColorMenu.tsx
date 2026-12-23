import type { Editor } from "@tiptap/core";
import { type ReactNode, useState } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { Popup } from "@/features/bolster-hq/files/ui/Menu";
import {
  BACK_TINTS,
  lastTint,
  TEXT_TINTS,
  type TintChoice,
} from "../../blocks/model/tints";
import { tintText } from "../marks/tints";

const LAST = "Last used";

/** The colors of text and of the space behind it, the last one first. */
export function ColorMenu({
  editor,
  current,
  children,
}: {
  editor: Editor;
  current: string | null;
  children: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const last = lastTint();
  const groups: [string, TintChoice[]][] = [
    [LAST, [...TEXT_TINTS, ...BACK_TINTS].filter((t) => t.color === last)],
    ["Text", TEXT_TINTS],
    ["Background", BACK_TINTS],
  ];
  const pick = (color: string | null) => {
    setIsOpen(false);
    tintText(editor, color);
  };
  return (
    <Popup open={isOpen} onOpenChange={setIsOpen} trigger={children}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: its buttons have the focus */}
      <div
        className="w-52"
        onKeyDown={(e) => {
          const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
          if (!step) return;
          e.preventDefault();
          const all = [...e.currentTarget.querySelectorAll("button")];
          const at = all.indexOf(document.activeElement as HTMLButtonElement);
          all[(at + step + all.length) % all.length]?.focus();
        }}
      >
        {groups.map(([label, choices]) => (
          <fieldset key={label}>
            <legend className="b-eyebrow px-2 pt-2 pb-1">{label}</legend>
            {choices.map(({ color, label: name }) => (
              <button
                key={name}
                type="button"
                aria-pressed={color === current}
                className="b-color-line"
                onClick={() => pick(color)}
              >
                <span
                  aria-hidden="true"
                  className="b-color-sample"
                  data-color={color ?? undefined}
                >
                  A
                </span>
                <span className="flex-1 text-left">{name}</span>
                {color === current && (
                  <FaIcon name="check" className="h-3.5 w-3.5" />
                )}
              </button>
            ))}
          </fieldset>
        ))}
      </div>
    </Popup>
  );
}
