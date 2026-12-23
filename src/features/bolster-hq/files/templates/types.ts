import type { Column } from "../database/model";
import type { PageLine } from "../previews/types";
import type { HqFile } from "../types";

/** A template that comes with HQ, as the server describes it. It is no file until
    someone uses it. See server/files/templates/ready.mjs. */
export interface ReadyTemplate {
  id: string;
  kind: "page" | "database";
  title: string;
  icon: string | null;
  cover: string | null;
  /** What it is for, in one line. */
  about: string;
  /** How its page begins, for a small picture of it. */
  lines: PageLine[];
  /** Of a database, its columns. */
  props: { columns?: Column[] };
}

/** What someone can start from: one of the company's, which is a file like any other, or
    one that comes with HQ. */
export type Template =
  | { is: "file"; file: HqFile }
  | { is: "ready"; ready: ReadyTemplate };

/** What a page that started from a template got, for taking it back. The server's own
    words, which nobody here looks into. */
export type Started = unknown;
