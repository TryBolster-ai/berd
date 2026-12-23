import type { Viewer } from "@embedpdf/viewer-react";
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useOpenFile } from "../../screen/useOpenFile";
import { titleOf } from "../../types";
import type { EditorProps } from "../registry";
import type { Saver } from "../saving";
import { createLastingEngine } from "./lastingEngine";
import { createPdfFile, type PdfFile } from "./pdfFile";

/** Opens the bytes of a PDF and keeps what someone changes in them, see pdfFile.ts.
    `blob` is a new one each time there is something else to show. */
export function usePdfFile(
  { file, version, readOnly }: EditorProps,
  /** Whether it is the file they have open, see useIsOpenFile. */
  isOpenFile: boolean,
  viewer: RefObject<Viewer | null>,
) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Set while the person has to choose between two versions. */
  const [conflict, setConflict] = useState<Saver | null>(null);
  const [pdf, setPdf] = useState<PdfFile | null>(null);
  const [engine] = useState(createLastingEngine);
  const opened = useRef(file);
  opened.current = file;
  const versionId = version?.id;

  // Not a plain effect: those end after the viewer is gone, and what is not saved yet
  // has to be read from it.
  useLayoutEffect(() => {
    const made = createPdfFile({
      file: opened.current,
      versionId,
      readOnly,
      withOthers: isOpenFile,
      viewer: () => viewer.current,
      engine,
      // With a name, for the question about its password.
      onShow: (bytes) => setBlob(new File([bytes], titleOf(opened.current))),
      onProblem: setProblem,
      onConflict: setConflict,
    });
    setPdf(made);
    return () => {
      setConflict(null);
      made.close();
    };
  }, [versionId, readOnly, isOpenFile, viewer, engine]);

  const { rev } = file;
  useEffect(() => pdf?.heard(rev), [pdf, rev]);

  const others = useOpenFile((s) => s.visitors.length);
  useEffect(() => {
    if (isOpenFile && others > 0) pdf?.met();
  }, [pdf, isOpenFile, others]);

  return {
    pdf,
    startEngine: engine.start,
    blob,
    problem,
    conflict,
    endConflict: useCallback(() => {
      setConflict(null);
      if (useOpenFile.getState().visitors.length) pdf?.met();
    }, [pdf]),
  };
}
