import { EmojiPicker } from "@/features/bolster-hq/chat/EmojiPicker";
import { loadEmoji } from "@/features/bolster-hq/chat/emoji";
import type { HqFile } from "@/features/bolster-hq/files/types";
import { Popup } from "@/features/bolster-hq/files/ui/Menu";
import { OwnIcon } from "@/features/bolster-hq/files/ui/OwnIcon";
import { dress, ownPicture } from "./ownPicture";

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

/** The emoji or own picture above the name. */
export function PageIcon({
  file,
  readOnly,
  isOpen,
  onOpen,
}: {
  file: HqFile;
  readOnly: boolean;
  isOpen: boolean;
  onOpen: (open: boolean) => void;
}) {
  if (!file.icon) return null;
  const face = <OwnIcon icon={file.icon} className="b-page-icon-picture" />;
  if (readOnly)
    return (
      <span className="b-page-icon" aria-hidden="true">
        {face}
      </span>
    );
  return (
    <Popup
      open={isOpen}
      onOpenChange={onOpen}
      trigger={
        <button
          type="button"
          className="b-page-icon"
          aria-label="Change icon"
          data-opens-emoji
        >
          {face}
        </button>
      }
    >
      <IconChoices file={file} onClose={() => onOpen(false)} />
    </Popup>
  );
}

function IconChoices({ file, onClose }: { file: HqFile; onClose: () => void }) {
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
      </div>
    </div>
  );
}
