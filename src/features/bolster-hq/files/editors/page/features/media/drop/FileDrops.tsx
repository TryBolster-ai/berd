import type { Editor } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { readDrop } from "@/features/bolster-hq/files/drive/dropped";
import {
  tellProblem,
  tellWarning,
} from "@/features/bolster-hq/files/drive/tell";
import { isTauriRuntime } from "@/features/bolster-hq/platform/bridge";
import { keepPlace } from "../../inline/common/held";
import type { OpenPage } from "../../types";
import { type DropPlace, dropPlace } from "./dropPlace";
import { watchDesktopDrops } from "./desktopDrops";
import "./drop.css";

const hasFiles = (e: DragEvent) =>
  Boolean(e.dataTransfer?.types.includes("Files"));

/**
 * Files from the computer can be let go anywhere on the page. A line shows where they
 * will be. A folder's files all go in, without the folder.
 */
export function FileDrops({
  editor,
  page,
}: {
  editor: Editor;
  page: OpenPage;
}) {
  const probe = useRef<HTMLSpanElement>(null);
  const [place, setPlace] = useState<DropPlace | null>(null);

  useEffect(() => {
    const area = editor.view.dom.closest<HTMLElement>(".b-page-scroll");
    if (page.readOnly || !area) return;
    let last: DropPlace | null = null;
    const show = (next: DropPlace | null) => {
      if (next?.top !== last?.top || next?.left !== last?.left) setPlace(next);
      last = next;
    };
    const put = (files: File[], pos: number | null | undefined) => {
      show(null);
      // They can go on to Viewing while a folder is read.
      if (files.length && editor.isEditable)
        editor.commands.putFiles(files, pos ?? editor.state.doc.content.size);
    };
    // Before the editor sees it, which would open its own kind of drop.
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      // Taken from the browser all the same, which would leave HQ to open the file.
      if (e.dataTransfer)
        e.dataTransfer.dropEffect = editor.isEditable ? "copy" : "none";
      show(editor.isEditable ? dropPlace(editor, e.clientX, e.clientY) : null);
    };
    const leave = (e: DragEvent) => {
      if (!area.contains(e.relatedTarget as Node | null)) show(null);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e) || !e.dataTransfer) return;
      e.preventDefault();
      e.stopPropagation();
      if (!editor.isEditable) return show(null);
      const at = dropPlace(editor, e.clientX, e.clientY);
      // A folder takes a moment to read, and others go on typing meanwhile.
      const place = at && keepPlace(editor, at.pos);
      readDrop(e.dataTransfer)
        .then((brought) => {
          if (editor.isDestroyed) return;
          put(
            brought.flatMap((b) => b.file ?? []),
            place?.(),
          );
        })
        .catch(tellProblem);
    };
    area.addEventListener("dragover", over, true);
    area.addEventListener("dragleave", leave, true);
    area.addEventListener("drop", drop, true);
    // Which part of HQ takes a drop in the desktop app, see chat/FileDrop.tsx.
    area.dataset.fileDrop = "";
    const stop = isTauriRuntime()
      ? watchDesktopDrops(area, {
          onOver: (at) =>
            show(
              at && editor.isEditable ? dropPlace(editor, at.x, at.y) : null,
            ),
          onDrop: (files, at, lost) => {
            put(files, dropPlace(editor, at.x, at.y)?.pos);
            if (lost) tellWarning("Some of that could not be read");
          },
        })
      : () => {};
    return () => {
      area.removeEventListener("dragover", over, true);
      area.removeEventListener("dragleave", leave, true);
      area.removeEventListener("drop", drop, true);
      delete area.dataset.fileDrop;
      stop();
    };
  }, [editor, page]);

  const box = probe.current?.offsetParent?.getBoundingClientRect();
  return (
    <>
      <span ref={probe} className="b-probe" />
      {place && box && (
        <div
          className="b-drop-line"
          style={{
            left: place.left - box.left,
            top: place.top - box.top,
            width: place.width,
          }}
        />
      )}
    </>
  );
}
