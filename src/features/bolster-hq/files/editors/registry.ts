import { type ComponentType, type LazyExoticComponent, lazy } from "react";
import type { FileKind, FileVersion, HqFile } from "../types";

export interface EditorProps {
  file: HqFile;
  /** They may look but not change, or this is an earlier version. */
  readOnly: boolean;
  /** Set to show that version instead of the file as it is now. */
  version: FileVersion | null;
}

type Editor = LazyExoticComponent<ComponentType<EditorProps>>;

/** The code of an editor could not be fetched: no connection, or HQ was updated since
    this tab was opened and has other code by now. */
export class EditorNotLoaded extends Error {}

const AGAIN_MS = 1_500;

/** Fetched a second time before it gives up, because React remembers a failure for as
    long as the tab is open. */
const editor = (get: () => Promise<{ default: ComponentType<EditorProps> }>) =>
  lazy(() =>
    get()
      .catch(() => new Promise((next) => setTimeout(next, AGAIN_MS)).then(get))
      .catch((err: Error) => {
        throw new EditorNotLoaded(err.message);
      }),
  );

const page = editor(() => import("./page/PageEditor"));
const office = editor(() => import("./office/OfficeEditor"));
const pdf = editor(() => import("./pdf/PdfEditor"));
const media = editor(() => import("./media/MediaViewer"));
const text = editor(() => import("./text/TextEditor"));
const database = editor(() => import("../database/DatabaseEditor"));

/** What opens each kind of file. Loaded when the first one is opened, because the
    office editors alone are larger than the rest of HQ. */
export const EDITORS: Record<Exclude<FileKind, "folder">, Editor | null> = {
  page,
  database,
  document: office,
  sheet: office,
  slides: office,
  pdf,
  image: media,
  video: media,
  audio: media,
  text,
  other: null,
};
