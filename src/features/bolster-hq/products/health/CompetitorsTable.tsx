import { webAddress } from "../../apps/webAddress";
import { FaIcon, type FaIconName } from "../../components/FaIcon";
import { openExternalUrl } from "../../platform/bridge";
import { Muted } from "../parts";
import type { CompetitorAnswer, Competitors } from "../types";
import { NOT_SURE } from "./competitors";

const ANSWER: Record<
  CompetitorAnswer["answer"],
  { name: string; icon?: FaIconName; colour: string; ours?: string }
> = {
  yes: { name: "Yes", icon: "check", colour: "var(--b-pitch)" },
  // Red only for us. That a competitor lacks something is no problem of ours.
  no: {
    name: "No",
    icon: "x",
    colour: "var(--b-pitch-600)",
    ours: "var(--b-danger-ink)",
  },
  coming: { name: "Coming", icon: "clock", colour: "var(--b-blueprint-600)" },
  not_sure: { name: "Not sure", colour: "var(--b-pitch-600)" },
};

/** One line for each thing customers expect, our column first. Every answer opens the
    page it was read on, so nobody has to take HQ's word for it. */
export function CompetitorsTable({
  competitors: { names, rows },
  label,
}: {
  competitors: Competitors;
  label: string;
}) {
  const line = "1px solid var(--b-line-card)";
  return (
    <div className="overflow-x-auto b-scroll">
      <table
        aria-label={`${label} compared with competitors`}
        className="w-full table-fixed text-sm"
        style={{ minWidth: 180 + 120 * (names.length + 1) }}
      >
        <thead>
          <tr
            className="text-xs text-left"
            style={{ borderTop: line, color: "var(--b-pitch-600)" }}
          >
            <th
              scope="col"
              className="sticky left-0 z-10 w-[32%] px-4 py-2.5 font-medium"
              style={{ background: "var(--b-white)" }}
            >
              What contractors expect
            </th>
            {["Bolster", ...names].map((name, i) => (
              <th
                key={`${i ? "theirs" : "ours"} ${name}`}
                scope="col"
                className="px-4 py-2.5 font-medium break-words"
              >
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.name} style={{ borderTop: line }}>
              <th
                scope="row"
                // It stays in view while the companies scroll by on a phone.
                className="sticky left-0 z-10 text-left font-medium px-4 py-2.5 break-words"
                style={{
                  background: "var(--b-white)",
                  color: "var(--b-pitch)",
                }}
              >
                {row.name}
              </th>
              <td
                className="px-4 py-2.5 font-medium"
                style={{ background: "var(--b-blueprint-50)" }}
              >
                <Answer answer={row.ours} ours />
              </td>
              {names.map((name) => (
                <td key={name} className="px-4 py-2.5">
                  <Answer answer={row.theirs[name] ?? NOT_SURE} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Answer({
  answer: { answer, url, note },
  ours = false,
}: {
  answer: CompetitorAnswer;
  ours?: boolean;
}) {
  const { name, icon, colour, ours: oursColour } = ANSWER[answer];
  const page = webAddress(url);
  const words = (
    <span
      className="inline-flex items-center gap-1.5"
      style={{ color: (ours && oursColour) || colour }}
    >
      {icon && <FaIcon name={icon} className="w-3.5 h-3.5" />}
      {name}
    </span>
  );
  return (
    <>
      {page ? (
        <button
          type="button"
          onClick={() => void openExternalUrl(page)}
          title={page}
          aria-label={`${name}, open the page it was read on`}
          className="hover:underline"
        >
          {words}
        </button>
      ) : (
        words
      )}
      {/* Two lines of it, so that one long reason does not stretch the table. */}
      {note && (
        <span title={note}>
          <Muted className="line-clamp-2 font-normal">{note}</Muted>
        </span>
      )}
    </>
  );
}
