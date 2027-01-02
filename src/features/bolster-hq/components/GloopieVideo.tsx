import { useState } from "react";
import { cn } from "@/shared/lib/cn";

/** Only WebKit takes a QuickTime file, so no other browser picks this one. */
const FOR_WEBKIT = 'video/quicktime; codecs="hvc1"';

/**
 * One of Bolster's characters, moving, with nothing behind it.
 *
 * Every character is there twice, because no video format is see-through everywhere.
 * WebKit, which is Safari and the Mac app, plays the WebM too but paints a black or white
 * box where nothing should be. That is how the characters on the canvas became squares in
 * the Mac app.
 *
 * The picture shows until the video really plays, and again when it stops. A Mac in Low
 * Power Mode starts no video by itself: the characters stand still there, and move again
 * once it is off. The picture used to be the video's poster, and then WebKit put a dark box
 * with a big play button over every character.
 *
 * To make the MOV of a new character, on a Mac:
 * ffmpeg -c:v libvpx-vp9 -i NAME.webm -an -c:v hevc_videotoolbox -alpha_quality 0.7
 *   -q:v 45 -tag:v hvc1 -pix_fmt bgra -movflags +faststart NAME.mov
 */
export function GloopieVideo({
  gloopieId,
  label,
  className,
}: {
  gloopieId: string;
  label?: string;
  /** Of the box that the character fills. */
  className?: string;
}) {
  const file = `/assets/gloopies/${gloopieId}`;
  /** Which one plays, so that another character starts with its own picture. */
  const [playing, setPlaying] = useState<string | null>(null);
  const moves = playing === gloopieId;
  const still = () => setPlaying(null);
  return (
    <span className={cn("relative block", className)}>
      <img
        src={`${file}.png`}
        alt={label ?? ""}
        draggable={false}
        className={cn(
          "absolute inset-0 w-full h-full object-contain",
          moves && "opacity-0",
        )}
      />
      <video
        // A video goes on with its old sources until it is a new one.
        key={gloopieId}
        autoPlay
        loop
        muted
        playsInline
        // The picture says who it is.
        aria-hidden="true"
        tabIndex={-1}
        onPlaying={() => setPlaying(gloopieId)}
        onPause={still}
        onError={still}
        className={cn(
          "absolute inset-0 w-full h-full object-contain",
          // Not `hidden`: a video that is not laid out does not start.
          !moves && "opacity-0",
        )}
      >
        <source src={`${file}.mov`} type={FOR_WEBKIT} />
        <source src={`${file}.webm`} type="video/webm" />
      </video>
    </span>
  );
}
