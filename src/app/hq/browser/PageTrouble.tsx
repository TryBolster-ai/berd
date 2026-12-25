import { Muted } from "@/features/bolster-hq/products/parts";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import { useKeyboardOf } from "./keyboard";
import { OpenOutside } from "./OpenOutside";
import { addressOutside, type Page } from "./page";
import { movePage } from "./pages";

export const NO_DOWNLOADS = "HQ does not download files";

/** In the place of a page that did not open, or of one that is only a download. The page that
    was there before it is one press on Back away. It is said at once, because the person
    waits for it. */
export function PageTrouble({ page }: { page: Page }) {
  const { trouble } = page;
  const outside = addressOutside(page);
  const words = useKeyboardOf(page.id);
  if (!trouble) return null;
  const hasFailed = trouble.is === "failed";
  return (
    <div className="flex-1 min-h-0 overflow-y-auto b-scroll grid place-items-center p-6">
      <div className="max-w-sm space-y-4 text-center">
        <div
          ref={words}
          tabIndex={-1}
          role="alert"
          className="space-y-1 focus-override outline-none [box-shadow:none]"
        >
          <p
            className="text-sm font-medium"
            style={{ color: "var(--b-pitch)" }}
          >
            {hasFailed ? "This page did not open" : NO_DOWNLOADS}
          </p>
          {hasFailed && (
            <Muted className="block break-words">{trouble.words}</Muted>
          )}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {hasFailed && (
            <Button
              kind="main"
              icon="refresh"
              onClick={() => movePage(page.id, "reload")}
            >
              Try again
            </Button>
          )}
          {outside && <OpenOutside address={outside} />}
        </div>
      </div>
    </div>
  );
}
