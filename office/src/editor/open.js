import { OfficeError, unreached } from "../conversation.js";
import { noPicture } from "../files/drawing.js";
import { pickPicture } from "../files/pictures.js";
import { mendCopying, mendPasting } from "./clipboard.js";
import { addPicture, createEngine } from "./engine.js";
import { mendIcons } from "./icons.js";
import { handOnLinks } from "./links.js";
import { dress, themeId } from "./look.js";
import { noticeMissing } from "./missing.js";
import { stopPrograms } from "./programs.js";

/* Starts one of the three editors in this page. CryptPad's `api.js` makes a frame for it
   and carries messages between the editor and whoever plays its server. */

const EDITOR = { document: "word", sheet: "cell", slides: "slide" };
const SLOW_MS = 90_000;
const TAKEN = {
  typing:
    "Somebody else was first in this cell, so what you typed was not kept.",
  undo: "Somebody else is typing in a cell this would change. Try again when they are done.",
};
const LEFT_OUT =
  "The pictures were not pasted. Copy a picture by itself, and paste that.";
/** Drawn in the place of one. */
const NOT_COPIED = ["This picture was not copied.", "Copy it again by itself."];
/** Under this height a file needs the room more than the buttons do. */
const LOW = 640;

/** Someone who cannot edit gets no buttons for it. What they send would not count
    either, see server/files/live.mjs. */
const allowed = (canEdit) => ({
  edit: canEdit,
  // People comment in HQ's own panel, so that there is one place for it, also for those who
  // may comment and not edit. Comments that came with the file are still shown in it, stay
  // in it when it is saved, and cannot be changed here.
  comment: false,
  review: canEdit,
  // HQ has buttons of its own for these.
  download: false,
  print: false,
  chat: false,
  protect: false,
  userInfoGroups: [""],
});

/* Everything that would leave the page, run a program or sell something is off. "About"
   stays, because it names who made the editors and under which licence. */
const custom = (theme, canEdit) => ({
  macros: false,
  macrosMode: "disable",
  plugins: false,
  chat: false,
  help: false,
  feedback: false,
  about: true,
  forcesave: false,
  compactHeader: true,
  // Closed, the toolbar only shows its tabs. Somebody who only looks has no use for more.
  compactToolbar: !canEdit || window.innerHeight < LOW,
  hideRightMenu: true,
  uiTheme: themeId(theme),
  anonymous: { request: false },
  features: { spellcheck: { mode: true, change: true }, featuresTips: false },
});

/** What the editor asks of the page around it, under the names that CryptPad chose. */
const helpers = ({ pictures, onProblem }) => {
  const insert = async (files) => {
    const urls = [];
    for (const file of files) urls.push((await pictures.insert(file)).url);
    return urls;
  };
  const failed = (err) =>
    onProblem({
      code: "picture",
      text: err.message || "The picture could not be put in.",
    });
  return {
    urlArgs: "",
    /** Dropped, or pasted from the clipboard. */
    UploadImageFiles: (files, _document, _user, _token, done) =>
      insert([...files])
        .catch((err) => {
          failed(err);
          // Without any answer the editor waits forever.
          return [];
        })
        .then((urls) => done(null, urls)),
    AddImage: async (done) => {
      try {
        const file = await pickPicture();
        // The name is what gets into the file, and what the others ask for.
        if (file) done(await pictures.insert(file));
      } catch (err) {
        failed(err);
      }
    },
    changeTheme() {},
    remoteTheme() {},
    onFastChange() {},
    getUserColor() {},
  };
};

/**
 * @param text the file in the editor's own form
 * @returns the engine, once the first page is on screen. Throws `unreached` as soon as a
 *          part of the editor does not come. It used to wait for a minute and a half then
 */
export async function openEditor({
  kind,
  ext,
  title,
  text,
  canEdit,
  theme,
  bridge,
  pictures,
  openLink,
  onProblem,
  onStopped,
}) {
  const { userId, name } = bridge.self();
  forgetSettings();
  Object.assign(window.APP, helpers({ pictures, onProblem }));
  let editor;
  let engine;
  await new Promise((resolve, reject) => {
    const slow = setTimeout(
      () => reject(new OfficeError("failed", "The editor did not start.")),
      SLOW_MS,
    );
    const parts = noticeMissing({
      app: window.APP,
      document,
      onMissing() {
        reject(unreached());
        engine?.giveUp();
      },
    });
    const onReady = () => {
      clearTimeout(slow);
      parts.opened();
      resolve();
    };
    editor = new window.DocsAPI.DocEditor("editor", {
      documentType: EDITOR[kind],
      type: "desktop",
      width: "100%",
      height: "100%",
      document: {
        fileType: ext,
        key: "file",
        title,
        url: URL.createObjectURL(new Blob([text])),
        permissions: allowed(canEdit),
      },
      editorConfig: {
        mode: canEdit ? "edit" : "view",
        lang: "en",
        region: navigator.language,
        user: { id: `${userId}-`, name },
        coEditing: { mode: "fast", change: false },
        plugins: { autostart: [], pluginsData: [] },
        customization: custom(theme, canEdit),
      },
      events: {
        onAppReady() {
          const frame = editor.getIframe().contentWindow;
          try {
            stopPrograms(frame);
          } catch (err) {
            reject(err);
            // It would go on and open the file.
            return editor.destroyEditor();
          }
          dress(frame, theme);
          mendIcons(frame);
          handOnLinks(frame, openLink);
        },
        onDocumentReady: onReady,
        onError: ({ data }) => {
          console.error("[office] the editor reports", JSON.stringify(data));
          const { Asc } = editor.getIframe().contentWindow;
          reject(
            // It has asked for a font three times by then.
            data.errorCode === Asc?.c_oAscError.ID.LoadingFontError
              ? unreached()
              : new OfficeError(
                  "damaged",
                  "The editor could not open this file.",
                ),
          );
        },
        onWarning: ({ data }) =>
          console.warn("[office] the editor warns", JSON.stringify(data)),
      },
    });
    pictures.onFound((name, url) =>
      addPicture(editor.getIframe().contentWindow, name, url),
    );
    editor.connectMockServer({
      getInitialChanges: bridge.changes,
      getParticipants: () => ({
        index: bridge.self().index,
        list: bridge.participants(),
      }),
      getImageURL: pictures.urlOf,
      onAuth: () => bridge.attach((message) => editor.sendMessageToOO(message)),
      onMessage: bridge.fromEditor,
    });
  });
  engine = createEngine({
    kind,
    canEdit,
    frame: editor.getIframe().contentWindow,
  });
  engine.begin({
    onStopped,
    onTaken: (what) => onProblem({ code: "taken", text: TAKEN[what] }),
  });
  const clipboard = { core: engine.core(), frame: engine.frame, pictures };
  mendCopying(clipboard);
  if (canEdit)
    mendPasting({
      ...clipboard,
      standIn: async () =>
        new Blob([await noPicture(NOT_COPIED)], { type: "image/png" }),
      onLeftOut: () => onProblem({ code: "picture", text: LEFT_OUT }),
    });
  return engine;
}

/** The editors keep choices in the browser, for example that macros may run. They start
    without those each time, so a file cannot count on what somebody once clicked. */
function forgetSettings() {
  try {
    for (const key of Object.keys(localStorage))
      if (/custom-functions|macros|ui-theme|plugin/i.test(key))
        localStorage.removeItem(key);
  } catch {
    // The browser keeps nothing for frames.
  }
}
