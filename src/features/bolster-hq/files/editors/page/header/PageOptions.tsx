import type { Editor } from "@tiptap/core";
import { useState } from "react";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import type { HqFile } from "@/features/bolster-hq/files/types";
import { DropMenu, type MenuEntry } from "@/features/bolster-hq/files/ui/Menu";
import { fileOf } from "@/features/bolster-hq/files/useFiles";
import { readCover } from "./cover/cover";
import { dress } from "./ownPicture";
import { countWords, lengthText } from "./words";

/* How a page is laid out is the same for everyone who opens it. It is kept in the
   file's `props`: `fullWidth` and `smallText`, both true or not there. */

const OPTIONS = [
  { prop: "fullWidth", label: "Full width" },
  { prop: "smallText", label: "Small text" },
] as const;

export const layoutOf = ({ props, cover, icon }: HqFile) => ({
  "data-cover": readCover(cover) ? "" : undefined,
  "data-icon": icon ? "" : undefined,
  "data-full-width": props?.fullWidth ? "" : undefined,
  "data-small-text": props?.smallText ? "" : undefined,
});

/** The settings of the page, and how long it is. */
export function PageOptions({
  file,
  readOnly,
  editor,
}: {
  file: HqFile;
  readOnly: boolean;
  editor: Editor | null;
}) {
  const [words, setWords] = useState(0);
  // Only when someone is about to look, as it reads the whole page.
  const count = () => editor && setWords(countWords(editor.state.doc));
  const flip = (prop: string) => {
    const props = { ...(fileOf(file.id) ?? file).props };
    if (props[prop]) delete props[prop];
    else props[prop] = true;
    dress(file.id, { props });
  };
  const entries: MenuEntry[] = [
    ...(readOnly
      ? []
      : [
          ...OPTIONS.map(({ prop, label }) => ({
            label,
            checked: Boolean(file.props?.[prop]),
            onSelect: () => flip(prop),
          })),
          "line" as const,
        ]),
    { label: lengthText(words), disabled: true },
  ];
  return (
    <DropMenu entries={entries} align="start">
      <button
        type="button"
        className="b-page-top-button"
        onPointerEnter={count}
        onFocus={count}
      >
        <FaIcon name="ellipsis" className="h-3.5 w-3.5" />
        {readOnly ? "Length" : "Layout"}
      </button>
    </DropMenu>
  );
}
