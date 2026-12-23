import {
  type EmbedPdfViewerElement,
  PDFViewer,
  type Viewer,
} from "@embedpdf/viewer-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { filenameOf, saveBlob } from "../../download";
import { openFileActions } from "../../screen/useOpenFile";
import { canDo } from "../../types";
import { ConflictDialog } from "../ConflictDialog";
import { copyPlaceLink } from "../copyPlaceLink";
import { EditorNotice } from "../EditorNotice";
import type { EditorProps } from "../registry";
import { useIsOpenFile } from "../useIsOpenFile";
import { watchChanges } from "./changes";
import { passKeysOn, scrollWithKeys } from "./keys";
import { forgetOthersSignatures } from "./ownSignatures";
import type { PdfFile } from "./pdfFile";
import { usePdfFile } from "./usePdfFile";
import { spotOf, usePdfHandle } from "./usePdfHandle";
import { type PdfActions, themeFor, VIEWER_CONFIG } from "./viewerConfig";

/**
 * Opens a PDF to read, mark up, fill in and sign, and to turn, move, add and delete
 * its pages. The PDF itself keeps all of it, so it looks the same in any other
 * program.
 *
 * It does not change text that is already on a page, and does not read words in
 * scanned pages.
 */
export default function PdfEditor(props: EditorProps) {
  const { file, version, readOnly } = props;
  const dark = useBolsterHqStore((s) => s.theme === "dark");
  const me = useBolsterHqStore((s) => s.currentUserId);
  const name = useBolsterHqStore(
    (s) => s.people.find((p) => p.id === s.currentUserId)?.name,
  );
  const latest = useRef<Viewer | null>(null);
  const element = useRef<EmbedPdfViewerElement | null>(null);
  /** The viewer once the pages are there, new each time other bytes are. */
  const [opened, setOpened] = useState<{ viewer: Viewer } | null>(null);
  const isOpenFile = useIsOpenFile(file.id);
  const { pdf, startEngine, blob, problem, conflict, endConflict } = usePdfFile(
    props,
    isOpenFile,
    latest,
  );
  const current = useRef<PdfFile | null>(null);
  current.current = pdf;

  /* Other bytes come in place of the ones on screen and the person stays where they
     were in them. */
  const [shown, show] = useState<Blob | null>(null);
  const place = useRef<ReturnType<typeof placeIn>>(null);
  useEffect(() => {
    let isLatest = true;
    void forgetOthersSignatures(me ?? "")
      .catch((err) => console.error("[files]", err))
      .then(() => {
        if (!isLatest) return;
        place.current = placeIn(latest.current);
        show(blob);
      });
    return () => {
      isLatest = false;
    };
  }, [blob, me]);

  const onReady = useCallback((made: Viewer) => {
    latest.current = made;
    setOpened(null);
    let stop = () => {};
    made.documents.onOpened(() => {
      // The parts of the viewer that can be listened to come with the pages.
      stop();
      stop = watchChanges(made, element.current, {
        onNotes: () => current.current?.changedNotes(),
        onValue: (field, value) => current.current?.changedValue(field, value),
        onRest: () => current.current?.changedRest(),
        onTyping: () => current.current?.typing(),
      });
      if (place.current) made.tryGet("stage")?.applyViewState(place.current);
      current.current?.opened(made);
      setOpened({ viewer: made });
    });
  }, []);
  useEffect(() => {
    if (opened && element.current)
      return scrollWithKeys(opened.viewer, element.current);
  }, [opened]);
  useEffect(() => {
    if (opened && element.current && isOpenFile)
      return passKeysOn(element.current);
  }, [opened, isOpenFile]);

  const flush = useCallback(async () => current.current?.flush(), []);
  const selected = usePdfHandle({
    fileId: file.id,
    opened: isOpenFile ? opened : null,
    flush,
  });

  const theme = useMemo(() => themeFor(dark), [dark]);
  const identity = useMemo(
    () => ({ userId: me ?? "", displayName: name }),
    [me, name],
  );
  const actions: PdfActions = {
    canComment: isOpenFile && !version && canDo(file, "commenter"),
    comment: () => openFileActions.startComment(selected.current),
    // What went wrong is in the bar above the file.
    save: () => void flush().catch(() => {}),
    download: async () => {
      const bytes = await latest.current?.documents.download();
      if (bytes)
        saveBlob(
          new Blob([bytes as Uint8Array<ArrayBuffer>]),
          filenameOf(file),
        );
    },
    copyPageLink: () => {
      const page = latest.current?.get("stage").getCurrentPageIndex() ?? 0;
      void copyPlaceLink(file.id, spotOf(page + 1));
    },
  };

  if (!shown || !pdf)
    return <EditorNotice problem={problem} onRetry={() => void pdf?.retry()} />;
  return (
    <>
      <PDFViewer
        {...VIEWER_CONFIG}
        engine={startEngine}
        src={shown}
        sync={pdf.sync}
        theme={theme}
        identity={identity}
        readOnly={readOnly}
        appState={actions}
        elementRef={element}
        onReady={onReady}
        className="block h-full"
      />
      {conflict && (
        <ConflictDialog file={file} saver={conflict} onClose={endConflict} />
      )}
    </>
  );
}

/** Page, zoom and how the pages are laid out. */
const placeIn = (viewer: Viewer | null) =>
  viewer?.tryGet("stage")?.getViewState() ?? null;
