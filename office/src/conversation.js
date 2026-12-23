/* What HQ's page and this frame say to each other. HQ's side of the same list, with the
   same names, is src/features/bolster-hq/files/editors/office/conversation.ts.

   They are on different addresses, so neither can look into the other. HQ sends one
   message to the frame, `{office: 1}` with a MessagePort, and from then on everything
   goes through that port. Whoever holds it is trusted, so nothing else is checked: the
   frame knows no sign-in, no address of a server and no file but the one it was given.

   HQ asks the frame:
     hello()              Answers once this program is there. Nothing else tells HQ that
                          the address of the editors cannot be reached.
     warm(kinds)          Answers when the browser has all that is large of the editors
                          for these kinds. For a frame that opens nothing.
     open({kind, ext, title, me, bytes | base, password, entries, live, canEdit, theme})
                          Opens a file. `kind` is document, sheet or slides. `bytes` is
                          the file itself; `base` is what the frame made of it the first
                          time, which everyone who edits together has to start from.
                          Without the right `password` for a file that has one, the
                          answer is an error with the code "protected". With the code
                          "unreached" nothing is wrong with the file: a part of the
                          editors did not come, and in a new frame it may.
                          -> {losses} when the first page is drawn: names of what is in
                          the file and will not be in it after it was saved, see
                          files/losses.js.
     handOver()           When it answers, everything the person did in here up to now is
                          in the list.
     exportFile()         -> {bytes, ext, seq}. The whole file now, with at least
                          everything up to entry `seq` in the list.
     rescue(isAll)        -> the bytes of a file with what is on screen, whatever the list
                          says, when that went on without this tab. Null when the list has
                          everything the person did in here, unless `isAll`. Nothing can
                          be changed in this frame afterwards.
     pdf()                -> the bytes of a PDF, with the pages as the editor lays them
                          out. For a spreadsheet all of its sheets.
     run(steps)           -> [answer, ...]. Carries out steps of commands/<kind>.js as
                          one step for undo, or none of them. A `picture` in a step is a
                          Blob.
     read()               -> what the file says, as text.
     undo()
     goTo(place)          -> whether it is still in the file. A place that `selection`
                          gave, or {person: clientId}. What is there is selected.
   HQ tells the frame:
     entry(entry)         Something new in the list of changes, see server/files/live.mjs.
                          An entry that says someone came also has their `name` and
                          `color`.
     cursor({clientId, at})  Where someone else is, as their frame said it.
     setTheme(theme)      {dark, colors, font}
     setReadOnly(on)
     setNarrow(on)        On a phone: no menus at the sides, and buttons only for
                          somebody who may edit at this moment.
     present(on)          Shows the slides in the whole frame, from the one on screen, or
                          ends that. HQ gives the frame the whole screen first.
     focus()

   The frame asks HQ:
     putBase(base)        -> null, or the base of someone who was faster.
     mayWrite(seen)       -> whether this tab may write now.
     putMedia({name, bytes}), getMedia(name) -> bytes   A picture put into the file.
   The frame tells HQ:
     send({kind, seen, done, body})  For the list. HQ keeps the order and tries until
                          it arrives. `done`: somebody else may write after it.
     doneWriting()
     unsent(on)           Whether there is something here that was not sent yet. It comes
                          up to a quarter of a second late, so it is only good for
                          showing. Whoever has to be sure uses `handOver`.
     cursor(at)
     selection({text, about, place} | null)  `text` is empty when nothing is selected,
                          and for a picture it is what that is called. Without a selection
                          a comment is about where the cursor is, which `about` says in
                          words. Null in an empty file.
     comment()            The person wants to comment on that.
     presenting(on)       A show began or ended. It can also begin in here, with a
                          button or a key.
     openLink(url)
     press(key)           A shortcut that belongs to HQ was pressed in here.
     problem({code, text})  `behind`: what is on screen no longer fits the list, so the
                          file has to be loaded again. `stopped`: the editor gave up, with
                          the same result. `unreached`: the same, and not because of the
                          file, but because a part of the editor did not come. `picture`:
                          one could not be put in.
                          `taken`: somebody else was first in a cell. HQ shows the
                          `text` of these two. */

/** Errors keep a word that HQ can act on, as only text gets through. */
export class OfficeError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** A part of the editors did not come. HQ's server may be starting, or have another version
    by now. host.html says the same when this file is what did not come. */
export const unreached = () =>
  new OfficeError("unreached", "The editor could not be reached.");

/** Talks over a port. `answers` has a function for each thing the other side may say. */
export function converse(port, answers) {
  const waiting = new Map();
  let count = 0;

  const answer = async ({ id, say, what }) => {
    const reply = {};
    try {
      if (!Object.hasOwn(answers, say))
        throw new Error(`Nobody answers ${say}`);
      reply.answer = await answers[say](what);
    } catch (err) {
      if (!id) console.error("[office]", err);
      reply.error = {
        code: err.code ?? "failed",
        message: String(err.message ?? err),
      };
    }
    if (id) port.postMessage({ id, ...reply });
  };

  port.onmessage = ({ data }) => {
    if (data.say) return void answer(data);
    const asked = waiting.get(data.id);
    waiting.delete(data.id);
    if (data.error)
      asked?.reject(new OfficeError(data.error.code, data.error.message));
    else asked?.resolve(data.answer);
  };

  return {
    /** @param moved buffers this side does not need any more */
    ask: (say, what, moved = []) =>
      new Promise((resolve, reject) => {
        const id = ++count;
        waiting.set(id, { resolve, reject });
        port.postMessage({ id, say, what }, moved);
      }),
    tell: (say, what) => port.postMessage({ say, what }),
  };
}

/** Waits until the page this frame is in hands over its port. */
export const portFromHq = () =>
  new Promise((resolve) => {
    const listen = ({ source, data, ports }) => {
      if (source !== window.parent || data?.office !== 1 || !ports[0]) return;
      window.removeEventListener("message", listen);
      resolve(ports[0]);
    };
    window.addEventListener("message", listen);
  });
