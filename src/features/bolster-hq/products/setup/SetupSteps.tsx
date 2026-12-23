import { type ReactNode, useState } from "react";
import { FaIcon, type FaIconName } from "../../components/FaIcon";
import { ErrorText } from "../../workflows/fields";
import {
  ChangeStatusPill,
  day,
  Muted,
  Pill,
  useAction,
  usePersonName,
} from "../parts";
import type { Change, ChangeStep, NorthStar, ProductDetail } from "../types";
import { useBackFromGitHub } from "../useBackFromGitHub";
import { openProduct, productApi } from "../useProducts";
import { NorthStarDialog, useCanRead } from "./NorthStarDialog";
import { BusyLine, Button, sentence, useWhoDecides } from "./pieces";
import { AddRepo, RepoList } from "./Repos";

export interface StepProps {
  detail: ProductDetail;
  done: boolean;
  /** The step that has to be done before this one. */
  waitsFor?: number;
  /** Whether this is the step to do now, which has the one main button. */
  main: boolean;
}

/** One step of the setup. While it waits for another it says for which, and shows
    nothing that could be pressed too early. */
export function Step({
  number,
  title,
  help,
  pill,
  done,
  waitsFor,
  children,
}: {
  number: number;
  title: string;
  help: string;
  pill?: ReactNode;
  done: boolean;
  waitsFor?: number;
  children: ReactNode;
}) {
  const waits = waitsFor !== undefined;
  return (
    <section
      aria-label={title}
      className="b-card p-5 flex flex-wrap sm:flex-nowrap gap-x-3.5 gap-y-3"
    >
      <span
        className="w-6 h-6 rounded-full shrink-0 flex items-center justify-center text-xs font-medium"
        style={
          done
            ? { background: "var(--b-pitch)", color: "var(--b-white)" }
            : {
                border: "1px solid var(--b-line-input)",
                color: waits ? "var(--b-pitch-500)" : "var(--b-pitch)",
              }
        }
      >
        {done ? (
          <FaIcon name="check" className="w-3 h-3" />
        ) : (
          <span aria-hidden>{number}</span>
        )}
      </span>
      <div className="flex-1 min-w-0 space-y-3">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h2
              className="b-h text-base"
              style={waits ? { color: "var(--b-pitch-500)" } : undefined}
            >
              {title}
              {done && <span className="sr-only"> (done)</span>}
            </h2>
            {waits ? <Pill>After step {waitsFor}</Pill> : pill}
          </div>
          <Muted className="block">{help}</Muted>
        </div>
        {!waits && children}
      </div>
    </section>
  );
}

/** Said instead of the buttons to people who may not press them. */
export function WaitsForDecider({ detail }: { detail: ProductDetail }) {
  const who = useWhoDecides(detail.product);
  return <Muted className="block">This waits for {who}.</Muted>;
}

export function ReposStep({ detail, done, main }: StepProps) {
  const { product } = detail;
  return (
    <Step
      number={1}
      title="Pick its GitHub repos"
      help="One or more. It reads only these, and opens pull requests nowhere else."
      done={done}
    >
      <RepoList product={product} wide />
      <AddRepo product={product} main={main} />
    </Step>
  );
}

export function NorthStarStep({ detail, done, waitsFor, main }: StepProps) {
  const { product } = detail;
  const star = product.spec.northStar;
  const { busy, error, run } = useAction();
  const canRead = useCanRead(detail);
  const [typing, setTyping] = useState(false);
  return (
    <Step
      number={2}
      title="Pick its north star"
      help="The one number that says customers get value from it."
      done={done}
      waitsFor={waitsFor}
    >
      {star ? (
        <Star
          star={star}
          handle={product.handle}
          end={
            product.mayDecide && (
              <Button onClick={() => setTyping(true)}>Change</Button>
            )
          }
        />
      ) : product.mayDecide ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button
              kind={main ? "main" : "second"}
              disabled={busy || !canRead}
              onClick={() => run(() => productApi.setNorthStar(product.id))}
            >
              Let it pick
            </Button>
            <Button onClick={() => setTyping(true)}>Type one</Button>
          </div>
          <Muted className="block">
            It reads the code, picks one and says why. You can change it.
          </Muted>
          <ErrorText>{error}</ErrorText>
        </div>
      ) : (
        <WaitsForDecider detail={detail} />
      )}
      {typing && (
        <NorthStarDialog detail={detail} onClose={() => setTyping(false)} />
      )}
    </Step>
  );
}

function Star({
  star,
  handle,
  end,
}: {
  star: NorthStar;
  handle: string;
  end: ReactNode;
}) {
  const nameOf = usePersonName();
  return (
    <>
      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 rounded-(--b-radius)"
        style={{
          background: "var(--b-page)",
          border: "1px solid var(--b-line-card)",
        }}
      >
        <div className="flex-1 min-w-48 break-words">
          <h3 className="b-h text-base first-letter:uppercase">{star.name}</h3>
          <Muted className="block mt-0.5">
            {star.why && `${sentence(star.why)} `}Picked by{" "}
            {star.pickedBy ? nameOf(star.pickedBy) : `@${handle}`}.
          </Muted>
        </div>
        {end}
      </div>
      {star.turnedDown.length > 0 && (
        <ul className="space-y-1">
          {star.turnedDown.map((other) => (
            <Line key={other.name} icon="x">
              Not {inside(other.name)}: {inside(other.why)}
            </Line>
          ))}
        </ul>
      )}
    </>
  );
}

/** For words that end up in the middle of a sentence. Leaves "PDF" and "HQ" alone. */
const inside = (text: string) =>
  /^\p{Lu}(?!\p{Lu})/u.test(text)
    ? text.charAt(0).toLowerCase() + text.slice(1)
    : text;

function Line({
  icon,
  spin,
  color = "var(--b-pitch)",
  children,
}: {
  icon: FaIconName;
  spin?: boolean;
  color?: string;
  children: ReactNode;
}) {
  return (
    <li
      className="flex items-start gap-2.5 text-xs leading-5"
      style={{ color: "var(--b-pitch)" }}
    >
      <FaIcon
        name={icon}
        spin={spin}
        className="w-3 h-3 mt-1 shrink-0"
        style={{ color }}
      />
      <span className="min-w-0 break-words">{children}</span>
    </li>
  );
}

const STEP_ICONS: Record<
  ChangeStep["state"],
  { icon: FaIconName; spin?: boolean; color?: string }
> = {
  done: { icon: "check" },
  now: { icon: "refresh", spin: true },
  problem: { icon: "warning", color: "var(--b-danger-ink)" },
};

export function CountStep({ detail, done, waitsFor, main }: StepProps) {
  const { changes, setup } = detail;
  const change = changes.find((c) => c.id === setup.countChangeId);
  return (
    <Step
      number={3}
      title="Start counting"
      help="Its first pull request. It only adds the count, and customers see no change."
      pill={change && <ChangeStatusPill change={change} />}
      done={done}
      waitsFor={waitsFor}
    >
      {change && change.steps.length > 0 && (
        <ul className="space-y-1.5">
          {change.steps.map((step) => (
            <Line key={step.text} {...STEP_ICONS[step.state]}>
              {step.text}
            </Line>
          ))}
        </ul>
      )}
      {setup.count === "todo" ? (
        detail.product.mayDecide ? (
          <StartCount detail={detail} main={main} />
        ) : (
          <WaitsForDecider detail={detail} />
        )
      ) : setup.count === "building" ? (
        <BusyLine>It goes on when you leave this page</BusyLine>
      ) : change ? (
        <CountResult detail={detail} change={change} main={main} />
      ) : (
        <p className="text-sm">It is counted already.</p>
      )}
    </Step>
  );
}

/** Starts the change that counts the north star, in the setup and again whenever another
    star is picked. */
export function StartCount({
  detail,
  main,
}: {
  detail: ProductDetail;
  main: boolean;
}) {
  const { product } = detail;
  const { busy, error, run } = useAction();
  const canRead = useCanRead(detail);
  const mayChange = product.repos.some((r) => r.access === "change");
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button
          kind={main ? "main" : "second"}
          disabled={busy || !canRead || !mayChange}
          onClick={() => run(() => productApi.startCount(product.id))}
        >
          Write the pull request
        </Button>
        <Button
          disabled={busy}
          onClick={() => run(() => productApi.startCount(product.id, true))}
        >
          It is counted already
        </Button>
      </div>
      {!mayChange && (
        <Muted className="block">
          It may only read its repos. Let it change one, or have a person add
          the count.
        </Muted>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

/** What can be done with the change that adds the count: look at it, merge it on GitHub
    or let it try again. HQ never merges it. */
function CountResult({
  detail,
  change,
  main,
}: {
  detail: ProductDetail;
  change: Change;
  main: boolean;
}) {
  const { product, setup } = detail;
  const { busy, error, run } = useAction();
  const canRead = useCanRead(detail);
  const stuck = setup.count === "stuck";
  useBackFromGitHub(change);
  return (
    <div className="space-y-3">
      {stuck && <p className="text-sm">{change.note || "It stopped."}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {stuck && product.mayDecide && (
          <Button
            kind={main ? "main" : "second"}
            disabled={busy || !canRead}
            onClick={() => run(() => productApi.goOn(change))}
          >
            Try again
          </Button>
        )}
        {setup.count === "ready" && (
          <Button
            kind={main ? "main" : "second"}
            onClick={() =>
              openProduct(product.id, { tab: "work", changeId: change.id })
            }
          >
            Review
          </Button>
        )}
        {change.prUrl && (
          <a
            href={change.prUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="b-btn b-btn-secondary"
          >
            <FaIcon name="external" className="w-3 h-3" />
            Open in GitHub
          </a>
        )}
        {!stuck && (
          <Muted>
            {change.liveAt
              ? `Customers have it since ${day(change.liveAt)}`
              : "Counting starts with the next release"}
          </Muted>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
