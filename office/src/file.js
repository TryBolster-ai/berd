import { OfficeError } from "./conversation.js";
import { run as runSteps, readAll } from "./commands/run.js";
import { openEditor } from "./editor/open.js";
import { dress, themeId } from "./editor/look.js";
import { changeKeys } from "./editor/keys.js";
import { watchPlaces } from "./editor/places.js";
import { NEW_FORMAT } from "./files/formats.js";
import { createPictures } from "./files/pictures.js";
import { makeBase, openBase } from "./files/reading.js";
import { writeFile } from "./files/writing.js";
import { createBridge, editorUserId, plainUserId } from "./list/bridge.js";

/* One open file: puts the parts together. */

/** Somebody who thinks they are alone answers in much less. */
const PATIENCE_MS = 3_000;
const LOOK_MS = 250;

/**
 * @param what see `open` in conversation.js
 * @param onOpening gets the file as soon as it can take in news
 */
export async function openFile(what, hq, onOpening) {
  const { kind, ext, title, me, bytes, entries, live, canEdit, theme } = what;
  let engine = null;
  let places = null;
  let look = theme;
  let readOnly = false;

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
    async exportFile(how = "listed") {
      mustBeOpen();
      if (engine.isStopped() && how !== "shown")
        throw new OfficeError("stopped", "The editor stopped.");
      if (how !== "listed") engine.sendNow({ atOnce: how === "shown" });
      // In one go: nothing can arrive between the two.
      const take = () => ({ text: engine.text(), seq: bridge.seq() });
      const isReady = () =>
        engine.hasAll(bridge.count()) &&
        !(how === "typed" && engine.hasUnsent());
      const { text, seq } =
        how === "shown"
          ? take()
          : await inTurn(take, { reading: true, isReady });
      const written = await writeFile({ kind, text, pictures });
      return { bytes: written, ext: NEW_FORMAT[kind], seq };
    },
    run(steps) {
      engine?.endTyping({ ifAway: true });
      return inTurn(() => runSteps({ kind, engine, canEdit }, steps));
    },
    read: () => inTurn(() => readAll({ kind, engine })),
    undo: () => inTurn(() => engine.undo()),
    goTo: (place) => places?.goTo(place),
    setTheme(next) {
      look = next;
      if (!engine) return;
      dress(engine.frame, next);
      engine.setTheme(themeId(next));
    },
    setReadOnly(on) {
      readOnly = on;
      engine?.setReadOnly(on || !canEdit);
    },
    focus: () => engine?.focus(),
  };
  onOpening(file);

  let base = what.base;
  if (!base) {
    base = await makeBase({ kind, ext, bytes: new Uint8Array(bytes) });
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
    onStopped: () => hq.tell("problem", { code: "stopped", text: "" }),
  });
  file.setTheme(look);
  if (readOnly) file.setReadOnly(true);
  for (const member of bridge.members()) showColor(member);
  changeKeys({
    frame: engine.frame,
    press: (key) => hq.tell("press", key),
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
  watchUnsent({ engine, bridge, hq });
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
