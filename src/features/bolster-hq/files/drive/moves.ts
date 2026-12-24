import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { fileApi } from "../api";
import { canDo, type GivenRole, type HqFile, titleOf } from "../types";
import { fileActions, useFiles } from "../useFiles";
import { each } from "./actions";
import {
  afterMove,
  type Audience,
  audienceOf,
  describeChange,
  mayChange,
  TOP,
} from "./audience";
import { inBatches } from "./batches";
import { ask } from "./dialogs";
import { nameThem } from "./names";
import { type Files, isWithin, listedIn, shownIn, topOnly } from "./tree";
import { tellProblem } from "./tell";
import { undoable } from "./undo";

const filesNow = () => useFiles.getState().files;

/** Pages hold only pages, because nobody would find a spreadsheet inside one. */
const holds = (folder: HqFile, file: HqFile) =>
  folder.kind === "folder" ||
  ((folder.kind === "page" || folder.kind === "database") &&
    (file.kind === "page" || file.kind === "database"));

/** Whether these can go there at all, to light up only places that work. Null is
    the top. */
export function canMoveTo(
  files: Files,
  chosen: HqFile[],
  folderId: string | null,
): boolean {
  const folder = folderId ? files[folderId] : null;
  if (folder === undefined || chosen.length === 0) return false;
  if (folder && (!canDo(folder, "editor") || folder.trashed)) return false;
  return chosen.every(
    (f) =>
      canDo(f, "editor") &&
      !f.trashed &&
      (!folder || (holds(folder, f) && !isWithin(files, folder, f.id))),
  );
}

/** Said while asking about many files. */
const WHO = "Checking who can open them";

const everyoneAt = (folder: HqFile | null): GivenRole | null =>
  folder ? folder.everyone : TOP.everyone;

const audienceAt = async (id: string | null): Promise<Audience> =>
  id ? audienceOf(await fileApi.people(id)) : TOP;

/** In a folder that this person may not open, such as someone's private one with a
    file of theirs in it. They do not know which, so they cannot put it back there. */
const inUnseenFolder = (f: HqFile) =>
  !f.parentId && !f.brain && f.access === null && f.everyone === null;

/**
 * Says who gains or loses access and asks whether to go on. True without asking
 * when nobody does.
 *
 * Someone who does not own a file is not asked: the server lets only owners change
 * who can open it, and says so.
 */
async function agreeToMove(
  chosen: HqFile[],
  folder: HqFile | null,
): Promise<boolean> {
  const to = everyoneAt(folder);
  const affected = chosen.filter(
    (f) =>
      canDo(f, "owner") &&
      mayChange(f, to) &&
      f.parentId !== (folder?.id ?? null),
  );
  if (affected.length === 0) return true;
  const { people, currentUserId } = useBolsterHqStore.getState();
  const others = people.filter(
    (p) => p.id !== currentUserId && !p.permissions?.includes("admin"),
  );
  // They are mostly from one folder, which is asked about once.
  const places = new Map<string | null, Promise<Audience>>();
  const placeOf = (id: string | null) => {
    const known = places.get(id) ?? audienceAt(id);
    places.set(id, known);
    return known;
  };
  const target = await placeOf(folder?.id ?? null);
  const it =
    affected.length === 1 && affected[0].kind !== "folder" ? "it" : "them";
  const lines = new Map<string, HqFile[]>();
  const looked = await inBatches(affected, WHO, async (file) => {
    const [now, from] = await Promise.all([
      audienceAt(file.id),
      placeOf(file.parentId),
    ]);
    const after = afterMove(file, now, from, target);
    for (const line of describeChange(now, after, others, it)) {
      const list = lines.get(line);
      if (list) list.push(file);
      else lines.set(line, [file]);
    }
  });
  const refused = looked.find((r) => r.status === "rejected");
  // Not knowing who would lose it is no reason to go on.
  if (refused) throw refused.reason;
  if (looked.length < affected.length) return false;
  if (lines.size === 0) return true;
  const place = folder ? `“${titleOf(folder)}”` : "All files";
  const text = [...lines].map(([line, files]) =>
    files.length === affected.length ? line : `${nameThem(files)}: ${line}`,
  );
  if (affected.some((f) => f.kind === "folder"))
    text.push("This includes what is in the folder.");
  return (
    (await ask({
      title: `Move ${nameThem(chosen)} to ${place}?`,
      text,
      confirm: "Move",
    })) !== null
  );
}

/** Where to put files between two others: as many places as asked for, or null when
    there is no room left between them. */
export function placesBetween(
  before: number | undefined,
  after: number | undefined,
  count: number,
): number[] | null {
  const start = before ?? (after ?? 1) - count - 1;
  const end = after ?? start + count + 1;
  const gap = (end - start) / (count + 1);
  if (gap < 1e-6) return null;
  return Array.from({ length: count }, (_, i) => start + gap * (i + 1));
}

/**
 * Moves files into a folder, or into an order.
 *
 * Shown at once. Files that the server refuses go back, and the others stay moved.
 *
 * @param before the file they go in front of. Null puts them last, and leaving it
 *   out lets the server choose.
 * @param along what else changes with it, once they are there, also when they were
 *   already. Not when nothing moved or someone chose not to. It gives what takes that
 *   back, for the same undo.
 */
export async function moveFiles(
  chosen: HqFile[],
  folderId: string | null,
  before?: string | null,
  along?: () => () => void,
): Promise<void> {
  const files = filesNow();
  const list = topOnly(files, chosen).map((f) => files[f.id] ?? f);
  const ordered = before !== undefined;
  const moving = ordered ? list : list.filter((f) => f.parentId !== folderId);
  if (list.length && !moving.length) along?.();
  if (!canMoveTo(files, moving, folderId)) return;
  const folder = folderId ? files[folderId] : null;
  try {
    if (!(await agreeToMove(moving, folder))) return;
  } catch (err) {
    tellProblem(err);
    return;
  }

  const places = ordered ? placesFor(files, moving, folderId, before) : null;
  const changes = [
    ...(places?.others ?? []).map(([file, position]) => ({
      file,
      change: { position },
    })),
    ...moving.map((file, i) => ({
      file,
      change: {
        ...(file.parentId === folderId ? {} : { parentId: folderId }),
        ...(places ? { position: places.own[i] } : {}),
      },
    })),
  ];
  let backAlong: (() => void) | undefined;
  const move = async () => {
    const results = await inBatches(
      changes,
      "Moving files",
      ({ file, change }) => fileActions.update(file.id, change),
    );
    const refused = results.find((r) => r.status === "rejected");
    if (refused) tellProblem(refused.reason);
    const own = results.slice(changes.length - moving.length);
    const moved = moving.filter((_, i) => own[i]?.status === "fulfilled");
    if (moved.length) backAlong = along?.();
    return moved;
  };
  const elsewhere = moving.some((f) => f.parentId !== folderId);
  await undoable(
    move(),
    async (done) => {
      await putBack(done, folderId);
      backAlong?.();
    },
    // A new order is there to see.
    elsewhere
      ? (done) =>
          `Moved ${nameThem(done)} to ${folder ? `“${titleOf(folder)}”` : "All files"}`
      : undefined,
  );
}

/** One place up or down among those beside it.
    @param isShown leaves out those that are not beside it on the screen */
export async function moveFileBy(
  file: HqFile,
  by: 1 | -1,
  isShown: (file: HqFile) => boolean = () => true,
) {
  if (!canDo(file, "editor")) return;
  const files = filesNow();
  const parentId = shownIn(files, file.id);
  const beside = listedIn(files, parentId).filter(isShown);
  const now = beside.findIndex((f) => f.id === file.id);
  if (!beside[now + by]) return;
  const before = by < 0 ? beside[now - 1].id : (beside[now + 2]?.id ?? null);
  await moveFiles([file], parentId, before);
}

/** @param moved the files as they were before
    @param folderId where they are now */
async function putBack(moved: HqFile[], folderId: string | null) {
  const stay = moved.filter(
    (f) => f.parentId !== folderId && inUnseenFolder(f),
  );
  await each(
    moved.filter((f) => !stay.includes(f)),
    "Moving files back",
    (f) =>
      fileActions.update(f.id, {
        position: f.position,
        ...(f.parentId === folderId ? {} : { parentId: f.parentId }),
      }),
  );
  // At the top everyone could open them, which nobody asked for.
  if (stay.length)
    tellProblem(
      new Error(
        `${nameThem(stay)} came from a folder you cannot open, so HQ cannot put ${stay.length === 1 ? "it" : "them"} back`,
      ),
    );
}

/** The places that put `moving` in front of `before`. When there is no room, all
    files there get new ones. */
function placesFor(
  files: Files,
  moving: HqFile[],
  folderId: string | null,
  before: string | null,
): { own: number[]; others: [HqFile, number][] } {
  const ids = new Set(moving.map((f) => f.id));
  const rest = listedIn(files, folderId).filter((f) => !ids.has(f.id));
  const found = rest.findIndex((f) => f.id === before);
  const at = found < 0 ? rest.length : found;
  const own = placesBetween(
    rest[at - 1]?.position,
    rest[at]?.position,
    moving.length,
  );
  if (own) return { own, others: [] };
  return {
    own: moving.map((_, i) => at + i + 1),
    others: rest.map((f, i) => [f, i < at ? i + 1 : i + moving.length + 1]),
  };
}
