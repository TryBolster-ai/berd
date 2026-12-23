import type { Editor } from "@tiptap/core";
import {
  FaIcon,
  type FaIconName,
} from "@/features/bolster-hq/components/FaIcon";
import { tellDone } from "@/features/bolster-hq/files/drive/tell";
import { FileIcon } from "@/features/bolster-hq/files/FileIcon";
import { useFile } from "@/features/bolster-hq/files/useFiles";
import { copyToClipboard } from "@/features/bolster-hq/platform/bridge";
import { Floating } from "../common/Floating";
import { NO_ACCESS } from "../common/files";
import { hqPlace, openAddress, shortAddress } from "./addresses";
import { editLink, linkAt, linkState, setLink } from "./linkState";

const Button = ({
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
    className="b-tool"
    aria-label={label}
    title={label}
    onMouseDown={(e) => e.preventDefault()}
    onClick={onClick}
  >
    <FaIcon name={icon} className="h-3.5 w-3.5" />
  </button>
);

/** Shows where a link leads while the mouse rests on it, and what can be done with it. */
export function LinkCard({ editor }: { editor: Editor }) {
  const anchor = linkState.use(editor, (s) => s.hovered);
  const url = anchor?.getAttribute("href") ?? "";
  const place = url ? hqPlace(url) : null;
  const file = useFile(place?.fileId);
  if (!anchor) return null;

  const close = () => linkState.set(editor, { hovered: null });
  /** The link as it is in the page now. */
  const found = () =>
    anchor.isConnected
      ? linkAt(editor.state, editor.view.posAtDOM(anchor, 0) + 1)
      : null;

  return (
    <Floating
      editor={editor}
      anchor={() => {
        // Its last line, where the mouse most often came from.
        const lines = anchor.isConnected ? anchor.getClientRects() : null;
        return lines?.[lines.length - 1] ?? null;
      }}
      onClose={close}
      className="b-link-card"
      room={48}
    >
      <button
        type="button"
        className="b-link-card-address"
        title={place ? undefined : url}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          close();
          openAddress(url, e.nativeEvent);
        }}
      >
        {file ? (
          <FileIcon file={file} className="h-3.5 w-3.5" />
        ) : (
          <FaIcon
            name={place ? "lock" : "globe"}
            className="h-3.5 w-3.5 shrink-0"
          />
        )}
        <span className="truncate">
          {place
            ? file
              ? file.title || "Untitled"
              : NO_ACCESS
            : shortAddress(url)}
        </span>
      </button>
      <Button
        icon="copy"
        label="Copy link"
        onClick={() => {
          void copyToClipboard(url).then((ok) => ok && tellDone("Link copied"));
          close();
        }}
      />
      {editor.isEditable && (
        <>
          <Button
            icon="pencil"
            label="Edit link"
            onClick={() => {
              const link = found();
              if (link) editLink(editor, link);
            }}
          />
          <Button
            icon="trash"
            label="Remove link"
            onClick={() => {
              const link = found();
              close();
              if (link) setLink(editor, link, null);
            }}
          />
        </>
      )}
    </Floating>
  );
}
