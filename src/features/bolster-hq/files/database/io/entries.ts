import { useBolsterHqStore } from "../../../store/useBolsterHqStore";
import { tellDone, tellProblem } from "../../drive/tell";
import { fileLink } from "../../links";
import type { MenuEntry } from "../../ui/Menu";
import type { ViewHere } from "../ViewContext";
import { saveCsv } from "./exportCsv";

/** What can be done with a database as a whole. */
export const databaseEntries = (
  here: ViewHere,
  onImport: () => void,
): MenuEntry[] => {
  const { databaseId, readOnly, inPage } = here;
  return [
    ...(inPage
      ? [
          {
            label: "Open as a full page",
            icon: "expand" as const,
            onSelect: () => useBolsterHqStore.getState().openFile(databaseId),
          },
        ]
      : []),
    {
      label: "Copy link to this view",
      icon: "link",
      onSelect: () =>
        navigator.clipboard
          .writeText(fileLink(databaseId, `view:${here.view.id}`))
          .then(() => tellDone("Link copied"), tellProblem),
    },
    "line",
    ...(readOnly
      ? []
      : [
          {
            label: "Import CSV",
            icon: "import" as const,
            onSelect: onImport,
          },
        ]),
    {
      label: "Export this view as CSV",
      icon: "download",
      onSelect: () => saveCsv(here),
    },
  ];
};
