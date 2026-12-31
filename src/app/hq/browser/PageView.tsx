import type { ReactNode } from "react";
import { AgentCoBrowseBanner } from "@/features/bolster-hq/browser/AgentCoBrowseOverlay";
import { hostOf } from "./address";
import { OpenOutside } from "./OpenOutside";
import { PageLine } from "./PageLine";
import { PagePlace } from "./PagePlace";
import { NO_DOWNLOADS, PageTrouble } from "./PageTrouble";
import { hasNothingToShow, isEmpty, type Page } from "./page";
import { forgetTrouble, usePage } from "./pages";

/** A page in the panel. The app lays it over this place while this is mounted, and puts it
    away afterwards: hidden and silent, with everything else in it going on. What has to be
    said about it stands above it, or in its place when there is nothing to show. */
export function PageView({ id }: { id: string }): ReactNode {
  const page = usePage(id);
  if (!page) return null;
  return (
    <div
      className="flex-1 h-full min-h-0 min-w-0 flex flex-col"
      style={{ background: "var(--b-page)" }}
    >
      {hasNothingToShow(page) ? (
        <PageTrouble page={page} />
      ) : (
        <>
          <Lines page={page} />
          {!isEmpty(page) && <PagePlace key={id} page={page} />}
        </>
      )}
    </div>
  );
}

function Lines({ page: { id, address, trouble } }: { page: Page }) {
  return (
    <>
      <AgentCoBrowseBanner pageId={id} />
      {/* Google decides that by what kind of program asks, so HQ cannot change it. */}
      {hostOf(address) === "accounts.google.com" && (
        <PageLine action={<OpenOutside address={address} />}>
          Google may refuse to sign you in inside an app
        </PageLine>
      )}
      {trouble?.is === "cannotShow" && (
        <PageLine
          action={<OpenOutside address={trouble.address} />}
          onClose={() => forgetTrouble(id)}
        >
          {NO_DOWNLOADS}
        </PageLine>
      )}
    </>
  );
}
