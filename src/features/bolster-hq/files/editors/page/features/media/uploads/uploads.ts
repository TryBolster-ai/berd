import { newBlockId } from "@hq-shared/page/extensions.mjs";
import type { Editor } from "@tiptap/core";
import { isChangeOrigin } from "@tiptap/extension-collaboration";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { tellWarning } from "@/features/bolster-hq/files/drive/tell";
import type { HqFile } from "@/features/bolster-hq/files/types";
import type { OpenPage } from "../../types";
import {
  blockById,
  emptyLineAt,
  goBelow,
  idAt,
  placeBelow,
} from "../../inline/common/blocks";
import { type Placeholder, placeholder } from "./placeholder";
import { createQueue, type Queue } from "./queue";
import { blockFor, type Upload } from "./types";
import "./uploads.css";

/* Files that are being uploaded into a page. Until one is there it is only on the
 * screen of whoever added it, because a page that is saved with half a picture in it
 * would stay that way for everyone if the connection broke. */

/** Files that were added together. They stay in their order, whichever is done first. */
interface Batch {
  uploads: Upload[];
  /** The place in the page, and the block it is next to for when others type there. */
  pos: number;
  next: { id: string; side: "before" | "after" } | null;
  /** The ids of the blocks that are there already, by upload. */
  done: Map<string, string>;
}

interface Running {
  batches: Batch[];
  shown: Map<string, Placeholder>;
}

const key = new PluginKey<Running>("pageUploads");

const neighbour = (doc: ProseMirrorNode, pos: number): Batch["next"] => {
  const { nodeBefore, nodeAfter } = doc.resolve(pos);
  if (nodeBefore?.attrs.blockId)
    return { id: nodeBefore.attrs.blockId, side: "after" };
  return nodeAfter?.attrs.blockId
    ? { id: nodeAfter.attrs.blockId, side: "before" }
    : null;
};

const beside = (
  doc: ProseMirrorNode,
  id: string | undefined,
  side: "before" | "after",
): number | null => {
  const at = id ? blockById(doc, id) : null;
  return at && (side === "before" ? at.pos : at.pos + at.node.nodeSize);
};

/** Where one of a batch belongs: after the ones before it that are there already. */
function placeIn(doc: ProseMirrorNode, batch: Batch, upload: Upload): number {
  const { uploads, done } = batch;
  const at = uploads.indexOf(upload);
  for (const earlier of uploads.slice(0, at).reverse()) {
    const pos = beside(doc, done.get(earlier.id), "after");
    if (pos !== null) return pos;
  }
  for (const later of uploads.slice(at + 1)) {
    const pos = beside(doc, done.get(later.id), "before");
    if (pos !== null) return pos;
  }
  return Math.min(batch.pos, doc.content.size);
}

const left = ({ uploads, done }: Batch) =>
  uploads.filter((u) => !done.has(u.id));

export function uploadPlugin(editor: Editor, page: OpenPage) {
  const running: Running = { batches: [], shown: new Map() };
  let queue: Queue | null = null;
  const redraw = () => editor.view.dispatch(editor.state.tr);

  const forget = (upload: Upload) => {
    running.shown.get(upload.id)?.destroy();
    running.shown.delete(upload.id);
    running.batches = running.batches.filter((b) => left(b).length > 0);
  };

  const cancel = (upload: Upload) => {
    queue?.cancel(upload);
    for (const batch of running.batches)
      batch.uploads = batch.uploads.filter((u) => u !== upload);
    forget(upload);
    redraw();
    editor.commands.focus();
  };

  const place = (upload: Upload, file: HqFile) => {
    const batch = running.batches.find((b) => b.uploads.includes(upload));
    if (!batch || editor.isDestroyed) return;
    const { tr, schema } = editor.state;
    const { type, attrs } = blockFor(file);
    const pos = placeIn(tr.doc, batch, upload);
    const blockId = newBlockId();
    tr.insert(pos, schema.nodes[type].create({ ...attrs, blockId }));
    batch.done.set(upload.id, blockId);
    forget(upload);
    editor.view.dispatch(tr);
    batch.done.set(upload.id, idAt(editor, pos));
  };

  const plugin = new Plugin<Running>({
    key,
    state: {
      init: () => running,
      apply(tr, now, _before, { doc }) {
        const added = tr.getMeta(key) as Batch | undefined;
        for (const batch of tr.docChanged ? now.batches : []) {
          const { next } = batch;
          const found =
            next && isChangeOrigin(tr) ? beside(doc, next.id, next.side) : null;
          batch.pos = found ?? tr.mapping.map(batch.pos);
          batch.next = neighbour(doc, batch.pos);
        }
        // Its place is one in the page as this very change leaves it.
        if (added) now.batches.push(added);
        return now;
      },
    },
    view: () => {
      queue = createQueue({
        pageId: page.id,
        onChange: (upload) => running.shown.get(upload.id)?.draw(),
        onDone: place,
      });
      return {
        destroy: () => {
          const lost = queue?.stop() ?? 0;
          for (const shown of running.shown.values()) shown.destroy();
          if (lost > 0)
            tellWarning(
              lost === 1
                ? "A file was not uploaded, because the page was closed"
                : `${lost} files were not uploaded, because the page was closed`,
            );
        },
      };
    },
    props: {
      decorations({ doc }) {
        const widgets = running.batches.flatMap((batch) =>
          left(batch).flatMap((upload) => {
            const shown = running.shown.get(upload.id);
            return shown
              ? Decoration.widget(placeIn(doc, batch, upload), shown.dom, {
                  key: upload.id,
                  side: batch.uploads.indexOf(upload) - batch.uploads.length,
                  ignoreSelection: true,
                  stopEvent: () => true,
                })
              : [];
          }),
        );
        return DecorationSet.create(doc, widgets);
      },
    },
  });

  /** An empty line stays below them, to go on writing in. */
  const add = (files: File[], at = editor.state.selection.from) => {
    const { tr, schema } = editor.state;
    const type = schema.nodes.fileBlock;
    const line = emptyLineAt(tr.doc, at, type);
    const pos = line?.from ?? placeBelow(tr.doc, at, type);
    if (!line) goBelow(tr, pos);
    const uploads = files.map((data) => ({
      id: newBlockId(),
      data,
      isPicture: data.type.startsWith("image/"),
      part: 0,
      state: "waiting" as const,
      problem: null,
    }));
    for (const upload of uploads)
      running.shown.set(
        upload.id,
        placeholder(upload, {
          retry: () => {
            queue?.retry(upload);
            // The button goes away, and with it the focus.
            editor.commands.focus();
          },
          cancel: () => cancel(upload),
        }),
      );
    const batch: Batch = {
      uploads,
      pos,
      next: neighbour(tr.doc, pos),
      done: new Map(),
    };
    editor.view.dispatch(tr.setMeta(key, batch).scrollIntoView());
    queue?.add(uploads);
  };
  return { plugin, add };
}
