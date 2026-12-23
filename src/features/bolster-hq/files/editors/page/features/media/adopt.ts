import type { Editor } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { fileApi } from "@/features/bolster-hq/files/api";
import { tellWarning } from "@/features/bolster-hq/files/drive/tell";
import { type HqFile, isInPage } from "@/features/bolster-hq/files/types";
import { fileActions, fileOf } from "@/features/bolster-hq/files/useFiles";
import type { OpenPage } from "../types";
import { blockById, blocksWith } from "../inline/common/blocks";
import { HQ_PICTURE, pictureUrl } from "../inline/common/pictures";

/* Pictures and files that were pasted belong somewhere else: to a website, which can
 * take them away and would see who reads the page, or to another page, which others may
 * not be allowed to open. So this page gets its own copy. */

/** The id of a file that belongs to the text of another page. */
const fromOtherPage = (id: string, page: OpenPage) => {
  const file = fileOf(id);
  return file && isInPage(file) && file.parentId !== page.id ? id : null;
};

type Need = { copy: string } | { fetch: string } | null;

const needOf = (
  { type, attrs }: { type: { name: string }; attrs: Record<string, unknown> },
  page: OpenPage,
): Need => {
  if (type.name === "fileBlock") {
    const id = fromOtherPage(String(attrs.id), page);
    return id ? { copy: id } : null;
  }
  const src = type.name === "image" ? String(attrs.src ?? "") : "";
  if (src.startsWith(HQ_PICTURE)) {
    const id = fromOtherPage(src.slice(HQ_PICTURE.length), page);
    return id ? { copy: id } : null;
  }
  return /^(https?|blob):/i.test(src) ? { fetch: src } : null;
};

const nameFrom = (src: string, type: string) => {
  const ending = type.split("/")[1]?.replace("jpeg", "jpg") ?? "png";
  try {
    const last = decodeURIComponent(
      new URL(src).pathname.split("/").pop() ?? "",
    );
    const name = src.startsWith("blob:") ? "" : last.replace(/\.\w+$/, "");
    return `${name || "Picture"}.${ending}`;
  } catch {
    return `Picture.${ending}`;
  }
};

async function own(need: NonNullable<Need>, page: OpenPage): Promise<HqFile> {
  if ("copy" in need) return fileApi.copy(need.copy, { parentId: page.id });
  const src = need.fetch;
  // Read once, although the page is showing it already.
  const picture = pictureUrl(src);
  const data = await picture.url
    .then((url) => fetch(url))
    .then((res) => res.blob())
    .finally(picture.release);
  return fileApi.upload(data, {
    name: nameFrom(src, data.type),
    parentId: page.id,
    inPage: "1",
  });
}

export function adoptPlugin(editor: Editor, page: OpenPage) {
  const working = new Set<string>();

  const adopt = async (blockId: string, need: NonNullable<Need>) => {
    if (working.has(blockId)) return;
    working.add(blockId);
    try {
      const file = await own(need, page);
      fileActions.put(file);
      const at = editor.isDestroyed
        ? null
        : blockById(editor.state.doc, blockId);
      if (!at || !needOf(at.node, page)) return;
      const attrs =
        at.node.type.name === "image"
          ? { src: `${HQ_PICTURE}${file.id}` }
          : { id: file.id };
      editor.view.dispatch(
        editor.state.tr
          .setNodeMarkup(at.pos, undefined, { ...at.node.attrs, ...attrs })
          // Undo takes back the paste and not this, which nobody asked for.
          .setMeta("addToHistory", false),
      );
    } catch {
      dropUnless(blockId, need);
    } finally {
      working.delete(blockId);
    }
  };

  /** A picture that only this window has would be a hole in the page for everyone. One
      on a website may still show the next time. */
  const dropUnless = (blockId: string, need: NonNullable<Need>) => {
    tellWarning("A picture could not be added to this page");
    const at = editor.isDestroyed ? null : blockById(editor.state.doc, blockId);
    if (at && "fetch" in need && need.fetch.startsWith("blob:"))
      editor.view.dispatch(
        editor.state.tr.delete(at.pos, at.pos + at.node.nodeSize),
      );
  };

  let isPasted = false;
  return new Plugin({
    state: {
      init: () => null,
      apply: (tr) => {
        const how = tr.getMeta("uiEvent");
        if (tr.docChanged && (how === "paste" || how === "drop"))
          isPasted = true;
        return null;
      },
    },
    // Only right after pasting. A page from an import is cared for by the import.
    view: () => ({
      update({ state }) {
        if (!isPasted) return;
        isPasted = false;
        for (const { node } of blocksWith(state.doc, ["image", "fileBlock"])) {
          const need = needOf(node, page);
          const { blockId } = node.attrs;
          if (need && blockId) void adopt(blockId, need);
        }
      },
    }),
  });
}
