import { useSyncExternalStore } from "react";
import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import type { HqFile } from "../../types";
import { useFiles } from "../../useFiles";
import type { World } from "../model";
import { usePending } from "./pending";
import { type Database, databaseNow, worldNow } from "./snapshot";

const subscribe = (tell: () => void) => {
  const stops = [
    useFiles.subscribe(tell),
    usePending.subscribe(tell),
    // For the names of people.
    useBolsterHqStore.subscribe((s, before) => {
      if (s.people !== before.people) tell();
    }),
  ];
  return () => {
    for (const stop of stops) stop();
  };
};

/** A database with its rows, as everyone sees them and with what this person just
    did. Null when it is gone or not theirs to see. */
export const useDatabase = (id: string): Database | null =>
  useSyncExternalStore(subscribe, () => databaseNow(id));

/** What its cells say, with those of the databases it is linked to. */
export const useWorld = (id: string): World<HqFile> | null =>
  useSyncExternalStore(subscribe, () => worldNow(id));
