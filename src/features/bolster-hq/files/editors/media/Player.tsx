import { useEffect, useRef, useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { FileIcon } from "../../FileIcon";
import { sizeText } from "../../kinds";
import { followSpots } from "../../links";
import { openFileActions } from "../../screen/useOpenFile";
import { type HqFile, titleOf } from "../../types";
import { copyPlaceLink } from "../copyPlaceLink";
import { spotOf, timeIn, timeText } from "./time";

/** A moment someone commented on, in seconds. */
interface TimeAnchor {
  time: number;
}
const isTime = (v: unknown): v is TimeAnchor =>
  typeof (v as TimeAnchor | null)?.time === "number";

/** Video and sound, with the browser's own controls: people know them, and they come
    with speed, captions, full screen and the keys for all of it. */
export function Player({
  file,
  url,
  isOpenFile,
  canComment,
  onFailed,
}: {
  file: HqFile;
  url: string;
  isOpenFile: boolean;
  canComment: boolean;
  /** @param isLost the connection ended while it was playing */
  onFailed: (isLost: boolean) => void;
}) {
  const player = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [time, setTime] = useState(0);
  const reached = useRef(0);

  // A new address for the same video goes on where the last one ended.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the address is new
  useEffect(() => {
    if (reached.current && player.current)
      player.current.currentTime = reached.current;
  }, [url]);

  useEffect(() => {
    if (!isOpenFile) return;
    const goTo = (seconds: number) => {
      if (player.current) player.current.currentTime = seconds;
    };
    const stop = followSpots(file.id, (spot) => {
      const time = timeIn(spot);
      if (time !== null) goTo(time);
    });
    const unregister = openFileActions.register({
      goTo: (anchor) => isTime(anchor) && goTo(anchor.time),
    });
    return () => {
      stop();
      unregister();
    };
  }, [file.id, isOpenFile]);

  const shared = {
    ref: player,
    src: url,
    controls: true,
    // Enough to show how long it is and its first picture.
    preload: "metadata",
    onError: () =>
      onFailed(player.current?.error?.code === MediaError.MEDIA_ERR_NETWORK),
    onTimeUpdate: () => {
      reached.current = player.current?.currentTime ?? 0;
      setTime(Math.floor(reached.current));
    },
  };
  const here = (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {canComment && (
        <button
          type="button"
          className="b-btn b-btn-secondary"
          onClick={() => {
            player.current?.pause();
            openFileActions.startComment({
              text: `At ${timeText(time)}`,
              anchor: { time } satisfies TimeAnchor,
            });
          }}
        >
          <FaIcon name="message" className="w-3.5 h-3.5" />
          Comment at {timeText(time)}
        </button>
      )}
      <button
        type="button"
        className="b-btn b-btn-secondary"
        onClick={() => void copyPlaceLink(file.id, spotOf(time))}
      >
        <FaIcon name="link" className="w-3.5 h-3.5" />
        Copy link at {timeText(time)}
      </button>
    </div>
  );

  if (file.kind === "video")
    return (
      <div
        className="h-full flex flex-col items-center gap-3 p-3 sm:p-6"
        style={{ background: "var(--b-page)" }}
      >
        <div className="flex-1 min-h-0 w-full grid place-items-center">
          <video
            {...shared}
            playsInline
            aria-label={titleOf(file)}
            className="max-w-full max-h-full rounded-(--b-radius-card)"
            style={{ background: "#000", boxShadow: "var(--b-shadow-md)" }}
          />
        </div>
        {here}
      </div>
    );

  return (
    <div
      className="h-full grid place-items-center p-4"
      style={{ background: "var(--b-page)" }}
    >
      <div className="b-card w-full max-w-lg p-5 space-y-5">
        <div className="flex items-center gap-3">
          <FileIcon file={file} className="w-7 h-7 text-2xl" />
          <div className="min-w-0">
            <p className="b-h text-lg truncate">{titleOf(file)}</p>
            <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
              {file.ext.toUpperCase()}, {sizeText(file.size)}
            </p>
          </div>
        </div>
        <audio {...shared} aria-label={titleOf(file)} className="w-full" />
        {here}
      </div>
    </div>
  );
}
