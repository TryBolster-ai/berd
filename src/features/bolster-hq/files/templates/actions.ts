import { create } from "zustand";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { accessAt, type Destination } from "../drive/actions";
import { tell, tellProblem } from "../drive/tell";
import { undoable } from "../drive/undo";
import { todayHere } from "../drive/when";
import { type HqFile, titleOf } from "../types";
import { fileActions, useFiles } from "../useFiles";
import { templateApi } from "./api";

const open = (id: string) => useBolsterHqStore.getState().openFile(id);

/** What is copied right now, as the id of the template or of the file that becomes one. */
const useCopying = create<{ id: string | null }>(() => ({ id: null }));
export const useIsCopying = (id: string) => useCopying((s) => s.id === id);

/** One at a time. Files open with a double click in the Drive, and the second click on a
    template used to make a second file. */
async function copying(id: string, work: () => Promise<unknown>) {
  if (useCopying.getState().id) return;
  useCopying.setState({ id });
  try {
    await work();
  } catch (err) {
    tellProblem(err);
  } finally {
    useCopying.setState({ id: null });
  }
}

/** Keeps a copy of it as a template. They stay in the file, because they are at work in
    it, and are told who can use the template: whoever can see the file. */
export const saveAsTemplate = (file: HqFile) =>
  copying(file.id, async () => {
    const made = await templateApi.save(file.id);
    fileActions.put(made);
    tell(
      made.everyone === null
        ? `“${titleOf(made)}” is now a template that only you can use, until you share it`
        : `“${titleOf(made)}” is now a template for everyone`,
      { action: { label: "Open", onClick: () => open(made.id) } },
    );
  });

/** Makes a file from a template and opens it.
    @param template the id of a file, or of one that comes with HQ */
export const newFrom = (template: string, to: Destination) =>
  copying(template, async () => {
    const file = await templateApi.use({
      template,
      parentId: to.parentId,
      access: accessAt(to),
      today: todayHere(),
    });
    fileActions.put(file);
    to.onMade?.(file);
    // What is in it was made with it. Unknown here, it would show as not shared.
    await useFiles.getState().refresh();
    open(file.id);
  });

/** Fills an empty page. It can be taken back for a moment, because the first template
    someone tries is often not the one. */
export const fillFrom = (page: HqFile, template: string, title: string) =>
  copying(template, async () => {
    const start = async () => {
      const { file, done } = await templateApi.start(page.id, {
        template,
        today: todayHere(),
      });
      fileActions.put(file);
      return [done];
    };
    await undoable(
      start(),
      async ([done]) =>
        fileActions.put(await templateApi.undoStart(page.id, done)),
      () => `Started from “${title}”`,
    );
  });
