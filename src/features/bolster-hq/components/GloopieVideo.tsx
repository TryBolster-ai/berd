/** Only WebKit takes a QuickTime file, so no other browser picks this one. */
const FOR_WEBKIT = 'video/quicktime; codecs="hvc1"';

/**
 * One of Bolster's characters, moving, with nothing behind it.
 *
 * Every character is there twice, because no video format is see-through everywhere.
 * WebKit, which is Safari and the Mac app, plays the WebM too but paints a black or white
 * box where nothing should be. That is how the characters on the canvas became squares in
 * the Mac app. The PNG shows until the video plays, or instead of it.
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
  className: string;
}) {
  const file = `/assets/gloopies/${gloopieId}`;
  return (
    <video
      // A video goes on with its old sources until it is a new one.
      key={gloopieId}
      poster={`${file}.png`}
      autoPlay
      loop
      muted
      playsInline
      aria-label={label}
      className={className}
    >
      <source src={`${file}.mov`} type={FOR_WEBKIT} />
      <source src={`${file}.webm`} type="video/webm" />
    </video>
  );
}
