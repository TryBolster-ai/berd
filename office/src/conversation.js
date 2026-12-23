/* What HQ's page and this frame say to each other. HQ's side of the same list, with the
   same names, is src/features/bolster-hq/files/editors/office/conversation.ts.

   They are on different addresses, so neither can look into the other. HQ sends one
   message to the frame, `{office: 1}` with a MessagePort, and from then on everything
   goes through that port. Whoever holds it is trusted, so nothing else is checked: the
   frame knows no sign-in, no address of a server and no file but the one it was given.

   HQ asks the frame:
     hello()              Answers once this program is there. Nothing else tells HQ that
                          the address of the editors cannot be reached.
     open({kind, ext, title, me, bytes | base, entries, live, canEdit, theme})
                          Opens a file. `kind` is document, sheet or slides. `bytes` is
                          the file itself; `base` is what the frame made of it the first
                          time, which everyone who edits together has to start from.
                          Answers when the first page is drawn.
     exportFile(how)      -> {bytes, ext, seq}. The whole file now, with at least
                          everything up to entry `seq` in it. "listed": what is in the
                          list. "typed": what the person is typing goes into the list
                          first. "shown": what is on screen, whatever the list says, to
                          rescue it when the list went on without this tab.
     run(steps)           -> [answer, ...]. Carries out steps of commands/<kind>.js as
                          one step for undo, or none of them.
     read()               -> what the file says, as text.
     undo()
   HQ tells the frame:
     entry(entry)         Something new in the list of changes, see server/files/live.mjs.
                          An entry that says someone came also has their `name` and
                          `color`.
     cursor({clientId, at})  Where someone else is, as their frame said it.
     goTo(place)          A place that `selection` gave, or {person: clientId}.
     setTheme(theme)      {dark, colors, font}
     setReadOnly(on)
     focus()

   The frame asks HQ:
     putBase(base)        -> null, or the base of someone who was faster.
     mayWrite(seen)       -> whether this tab may write now.
     putMedia({name, bytes}), getMedia(name) -> bytes   A picture put into the file.
   The frame tells HQ:
     send({kind, seen, done, body})  For the list. HQ keeps the order and tries until
                          it arrives. `done`: somebody else may write after it.
     doneWriting()
     unsent(on)           Whether there is something here that was not sent yet.
     cursor(at)
     selection({text, place} | null)
     openLink(url)
     press(key)           A shortcut that belongs to HQ was pressed in here.
     problem({code, text})  `behind`: what is on screen no longer fits the list, so the
                          file has to be loaded again. `stopped`: the editor gave up, with
                          the same result. `picture`: one could not be put in.
                          `taken`: somebody else was first in a cell. HQ shows the
                          `text` of these two. */

/** Errors keep a word that HQ can act on, as only text gets through. */
export class OfficeError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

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
