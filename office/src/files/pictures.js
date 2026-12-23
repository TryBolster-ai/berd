import { OfficeError } from "../conversation.js";
import { asPng } from "./drawing.js";

/* The pictures in the open file. The editor asks for one by name whenever it draws it.
   Those that were in the file came with the base. One that somebody puts in goes to HQ
   first and into the file after, so nobody ever sees a place for a picture that is not
   there. */

const TYPES = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
};
/** Every office program can show these. Others are turned into the first. */
const KEPT = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif" };
const NAME = /^[\w-][\w.-]{0,119}$/;

export function createPictures(hq) {
  const pictures = new Map();
  let found = () => {};
  const coming = new Map();

  const add = ({ name, bytes, original }) => {
    const type =
      TYPES[name.split(".").pop().toLowerCase()] ?? "application/octet-stream";
    const picture = {
      bytes,
      original,
      url: URL.createObjectURL(new Blob([bytes], { type })),
    };
    pictures.set(name, picture);
    return picture;
  };

  /** From HQ, for one that somebody else put in. */
  const fetchOne = (name) => {
    if (!coming.has(name))
      coming.set(
        name,
        hq
          .ask("getMedia", name)
          .then((bytes) => add({ name, bytes: new Uint8Array(bytes) }))
          .finally(() => coming.delete(name)),
      );
    return coming.get(name);
  };
  const find = (name) =>
    pictures.get(name) ?? (NAME.test(name) ? fetchOne(name) : undefined);

  return {
    /** @param picture {name, bytes, original?}. `original` {ext, bytes} is what the file
        has in its place, when that cannot be shown, see reading.js. */
    add,
    /** @param listener hears where each picture is, before the editor shows it */
    onFound(listener) {
      found = listener;
    },
    all: () => [...pictures].map(([name, picture]) => ({ name, ...picture })),

    /** For the editor: where a picture is, by the name in the file. Empty when it
        cannot be had. */
    async urlOf(source) {
      const name = String(source).replace(/^media\//, "");
      try {
        const picture = await find(name);
        if (!picture) return "";
        found(name, picture.url);
        return picture.url;
      } catch (err) {
        console.error("[office] a picture is missing", err);
        return "";
      }
    },

    /** Everything in this list, from HQ if need be. Throws when one is missing. */
    async have(names) {
      for (const name of names) await find(name);
    },

    /** Puts a picture from the person's computer into the file.
        @returns where it is, for the editor */
    async insert(file) {
      const ext = KEPT[file.type] ?? "png";
      const bytes = KEPT[file.type]
        ? new Uint8Array(await file.arrayBuffer())
        : await asPng(file).catch(() => {
            throw new OfficeError("picture", "This picture could not be read.");
          });
      const name = `image-${crypto.randomUUID()}.${ext}`;
      await hq.ask("putMedia", { name, bytes });
      const { url } = add({ name, bytes });
      found(name, url);
      return url;
    },
  };
}

/** Lets someone pick pictures from their computer. */
export const pickPicture = () =>
  new Promise((resolve) => {
    const input = Object.assign(document.createElement("input"), {
      type: "file",
      accept: "image/*",
    });
    input.onchange = () => resolve(input.files[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
