import { type ReactNode, useState } from "react";
import { webAddress } from "../../apps/webAddress";
import { FaIcon } from "../../components/FaIcon";
import { openExternalUrl } from "../../platform/bridge";
import { day, Muted, plural } from "../parts";
import type { Bug, ProductDetail } from "../types";
import { BugActions } from "./BugActions";
import { BugReports } from "./BugReports";
import { BugStatus } from "./BugStatus";
import { type BugStep, fixDay, stepsOf } from "./bugs";

const SOURCE = { github: "GitHub", bolster: "Bolster", hq: "HQ" } as const;

/* Everything about one bug. What people wrote is shown as plain text, letter by letter:
   it comes from outside the company, and a link or a heading in it could pass for HQ's. */
export function BugDetails({
  bug,
  detail,
}: {
  bug: Bug;
  detail: ProductDetail;
}) {
  const { product, changes } = detail;
  const [reports, setReports] = useState(false);
  const change = changes.find((c) => c.id === bug.changeId);
  const link = webAddress(bug.url);
  return (
    <div className="space-y-3 min-w-0">
      <div className="flex items-start gap-2">
        <h2 className="b-h text-base flex-1 min-w-0 break-words">
          {bug.title}
        </h2>
        <BugStatus bug={bug} changes={changes} />
      </div>
      {bug.body ? (
        <p
          className="text-sm whitespace-pre-wrap break-words max-h-72 overflow-y-auto b-scroll"
          style={{ color: "var(--b-pitch)" }}
        >
          {bug.body}
        </p>
      ) : (
        <Muted className="block">
          It came with no more words than its title.
        </Muted>
      )}
      <dl className="space-y-2 text-xs">
        <Fact name="Reported by">
          {bug.reportedBy || "Not known"}
          {bug.reports > 1 &&
            `. ${plural(bug.reports, "report")}, joined into one`}
        </Fact>
        <Fact name={bug.companies.length === 1 ? "Company" : "Companies"}>
          {bug.companies.join(", ") || "Not known"}
        </Fact>
        <Fact name="Where">
          {bug.page || "Not known"}
          {bug.nextOnly && ". Only in the version customers do not have yet"}
        </Fact>
        <Fact name="First seen">{day(bug.reportedAt)}</Fact>
        <Fact name="Fix by">{fixDay(bug, new Date())}</Fact>
      </dl>
      {(link || bug.reports > 1) && (
        <div className="flex flex-wrap gap-2">
          {bug.reports > 1 && (
            <button
              type="button"
              onClick={() => setReports(!reports)}
              aria-expanded={reports}
              className="b-btn b-btn-secondary"
            >
              {reports
                ? "Hide the reports"
                : `See the other ${bug.reports === 2 ? "report" : `${bug.reports - 1} reports`}`}
            </button>
          )}
          {link && (
            <button
              type="button"
              onClick={() => void openExternalUrl(link)}
              className="b-btn b-btn-secondary"
            >
              <FaIcon name="external" className="w-3 h-3" />
              Open in {SOURCE[bug.source]}
            </button>
          )}
        </div>
      )}
      {reports && <BugReports bug={bug} />}
      <Rule />
      <ol className="space-y-3">
        {stepsOf(bug, change, product.name).map((step) => (
          <Step key={step.title} step={step} />
        ))}
      </ol>
      <Rule />
      <BugActions bug={bug} product={product} change={change} />
    </div>
  );
}

const Rule = () => (
  <hr style={{ border: 0, borderTop: "1px solid var(--b-line-card)" }} />
);

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-24 shrink-0" style={{ color: "var(--b-pitch-600)" }}>
        {name}
      </dt>
      <dd
        className="flex-1 min-w-0 break-words"
        style={{ color: "var(--b-pitch)" }}
      >
        {children}
      </dd>
    </div>
  );
}

function Step({ step: { title, detail, done } }: { step: BugStep }) {
  return (
    <li className="flex items-start gap-2.5">
      <span
        className="grid place-items-center w-[18px] h-[18px] rounded-full shrink-0"
        style={
          done
            ? { background: "var(--b-pitch)", color: "var(--b-white)" }
            : { border: "1.5px solid var(--b-line-input)" }
        }
      >
        {done && <FaIcon name="check" className="w-2.5 h-2.5" />}
      </span>
      <div className="min-w-0">
        <p
          className="text-sm leading-[18px] font-medium"
          style={{ color: done ? "var(--b-pitch)" : "var(--b-pitch-600)" }}
        >
          {title}
          <span className="sr-only">{done ? ", done" : ", not yet"}</span>
        </p>
        {detail && <Muted className="block">{detail}</Muted>}
      </div>
    </li>
  );
}
