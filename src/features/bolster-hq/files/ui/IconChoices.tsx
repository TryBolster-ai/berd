import { EmojiPicker } from "../../chat/EmojiPicker";
import { loadEmoji } from "../../chat/emoji";
import { dress, ownPicture } from "../editors/page/header/ownPicture";
import type { HqFile } from "../types";
import "./iconChoices.css";

/** Any emoji but the flags, which say something. */
async function randomEmoji() {
  const all = (await loadEmoji().catch(() => [])).filter(
    (e) => !/\p{Regional_Indicator}|\u{1F3F4}/u.test(e.char),
  );
  return all[Math.floor(Math.random() * all.length)]?.char ?? "📄";
}

/** A first icon at once, which they can then change. */
export const addIcon = async (file: HqFile) =>
  dress(file.id, { icon: await randomEmoji() });

/** Where somebody chooses the icon of a file: any emoji, or for a page a picture of their
    own. It shows wherever the file does, for everyone. */
export function IconChoices({
  file,
  onClose,
}: {
  file: HqFile;
  onClose: () => void;
}) {
  const line = "b-btn b-btn-secondary flex-1 justify-center";
  return (
    <div className="b-icon-choices">
      <EmojiPicker
        onPick={(icon) => {
          dress(file.id, { icon });
          onClose();
        }}
        onClose={onClose}
      />
      {/* The picker closes at a click beside it, and these are a part of it. */}
      <div className="flex gap-1.5 p-1.5" data-opens-emoji>
        <button
          type="button"
          className={line}
          onClick={() => void addIcon(file)}
        >
          Random
        </button>
        {/* The picture is kept inside the file, and only these hold others. */}
        {(file.kind === "page" || file.kind === "database") && (
          <button
            type="button"
            className={line}
            onClick={async () => {
              onClose();
              const icon = await ownPicture(file.id);
              if (icon) dress(file.id, { icon });
            }}
          >
            Upload
          </button>
        )}
        {file.icon && (
          <button
            type="button"
            className={line}
            onClick={() => {
              dress(file.id, { icon: null });
              onClose();
            }}
          >
            Remove
          </button>
        )}
      </div>
    </div>
  );
}
