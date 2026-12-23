/** How often in a row the same key is seen waiting before nobody believes any more that its
    turn will come. Counted and not timed, because a clock goes on while a computer sleeps.
    HQ lets one tab write for half a minute at most, so others can keep a key waiting for
    that long. */
const MOST_LOOKS = 60;
const LOOK_MS = 1_000;

/** Notices when the editor gives up. HQ then loads the file again, so the editor's own
    words for it, which speak of a server and somebody who looks after it, do not show.

    It says so in two ways: after a mistake of its own it only lets people look. And a font
    that cannot be fetched it goes on waiting for. That happens after an update of HQ, when
    the files of the version that is still open here are gone, and then it is not the file
    that stops it. Other parts that do not come are noticed in missing.js.

    There is a third way of which it says nothing: it stands still, and what somebody types
    waits for good, see heldKeys.js. They would work on for nothing. Now the file is loaded
    again after a minute of that, and what only this tab has goes into a copy. Somebody who
    types nothing is not told, and neither is anybody whose words are on their own screen
    and do not get sent.
    @param core the editor, see engine.js
    @param frame the window that the editor runs in
    @param firstWaiting the key that has waited longest, or null. Also null when it is right
    that keys wait, as while HQ cannot be reached
    @param onStopped is called once, with whether it is because a font did not come
    @returns stops it now, for somebody else who knows that it cannot go on */
export function noticeStop({ core, frame, firstWaiting, onStopped }) {
  let isStopped = false;
  const stop = ({ isUnreached = false } = {}) => {
    if (isStopped) return;
    isStopped = true;
    clearInterval(looking);
    frame.document.body.classList.add("hq-stopped");
    onStopped({ isUnreached });
  };
  const setViewMode = core.asc_setViewMode;
  core.asc_setViewMode = (on) => {
    setViewMode.call(core, on);
    if (on) stop();
  };
  const { LoadingFontError } = frame.Asc.c_oAscError.ID;
  core.asc_registerCallback("asc_onError", (id) => {
    if (id === LoadingFontError) stop({ isUnreached: true });
  });

  let waiting = null;
  let looks = 0;
  const looking = setInterval(() => {
    const first = firstWaiting();
    looks = first && first === waiting ? looks + 1 : 0;
    waiting = first;
    if (looks >= MOST_LOOKS) stop();
  }, LOOK_MS);
  return stop;
}
