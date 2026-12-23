/** Notices when the editor gives up. HQ then loads the file again, so the editor's own
    words for it, which speak of a server and somebody who looks after it, do not show.

    It says so in two ways: after a mistake of its own it only lets people look. And a font
    that cannot be fetched it goes on waiting for. That happens after an update of HQ, when
    the files of the version that is still open here are gone.
    @param core the editor, see engine.js
    @param frame the window that the editor runs in
    @param onStopped is called once */
export function noticeStop({ core, frame, onStopped }) {
  let isStopped = false;
  const stop = () => {
    if (isStopped) return;
    isStopped = true;
    frame.document.body.classList.add("hq-stopped");
    onStopped();
  };
  const setViewMode = core.asc_setViewMode;
  core.asc_setViewMode = (on) => {
    setViewMode.call(core, on);
    if (on) stop();
  };
  const { LoadingFontError } = frame.Asc.c_oAscError.ID;
  core.asc_registerCallback("asc_onError", (id) => {
    if (id === LoadingFontError) stop();
  });
}
