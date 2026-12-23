import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { onRealtime } from "../../../platform/realtime";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { fileApi } from "../../api";
import type { FilePeople, HqFile, ShareChange } from "../../types";
import { fileActions, fileOf, useFiles } from "../../useFiles";
import { useNames } from "../people";
import { type Above, foldersAbove, membersOf, undoOf } from "./audience";
import { changeWords } from "./words";

interface Loaded {
  audience: FilePeople;
  above: Above[];
}

const load = async (file: HqFile): Promise<Loaded> => {
  const folders = foldersAbove(file, useFiles.getState().files);
  const [audience, ...theirs] = await Promise.all(
    [file, ...folders].map((f) => fileApi.people(f.id)),
  );
  return {
    audience,
    above: folders.map((f, i) => ({ file: f, audience: theirs[i] })),
  };
};

/** Who can use a file, kept as it is on the server, and how to change that. */
export function useSharing(file: HqFile, sameAs: string) {
  const { nameOf } = useNames();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  /* An answer from before the last change, or before it was asked again, is out of
     date and would take back what is on screen. */
  const asked = useRef(0);
  const saving = useRef(0);

  const refresh = useCallback(async () => {
    // Every change ends with a refresh of its own.
    if (saving.current > 0) return;
    const turn = ++asked.current;
    try {
      // The newest, as what it follows may just have changed.
      const now = await load(fileOf(file.id) ?? file);
      if (turn !== asked.current) return;
      setLoaded(now);
      setProblem(null);
    } catch (err) {
      if (turn === asked.current) setProblem((err as Error).message);
    }
  }, [file]);
  useEffect(() => {
    void refresh();
    // Who can use a folder changes who can use what is in it.
    return onRealtime("file_changed", ({ tree }) => {
      if (tree) void refresh();
    });
  }, [refresh]);

  const members = loaded
    ? membersOf(file, loaded.audience, loaded.above, nameOf)
    : null;

  /** Changes it at once and offers to undo that. */
  const change = async (next: ShareChange, { undo = true } = {}) => {
    const back = undoOf(next, file, members ?? []);
    const above = loaded?.above[0]?.audience;
    asked.current++;
    saving.current++;
    if (next.access !== undefined || next.everyone)
      fileActions.put({
        ...file,
        access: next.access === undefined ? file.access : next.access,
        everyone:
          next.access === "private"
            ? null
            : next.access === null && above
              ? above.everyone
              : (next.everyone ?? file.everyone ?? "editor"),
      });
    if (loaded && next.people)
      setLoaded({ ...loaded, audience: withPeople(loaded, next.people) });
    try {
      await fileApi.share(file.id, next);
      toast(changeWords(next, file, sameAs, nameOf), {
        // One at a time, as people try a few before they are done.
        id: "file-sharing",
        action: undo
          ? {
              label: "Undo",
              onClick: () =>
                void fileApi
                  .share(file.id, back)
                  .catch((err: Error) => toast.error(err.message)),
            }
          : undefined,
      });
    } catch (err) {
      // Only this. The file may have been renamed or saved in the meantime.
      const now = fileOf(file.id);
      if (now)
        fileActions.put({
          ...now,
          access: file.access,
          everyone: file.everyone,
        });
      toast.error((err as Error).message);
    }
    saving.current--;
    await refresh();
  };

  const people = useBolsterHqStore((s) => s.people);
  const admins = people
    .filter((p) => p.permissions?.includes("admin"))
    .map((p) => p.id);
  return { members, admins, problem, change };
}

function withPeople(
  { audience, above }: Loaded,
  change: NonNullable<ShareChange["people"]>,
): FilePeople {
  const inherited = above[0]?.audience.people ?? [];
  const rest = audience.people.filter((p) => !(p.personId in change));
  const changed = Object.entries(change).flatMap(([personId, role]) => {
    const now = role ?? inherited.find((p) => p.personId === personId)?.role;
    return now ? [{ personId, role: now }] : [];
  });
  return { ...audience, people: [...rest, ...changed] };
}
