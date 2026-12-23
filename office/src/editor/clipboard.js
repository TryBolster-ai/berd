/* Pictures on the clipboard and dropped ones.

   What somebody copies in an editor goes to the clipboard with the addresses of its
   pictures. Those are only good while that file is open, and mean nothing to other
   programs. So whoever opened another file and pasted got empty boxes. Now the pictures
   themselves are copied.

   The editor sends a pasted picture to the server it was made for and waits for its
   address. Here nobody answers that, so one paste brought everything to a stop. Now they
   go to HQ, like a picture from the person's computer.

   "Copy image" in a browser puts two things on the clipboard: the picture, and a line of
   HTML with its address on the web. The editor took the second and pasted nothing. Now
   the picture counts when there are no words beside it.

   Text from a web page only has the addresses of its pictures. HQ fetches nothing from
   an address that somebody pasted, so those are left out, and the person is told.

   The editor turns away dropped pictures in newer formats, such as WebP. HQ makes a PNG
   of those, as it does when somebody picks one from their computer. */

/** What was copied in one of the three editors, hidden in the HTML. They take that apart
    themselves, with everything in it. */
const OWN = /class="?(doc|xsl|ppt)Data;/;
const FROM_THE_WEB = /^https?:/i;
const NO_ERROR = 0;
const KNOWN = /^image\/(png|jpeg|gif|bmp)$/;

const imagesOf = ({ files }) =>
  [...files].filter((file) => file.type.startsWith("image/"));

/** The editor does not get to see it. */
const takeOver = (event) => {
  event.preventDefault();
  event.stopImmediatePropagation();
};

/** Also for whoever only looks at a file, or at an earlier version of it.
    @param core the editor, see engine.js
    @param pictures see files/pictures.js */
export function mendCopying({ core, frame, pictures }) {
  const { g_oDocumentUrls: addresses } = frame.AscCommon;
  const { asc_CheckCopy } = core;
  core.asc_CheckCopy = (...args) => {
    const { getImageUrl } = addresses;
    addresses.getImageUrl = (name) =>
      pictures.dataUrlOf(name) ?? getImageUrl.call(addresses, name);
    try {
      return asc_CheckCopy.apply(core, args);
    } finally {
      addresses.getImageUrl = getImageUrl;
    }
  };
}

/** Also mends dropping.
    @param standIn a picture for one that is gone
    @param onLeftOut some pictures did not come along */
export function mendPasting({ core, frame, pictures, standIn, onLeftOut }) {
  const take = async (url) => {
    // Somebody copied it in this very file.
    const here = pictures.withDataUrl(url);
    if (here) return here;
    if (!url.startsWith("data:")) throw new Error("It is not on the clipboard");
    return pictures.insert(await (await fetch(url)).blob());
  };
  frame.AscCommon.sendImgUrls = async (_core, urls, onAnswer) => {
    const taken = [];
    let isComplete = true;
    for (const url of urls)
      taken.push(
        await take(url).catch(async () => {
          isComplete = false;
          return pictures.insert(await standIn());
        }),
      );
    if (!isComplete) onLeftOut();
    onAnswer(taken.map(({ name, url }) => ({ path: `media/${name}`, url })));
  };

  // The editor goes on from here as with a picture that it took itself.
  const put = (files) => core._uploadCallback(NO_ERROR, files);

  const onPaste = (e) => {
    const { clipboardData: clipboard } = e;
    const text = clipboard?.getData("text/html") ?? "";
    if (!clipboard || OWN.test(text)) return;
    const html = new DOMParser().parseFromString(text, "text/html");
    const hasWords = Boolean(
      html.body.textContent.trim() || clipboard.getData("text/plain").trim(),
    );
    const files = imagesOf(clipboard);
    if (files.length > 0 && !hasWords) {
      takeOver(e);
      put(files);
    } else if ([...html.images].some(({ src }) => FROM_THE_WEB.test(src)))
      onLeftOut();
  };
  const onDrop = (e) => {
    const files = imagesOf(e.dataTransfer);
    const isAll = files.length === e.dataTransfer.files.length;
    if (!isAll || files.every(({ type }) => KNOWN.test(type))) return;
    takeOver(e);
    core.endInlineDropTarget(e);
    put(files);
  };
  frame.addEventListener("paste", onPaste, true);
  frame.addEventListener("drop", onDrop, true);
}
