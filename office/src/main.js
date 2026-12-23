import { converse, OfficeError, portFromHq } from "./conversation.js";
import { openFile } from "./file.js";
import { warm } from "./warm.js";

/* The page that HQ shows in a frame. It opens one file, once: for another one, or to
   start again, HQ makes a new frame. */

/** The file, once it is on screen. */
let file;
/** What HQ said about the list and the others before that. */
let early = [];

/** For everything that needs the open file. */
const withFile = (work) => async (what) => {
  if (!file) throw new OfficeError("early", "The file is not open yet");
  return work(file, what);
};
/** For news, which has to wait for the file and may not be lost. */
const whenOpen = (tell) => (what) => {
  if (early) early.push(() => tell(file, what));
  else tell(file, what);
};

const hq = converse(await portFromHq(), {
  hello() {},
  warm,
  async open(what) {
    try {
      return await openFile(what, hq, (opening) => {
        // It takes in what happens from now on, also while the editor still loads.
        file = opening;
        for (const tell of early) tell();
        early = null;
      });
    } catch (err) {
      if (err instanceof OfficeError) throw err;
      // Of no use to anybody but a developer.
      console.error("[office]", err);
      throw new OfficeError("failed", "The editor could not open it.");
    }
  },
  handOver: withFile((f) => f.handOver()),
  exportFile: withFile((f) => f.exportFile()),
  rescue: async (isAll) => (file ? file.rescue(isAll) : null),
  pdf: withFile((f) => f.pdf()),
  run: withFile((f, steps) => f.run(steps)),
  read: withFile((f) => f.read()),
  undo: withFile((f) => f.undo()),
  goTo: withFile((f, place) => f.goTo(place)),
  entry: whenOpen((f, entry) => f.entry(entry)),
  cursor: whenOpen((f, cursor) => f.cursor(cursor)),
  setTheme: whenOpen((f, theme) => f.setTheme(theme)),
  setReadOnly: whenOpen((f, on) => f.setReadOnly(on)),
  setNarrow: whenOpen((f, on) => f.setNarrow(on)),
  present: whenOpen((f, on) => f.present(on)),
  focus: whenOpen((f) => f.focus()),
});
