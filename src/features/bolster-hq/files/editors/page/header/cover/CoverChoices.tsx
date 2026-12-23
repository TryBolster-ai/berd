import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import type { HqFile } from "@/features/bolster-hq/files/types";
import { cn } from "@/shared/lib/cn";
import { dress, ownPicture } from "../ownPicture";
import { GRADIENTS, gradientCover, pictureCover } from "./cover";

/** Quiet colors, or a picture of their own. */
export function CoverChoices({
  file,
  onDone,
}: {
  file: HqFile;
  onDone: () => void;
}) {
  const upload = async () => {
    onDone();
    const src = await ownPicture(file.id);
    if (src) dress(file.id, { cover: pictureCover(src) });
  };
  return (
    <div className="w-72 p-1">
      <div className="grid grid-cols-4 gap-1.5">
        {GRADIENTS.map((name) => (
          <button
            key={name}
            type="button"
            aria-label={name[0].toUpperCase() + name.slice(1)}
            title={name[0].toUpperCase() + name.slice(1)}
            aria-pressed={file.cover === gradientCover(name)}
            className={cn("b-cover-choice", `is-${name}`)}
            onClick={() => dress(file.id, { cover: gradientCover(name) })}
          />
        ))}
      </div>
      <button
        type="button"
        className="b-btn b-btn-secondary mt-2 w-full justify-center"
        onClick={() => void upload()}
      >
        <FaIcon name="upload" className="h-3.5 w-3.5" />
        Upload a picture
      </button>
    </div>
  );
}
