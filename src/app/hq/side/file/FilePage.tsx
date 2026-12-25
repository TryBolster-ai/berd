import { openPath } from "@tauri-apps/plugin-opener";
import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { useAction } from "@/features/bolster-hq/products/parts";
import { BusyLine, Button } from "@/features/bolster-hq/products/setup/pieces";
import { isWeb } from "../../browser/address";
import { OPEN_OUTSIDE } from "../../browser/OpenOutside";
import { PageLine } from "../../browser/PageLine";
import { PageView } from "../../browser/PageView";
import { hasNothingToShow } from "../../browser/page";
import { movePage, usePage } from "../../browser/pages";
import { wordsOf } from "../../failure";
import { useInPanel } from "../inPanel";
import { Markable } from "../Markable";
import { Message } from "../Message";
import { useFilePage } from "./useFilePage";

const LACKS = {
  neighbours: "Parts of it are missing here",
  end: "It is too long. Only its beginning is shown",
};

/** An HTML file, a PDF or a video, shown as a page.
    @param name its path in the project */
export function FilePage({
  path,
  name,
  kind,
}: {
  path: string;
  name: string;
  kind: "html" | "media";
}) {
  const { changeId } = useInPanel();
  const { id, shown, problem } = useFilePage(changeId, path, kind);
  const page = usePage(id);
  const { error, run } = useAction();
  const openOutside = () =>
    run(() =>
      openPath(path).catch((why) => {
        throw new Error(wordsOf(why));
      }),
    );
  const outside = (
    <Button icon="external" onClick={openOutside}>
      {kind === "html" ? OPEN_OUTSIDE : "Open in its own program"}
    </Button>
  );

  if (!page || !shown)
    return problem ? (
      <Message
        isWrong
        title="This file did not open"
        actions={problem.isGone ? null : outside}
      >
        {problem.words}
      </Message>
    ) : (
      <div className="flex-1 grid place-items-center">
        <BusyLine>Opening the file</BusyLine>
      </div>
    );
  return (
    <>
      <Bar name={name}>{outside}</Bar>
      {error && (
        <PageLine icon="warning">
          <span role="alert">{error}</span>
        </PageLine>
      )}
      {problem && <PageLine icon="warning">{problem.words}</PageLine>}
      {/* A link in it leads to a website, in the same place and without a bar to come back. */}
      {isWeb(page.address) ? (
        <PageLine
          action={
            <Button onClick={() => movePage(id, { to: page.target })}>
              Back to the file
            </Button>
          }
        >
          This is not the file any more
        </PageLine>
      ) : (
        shown.lacks && <PageLine>{LACKS[shown.lacks]}</PageLine>
      )}
      {hasNothingToShow(page) ? (
        <PageView id={id} />
      ) : (
        <Markable of={name} pageId={id}>
          <PageView id={id} />
        </Markable>
      )}
    </>
  );
}

function Bar({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <div
      className="shrink-0 flex items-center gap-2 pl-4 pr-2 py-1.5"
      style={{
        background: "var(--b-white)",
        borderBottom: "1px solid var(--b-line-card)",
      }}
    >
      <FaIcon
        name="file"
        className="w-3 h-3 shrink-0"
        style={{ color: "var(--b-pitch-600)" }}
      />
      <span
        className="flex-1 min-w-0 truncate text-xs"
        style={{ color: "var(--b-pitch-600)" }}
        title={name}
      >
        {name}
      </span>
      {children}
    </div>
  );
}
