import { vi } from "vitest";
import { HqServerError } from "../../platform/bridge";
import { databaseApi } from "../database/api";
import { applyChange, readProps, type Values } from "../database/model";
import { usePending } from "../database/store/pending";
import { rowNow } from "../database/store/snapshot";
import type { HqFile } from "../types";
import { useFiles } from "../useFiles";
import { DATABASE, databaseFile, row } from "./databaseRows";
import { byId } from "./driveFiles";

/* A server for tests of saving. It answers when it is told to, so that a test can look
   at what is on screen in the meantime. */

let answers: (() => void)[] = [];
/** What goes wrong with every request until it is null again. */
let trouble: Error | null = null;
let made = 0;

export const REFUSED = new HqServerError("HQ cannot save that", 400);
export const CUT_OFF = new Error("The HQ server could not be reached");
export const setTrouble = (err: Error | null) => {
  trouble = err;
};

const nextMoment = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Lets the server answer everything it was asked, one after the other. */
export async function serverAnswers() {
  await nextMoment();
  do {
    for (const answer of answers.splice(0)) answer();
    await nextMoment();
  } while (answers.length > 0);
}

const later = <T>(work: () => T): Promise<T> =>
  new Promise((resolve, reject) => {
    answers.push(() => {
      if (trouble) reject(trouble);
      else resolve(work());
    });
  });

export const files = () => useFiles.getState().files;
export const values = (id: string) =>
  (rowNow(DATABASE, id)?.props?.values ?? {}) as Values;
/** Someone else, or the server, changes a file. */
export const arrives = (file: HqFile) =>
  useFiles.setState((s) => ({ files: { ...s.files, [file.id]: file } }));
export const withValues = (id: string, more: Values): HqFile => ({
  ...files()[id],
  props: { values: { ...(files()[id].props?.values as Values), ...more } },
});

/** Two rows, Attic and Barn, and a server that knows no more than them. */
export function startServer() {
  answers = [];
  trouble = null;
  usePending.setState({ steps: [], cutOff: false });
  useFiles.setState({
    files: byId(
      databaseFile(),
      row("Attic", { budget: 1, stage: "todo" }, { position: 1 }),
      row("Barn", { budget: 2 }, { position: 2 }),
    ),
    inPage: {},
    refresh: async () => {},
  });
  vi.spyOn(databaseApi, "changeRows").mockImplementation((_id, edits) =>
    later(() =>
      edits.map((e) => ({
        ...withValues(e.id, e.values ?? {}),
        ...(e.title !== undefined && { title: e.title }),
        ...(e.position !== undefined && { position: e.position }),
      })),
    ),
  );
  vi.spyOn(databaseApi, "change").mockImplementation((id, changes) =>
    later(() => {
      const file = files()[id];
      const props = changes.reduce(applyChange, readProps(file.props));
      return [{ ...file, props: { ...props } }];
    }),
  );
  vi.spyOn(databaseApi, "convert").mockImplementation(() =>
    later(() => ({ leftOut: { names: 0, rows: 0 } })),
  );
  vi.spyOn(databaseApi, "addRows").mockImplementation((id, { rows }) =>
    later(() =>
      rows.map((r) => {
        made += 1;
        return row(`made-${made}`, r.values, {
          parentId: id,
          title: r.title ?? "",
          position: r.position ?? 100 + made,
        });
      }),
    ),
  );
  vi.spyOn(databaseApi, "trash").mockImplementation((_id, ids, back) =>
    later(() => {
      for (const id of ids)
        arrives({ ...files()[id], trashedAt: back ? null : "2026-12-16" });
    }),
  );
}
