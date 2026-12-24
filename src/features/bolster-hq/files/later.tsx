import {
  type ComponentProps,
  type ComponentType,
  lazy,
  type ReactNode,
  Suspense,
} from "react";
import { HqDialog } from "../components/HqDialog";
import { loadTwice } from "../lib/loadTwice";
import { closeDialog } from "./drive/dialogs";
import { Loading } from "./ui/Loading";
import { Notice } from "./ui/Notice";

/* The parts of Files that HQ fetches when someone first needs them, so that HQ shows as
   soon in a browser as it would without them. The sidebar shows everyone the company's
   pages, so only what that needs comes with HQ. HqWeb.test.ts keeps it that way. */

/**
 * @param waiting shows while its code is on its way
 * @param Missing shows when that does not arrive. Without it all of HQ would stop.
 */
export function later<P extends object>(
  get: () => Promise<ComponentType<P>>,
  waiting: ReactNode,
  Missing: ComponentType<P>,
) {
  const Part = lazy(async () => ({
    default: await loadTwice(get).catch(() => Missing),
  }));
  return (props: ComponentProps<typeof Part>) => (
    <Suspense fallback={waiting}>
      <Part {...props} />
    </Suspense>
  );
}

const Reload = () => (
  <button
    type="button"
    className="b-btn b-btn-bolster"
    onClick={() => window.location.reload()}
  >
    Reload HQ
  </button>
);
const TITLE = "This could not be loaded";
const TEXT = "Check your connection, then reload.";

const NoView = () => (
  <Notice title={TITLE} text={TEXT}>
    <Reload />
  </Notice>
);
const NoDialog = () => (
  <HqDialog title={TITLE} onClose={closeDialog} footer={<Reload />}>
    <p className="text-sm">{TEXT}</p>
  </HqDialog>
);

/** A file that is open, or the list of them. */
export const FilesView = later(
  async () => (await import("./FilesView")).FilesView,
  <Loading />,
  NoView,
);

/** In the sidebar, where it only shows when something is new. The names and pictures of
    everyone in it are not worth waiting for before HQ shows. */
export const SidebarInbox = later(
  async () => (await import("./panels/inbox/FilesInbox")).FilesInbox,
  null,
  () => null,
);
export const ShareDialog = later(
  async () => (await import("./panels/ShareDialog")).ShareDialog,
  null,
  NoDialog,
);
export const MoveDialog = later(
  async () => (await import("./drive/MoveDialog")).MoveDialog,
  null,
  NoDialog,
);
export const RenameDialog = later(
  async () => (await import("./drive/RenameDialog")).RenameDialog,
  null,
  NoDialog,
);
export const IconDialog = later(
  async () => (await import("./drive/IconDialog")).IconDialog,
  null,
  NoDialog,
);
/** In the sidebar, beside the icon that was clicked. */
export const IconChoices = later(
  async () => (await import("./ui/IconChoices")).IconChoices,
  <Loading />,
  () => <p className="p-3 text-sm">{TEXT}</p>,
);
export const TemplatesDialog = later(
  async () => (await import("./templates/TemplatesDialog")).TemplatesDialog,
  null,
  NoDialog,
);
/** Reads zips, Markdown and tables. */
export const ImportDialog = later(
  async () => (await import("./import/ImportDialog")).ImportDialog,
  null,
  NoDialog,
);
