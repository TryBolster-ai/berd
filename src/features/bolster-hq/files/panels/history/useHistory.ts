import { useEffect } from "react";
import { create } from "zustand";
import { onRealtime } from "../../../platform/realtime";
import { fileApi } from "../../api";
import type { FileHistory, FileVersion } from "../../types";
import { fileOf } from "../../useFiles";
import { latest } from "../latest";

interface Loaded {
  history: FileHistory | null;
  problem: string | null;
}
const NOTHING: Loaded = { history: null, problem: null };

/* Kept outside the panel, because a page that shows an earlier version needs to
   know which one came before it. */
const useStore = create<Record<string, Loaded>>(() => ({}));
const loaders = new Map<string, () => Promise<void>>();

export function loadHistory(fileId: string) {
  const load =
    loaders.get(fileId) ??
    latest(async () => {
      try {
        const history = await fileApi.history(fileId);
        useStore.setState({ [fileId]: { history, problem: null } });
      } catch (err) {
        useStore.setState((s) => ({
          [fileId]: {
            history: s[fileId]?.history ?? null,
            problem: (err as Error).message,
          },
        }));
      }
    });
  loaders.set(fileId, load);
  return load();
}

/** The history of a file, kept as it is on the server. */
export function useHistory(fileId: string): Loaded {
  useEffect(() => {
    void loadHistory(fileId);
    const stops = [
      onRealtime("connected", () => void loadHistory(fileId)),
      onRealtime("file_changed", (data) => {
        // The history of a database is that of its rows.
        const id = String(data.fileId);
        if (id === fileId || fileOf(id)?.parentId === fileId)
          void loadHistory(fileId);
      }),
    ];
    return () => {
      for (const stop of stops) stop();
    };
  }, [fileId]);
  return useStore((s) => s[fileId]) ?? NOTHING;
}

/** Shows a new name at once, and takes it back when the server refuses. */
export async function nameVersion(
  fileId: string,
  version: FileVersion,
  name: string,
) {
  const set = (value: string | null) =>
    useStore.setState((s) => {
      const { history } = s[fileId] ?? NOTHING;
      return history
        ? {
            [fileId]: {
              problem: null,
              history: {
                ...history,
                versions: history.versions.map((v) =>
                  v.id === version.id ? { ...v, name: value } : v,
                ),
              },
            },
          }
        : s;
    });
  set(name.trim() || null);
  try {
    await fileApi.nameVersion(fileId, version.id, name.trim());
  } catch (err) {
    set(version.name);
    throw err;
  }
}
