import { OfficeError } from "./conversation.js";
import { run as runSteps, readAll } from "./commands/run.js";
import { openEditor } from "./editor/open.js";
import { dress, themeId } from "./editor/look.js";
import { changeKeys } from "./editor/keys.js";
import { setUpDocument } from "./editor/document.js";
import { setUpSheet } from "./editor/sheet.js";
import { setUpSlides } from "./editor/slides.js";
import { watchPlaces } from "./places/watch.js";
import { NEW_FORMAT } from "./files/formats.js";
import { createPictures } from "./files/pictures.js";
import { makeBase, openBase } from "./files/reading.js";
import { writeFile, writePdf } from "./files/writing.js";
import { createBridge, editorUserId, plainUserId } from "./list/bridge.js";

/* One open file: puts the parts together. */

/** Somebody who thinks they are alone answers in much less. */
const PATIENCE_MS = 3_000;
const LOOK_MS = 250;

/**
 * @param what see `open` in conversation.js, also for what comes back
 * @param onOpening gets the file as soon as it can take in news
 */
export async function openFile(what, hq, onOpening) {
  const { kind, ext, title, me, bytes, password, entries } = what;
  const { live, canEdit, theme } = what;
  let engine = null;
  let places = null;
  let show = null;
  let look = theme;
  let readOnly = false;
  /** What is in here went into a copy, and HQ loads the file again. */
  let isGivenUp = false;
  let narrow = false;

  const bridge = createBridge({
    kind,
    me: me.clientId,
    hq,
    onBehind: () => hq.tell("problem", { code: "behind", text: "" }),
    onCursor: (at) => places?.here(at),
  });
  const pictures = createPictures(hq);
  // Without a list nobody else is there, and nothing arrives.
  const alone = {
    ...me,
    seq: 0,
    kind: "join",
    at: Date.now(),
    body: { index: 1, canEdit },
  };
  for (const entry of live ? entries : [alone]) bridge.entry(entry);

  /** Commands and saving go one after the other. Each waits until the editor has come to
      rest, before and after. */
  let queue = Promise.resolve();
  const mustBeOpen = () => {
    if (!engine) throw new OfficeError("early", "The file is still opening.");
  };
  /** What an editor that gave up has on screen may be half of the file. */
  const mustRun = () => {
    mustBeOpen();
    if (engine.isStopped())
      throw new OfficeError("stopped", "The editor stopped.");
  };
  /** The editor would leave out every step without a word, and the agent would say that it
      was done. */
  const mayChange = () => {
    if (readOnly)
      throw new OfficeError(
        "readonly",
        "The file cannot be changed right now. Try again in a moment.",
      );
  };
  const inTurn = (work, waitFor) => {
    mustBeOpen();
    const next = queue.then(async () => {
      await engine.idle(waitFor);
      const answer = await work();
      await engine.idle(waitFor);
      return answer;
    });
    queue = next.catch(() => {});
    return next;
  };

  const showColor = (member) =>
    engine?.setColorOf(plainUserId(member), member.color);

  const file = {
    entry(entry) {
      if (!live) return;
      bridge.entry(entry);
      if (entry.kind === "join") showColor(entry);
    },
    cursor({ clientId, at }) {
      const where = at ? JSON.parse(at) : {};
      bridge.cursor({ clientId, at: where.cursor });
      places?.moved(clientId, where);
    },
    async handOver() {
      mustRun();
      engine.sendNow();
      await engine.idle({
        reading: true,
        isReady: () => !engine.hasUnsent() && !bridge.isSending(),
      });
    },
    async exportFile() {
      mustRun();
      // In one go: nothing can arrive between the two.
      const take = () => ({ text: engine.text(), seq: bridge.seq() });
      const isReady = () => engine.hasAll(bridge.count());
      const { text, seq } = await inTurn(take, { reading: true, isReady });
      const written = await writeFile({ kind, text, pictures });
      return { bytes: written, ext: NEW_FORMAT[kind], seq };
    },
    async rescue(isAll) {
      let text = null;
      try {
        if (engine && (isAll || engine.hasUnsent() || bridge.isSending())) {
          engine.sendNow({ atOnce: true });
          text = engine.text();
        }
      } finally {
        // In the same moment, and for good. What somebody types from now on, or an agent
        // does, would neither be in the copy nor in the file.
        isGivenUp = true;
        file.setReadOnly(true);
      }
      return text && writeFile({ kind, text, pictures });
    },
    /** Laid out by the editor, with what the person is typing in it. */
    async pdf() {
      mustRun();
      engine.endTyping();
      const made = await inTurn(async () => ({
        laidOut: await engine.drawPages(),
        text: engine.text(),
      }));
      return writePdf({ ...made, pictures });
    },
    run(steps) {
      mayChange();
      engine?.endTyping({ ifAway: true });
      return inTurn(() => {
        // It can have waited for seconds.
        mayChange();
        return runSteps({ kind, engine, pictures, canEdit }, steps);
      });
    },
    read: () => inTurn(() => readAll({ kind, engine })),
    undo: () => inTurn(() => engine.undo()),
    async goTo(place) {
      mustBeOpen();
      await engine.idle({ reading: true });
      return places.goTo(place);
    },
    setTheme(next) {
      look = next;
      if (!engine) return;
      dress(engine.frame, next);
      engine.setTheme(themeId(next));
    },
    setReadOnly(on) {
      readOnly = on || isGivenUp;
      engine?.setReadOnly(readOnly || !canEdit);
    },
    setNarrow(on) {
      narrow = on;
      engine?.setNarrow(on);
    },
    present(on) {
      if (on) show?.start();
      else show?.end();
    },
    focus: () => engine?.focus(),
  };
  onOpening(file);

  let base = what.base;
  if (!base) {
    const given = { kind, ext, bytes: new Uint8Array(bytes), password };
    base = await makeBase(given);
    // Whoever was first decides what everyone starts from.
    if (live) base = (await hq.ask("putBase", base)) ?? base;
  }
  const start = await openBase(new Uint8Array(base));
  for (const picture of start.pictures) pictures.add(picture);
  if (live && canEdit) await bridge.settle(PATIENCE_MS);
  engine = await openEditor({
    kind,
    ext: NEW_FORMAT[kind],
    title,
    text: start.text,
    canEdit,
    theme: look,
    bridge,
    pictures,
    openLink: (url) => hq.tell("openLink", String(url)),
    onProblem: (problem) => hq.tell("problem", problem),
    onStopped: ({ isUnreached }) =>
      hq.tell("problem", {
        code: isUnreached ? "unreached" : "stopped",
        text: "",
      }),
  });
  file.setTheme(look);
  if (readOnly) file.setReadOnly(true);
  if (narrow) file.setNarrow(true);
  for (const member of bridge.members()) showColor(member);
  changeKeys({
    frame: engine.frame,
    press: (key) => hq.tell("press", key),
    comment() {
      // On what is selected at this moment, which HQ may not have heard of yet.
      places.say();
      hq.tell("comment");
    },
    redo: engine.redo,
  });
  places = watchPlaces({
    kind,
    engine,
    hq,
    nameOf: (clientId) => {
      const member = bridge.members().find((m) => m.clientId === clientId);
      return member && editorUserId(member);
    },
  });
  if (kind === "document")
    setUpDocument({ core: engine.core(), frame: engine.frame, canEdit });
  if (kind === "sheet")
    setUpSheet({ core: engine.core(), frame: engine.frame, canEdit });
  if (kind === "slides")
    show = setUpSlides({
      core: engine.core(),
      frame: engine.frame,
      canEdit,
      onShow: (on) => hq.tell("presenting", on),
    });
  watchUnsent({ engine, bridge, hq });
  return { losses: start.losses };
}

/** Tells HQ whenever there is something here that only this frame has. */
function watchUnsent({ engine, bridge, hq }) {
  let was = false;
  setInterval(() => {
    const is = engine.hasUnsent() || bridge.isSending();
    if (is !== was) hq.tell("unsent", is);
    was = is;
  }, LOOK_MS);
}
