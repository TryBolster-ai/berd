import type { ReactNode } from "react";
import {
  FaIcon,
  type FaIconName,
} from "@/features/bolster-hq/components/FaIcon";
import {
  Muted,
  plural,
  usePersonName,
} from "@/features/bolster-hq/products/parts";
import {
  Button,
  sentence,
  useWhoDecides,
} from "@/features/bolster-hq/products/setup/pieces";
import type { Change, Product } from "@/features/bolster-hq/products/types";
import { openProduct } from "@/features/bolster-hq/products/useProducts";
import {
  CheckLines,
  GitHubButton,
} from "@/features/bolster-hq/products/work/changeParts";
import {
  mayMerge,
  passedChecks,
} from "@/features/bolster-hq/products/work/changes";
import { HqRelease } from "@/features/bolster-hq/products/work/HqRelease";
import type { Standing } from "./whereItStands";

export interface NextStepProps {
  product: Product;
  change: Change;
  me: string | null;
  standing: Standing;
  isHq: boolean;
  /** The agent is at it, or being called. */
  busy: boolean;
  /** Its folder is no longer on this computer. */
  folderGone: boolean;
  /** Changed lines that came after what was sent. */
  unsentLines: number;
  onGoOn: () => void;
  onContinue?: () => void;
  onFix: () => void;
  onMerge: () => void;
  onCleanUp: () => void;
}

/** What happens next with a change and who has to do something, in the words of what the
    server knows. While it is simply being coded there is nothing to say, and nothing
    shows, unless its folder is gone.

    That used to be said of every change, in the place of all this. Then nobody read that a
    change was merged or that somebody else has it, and the button to make the folder again
    took it away from them. Everywhere else the button to go on makes a new folder too. */
export function NextStep(props: NextStepProps) {
  const { product, change, standing, isHq, busy, folderGone, unsentLines } =
    props;
  const nameOf = usePersonName();
  const who = useWhoDecides(product);
  const { coder, checks, note, prUrl } = change;
  const canMerge = mayMerge(change, product);
  const after = unsentLines > 0 && (
    <Muted className="block">
      {plural(unsentLines, "line")} changed since then. Send{" "}
      {unsentLines === 1 ? "it" : "them"} too if people should get{" "}
      {unsentLines === 1 ? "it" : "them"}.
    </Muted>
  );
  const github = prUrl && <GitHubButton url={prUrl} />;
  const cleanUp = (
    <Button onClick={props.onCleanUp}>Take it off this computer</Button>
  );
  // People go on writing in the same conversation, and what comes of it goes nowhere.
  const left = unsentLines > 0 && (
    <Muted className="block">
      {plural(unsentLines, "changed line")} {unsentLines === 1 ? "was" : "were"}{" "}
      never sent and can not go with it any more.
    </Muted>
  );
  const whenOver = (
    <>
      {props.onContinue && (
        <Button kind="main" disabled={busy} onClick={props.onContinue}>
          Continue
        </Button>
      )}
      <Button
        onClick={() =>
          openProduct(product.id, { tab: "code", codingId: undefined })
        }
      >
        Start a new one
      </Button>
      {cleanUp}
    </>
  );
  const goOn = (label: string) => (
    <Button kind="main" disabled={busy} onClick={props.onGoOn}>
      {label}
    </Button>
  );

  switch (standing) {
    case "here":
      return folderGone && !busy ? (
        <Strip icon="folder" actions={goOn("Make it again")}>
          Its folder is no longer on this computer. What was sent to GitHub
          comes back with a new one, and so does what was saved here with Git.
        </Strip>
      ) : null;
    case "elsewhere":
      return (
        <Strip
          icon="users"
          actions={
            <>
              {goOn("Take it back")}
              {cleanUp}
            </>
          }
        >
          {!coder
            ? "The product manager goes on with this now."
            : coder.personId === props.me
              ? "You went on with this on another computer."
              : `${nameOf(coder.personId)} goes on with this now.`}{" "}
          What is here can not be sent any more, unless you take it back.
        </Strip>
      );
    case "stopped":
      return (
        <Strip icon="pause" actions={goOn("Go on")}>
          {note ? `It was stopped. ${sentence(note)}` : "It was stopped."}
        </Strip>
      );
    case "tests":
      return (
        <Strip
          icon="clock"
          actions={
            <>
              {canMerge && <Button onClick={props.onMerge}>Merge</Button>}
              {github}
            </>
          }
        >
          It was sent, and the tests run on GitHub. That mostly takes some
          minutes, and you can close this meanwhile.
          {change.mergeWhenReadyBy &&
            " HQ merges this version by itself once every check passes."}
          {after}
        </Strip>
      );
    case "problems":
      return (
        <Strip
          icon="warning"
          actions={
            <>
              <Button kind="main" disabled={busy} onClick={props.onFix}>
                Hand it to the agent
              </Button>
              {canMerge && <Button onClick={props.onMerge}>Merge</Button>}
              {github}
            </>
          }
        >
          <ul className="space-y-1">
            {checks
              .filter((check) => check.state === "problem")
              .map((check) => (
                <li key={check.id}>
                  <CheckLines checks={[check]} />
                  {check.detail && (
                    <Muted className="block pl-5.5 whitespace-pre-line line-clamp-3">
                      {check.detail}
                    </Muted>
                  )}
                </li>
              ))}
          </ul>
          {after}
        </Strip>
      );
    case "ready":
      return (
        <Strip
          icon="check"
          actions={
            <>
              {canMerge && (
                <Button kind="main" onClick={props.onMerge}>
                  Merge
                </Button>
              )}
              {github}
            </>
          }
        >
          {foundBy(change)}{" "}
          {product.mayDecide
            ? `People get it once you merge it${canMerge ? "" : " on GitHub"}.`
            : `${who} can merge it.`}
          {after}
        </Strip>
      );
    case "merged":
    case "live":
      return (
        <Strip icon="check" actions={whenOver}>
          {isHq ? (
            <HqRelease change={change} />
          ) : standing === "live" ? (
            "It is released."
          ) : (
            "It is merged, and comes with the next release."
          )}
          {left}
        </Strip>
      );
    case "dropped":
      return (
        <Strip icon="minus" actions={whenOver}>
          {note ? `It was dropped. ${sentence(note)}` : "It was dropped."}
          {left}
        </Strip>
      );
  }
}

/** What the checks say of a change that none of them found a problem in. Tests can be run
    again on GitHub, and then it is the same change with some of them still going. */
function foundBy(change: Change) {
  if (passedChecks(change)) return "It passed the checks.";
  if (!change.checks.length) return "Nothing was checked.";
  return change.checks.some(({ state }) => state === "waiting")
    ? "Some checks are still going."
    : "No check found a problem, but not all of them passed.";
}

export function Strip({
  icon,
  actions,
  children,
}: {
  icon: FaIconName;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div
      role="status"
      className="shrink-0 flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 text-sm"
      style={{
        background: "var(--b-white)",
        borderBottom: "1px solid var(--b-line-card)",
      }}
    >
      <FaIcon name={icon} className="w-3.5 h-3.5 shrink-0" />
      <div className="flex-1 min-w-60 break-words">{children}</div>
      <div className="flex flex-wrap items-center gap-2 empty:hidden">
        {actions}
      </div>
    </div>
  );
}
