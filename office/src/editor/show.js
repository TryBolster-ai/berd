/* Showing the slides on the whole screen. The editor brings the player, with its
   animations, a pointer, a pen, and the keys that people know from other programs. What
   is here starts and ends it.

   Only the page where a person clicked may take the whole screen. So when HQ's button
   was clicked, HQ enlarges this frame first and the player fills the frame. For a button
   or a key in here, the player asks for the screen itself. */

/** As in Google Slides, with Cmd or Ctrl: Enter shows from the slide on screen, and with
    Shift as well from the first. */
const START = "Enter";

/** @param onChange hears whether a show is on */
export function createShow({ core, frame, onChange }) {
  const { NotificationCenter: news } = frame.Common;
  let isOn = false;
  const change = (on) => {
    if (on === isOn) return;
    isOn = on;
    onChange(on);
  };
  news.on("preview:show", () => change(true));
  news.on("preview:hide", () => change(false));

  /** @param fills whether the player has to ask for the whole screen */
  const start = ({ fromFirst = false, fills = false } = {}) => {
    if (isOn || core.getCountPages() === 0) return;
    const slide = fromFirst ? 0 : core.getCurrentPage();
    const WITHOUT_NOTES = false;
    news.trigger("preview:start", slide, WITHOUT_NOTES, !fills, !fromFirst);
  };
  const end = () => {
    if (isOn) core.EndDemonstration();
  };

  // On a whole screen Esc goes to the browser, and the player would stay open in the page.
  frame.document.addEventListener("fullscreenchange", () => {
    if (!frame.document.fullscreenElement) end();
  });
  frame.addEventListener(
    "keydown",
    (e) => {
      if (isOn || e.key !== START || e.altKey || !(e.metaKey || e.ctrlKey))
        return;
      e.preventDefault();
      e.stopImmediatePropagation();
      start({ fromFirst: e.shiftKey, fills: true });
    },
    true,
  );
  return { start, end };
}
