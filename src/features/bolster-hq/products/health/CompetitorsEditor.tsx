import { useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { ErrorText } from "../../workflows/fields";
import { Section, useAction } from "../parts";
import type { CompetitorAnswer, Competitors } from "../types";
import { productApi } from "../useProducts";
import {
  addCompetitor,
  addRow,
  type Draft,
  MOST_COMPETITORS,
  MOST_ROWS,
  NOT_SURE,
  problemWith,
  removeCompetitor,
} from "./competitors";

const ANSWERS: [CompetitorAnswer["answer"], string][] = [
  ["yes", "Yes"],
  ["no", "No"],
  ["coming", "Coming"],
  ["not_sure", "Not sure"],
];
const INPUT = "b-input w-full px-2 py-1.5 text-xs";

/* The whole table as one form, because its rows and companies belong together. Nothing
   changes for others until it is saved, and the next look by the product manager starts
   from what was saved here. */
export function CompetitorsEditor({
  productId,
  competitors,
  onClose,
}: {
  productId: string;
  competitors: Competitors;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => {
    const { names, rows } = competitors;
    return rows.length ? { names, rows } : addRow({ names, rows });
  });
  // The look this form started from. The server refuses to save over a newer one.
  const [readAt] = useState(competitors.readAt);
  const [name, setName] = useState("");
  const { busy, error, run } = useAction();
  const { names, rows } = draft;
  const problem = problemWith(draft);
  const typed = name.trim();
  const isNew =
    typed &&
    names.length < MOST_COMPETITORS &&
    !names.some((n) => n.toLowerCase() === typed.toLowerCase());

  const setRow = (at: number, patch: Partial<Draft["rows"][number]>) =>
    setDraft({
      names,
      rows: rows.map((row, i) => (i === at ? { ...row, ...patch } : row)),
    });
  const save = () =>
    run(async () => {
      await productApi.saveCompetitors(productId, {
        names,
        readAt,
        rows: rows.map((r) => ({ ...r, name: r.name.trim() })),
      });
      onClose();
    });

  return (
    <Section
      title="Edit the comparison"
      help="Give each competitor's answer the page it was read on. Without one it is Not sure."
    >
      <div className="overflow-x-auto b-scroll">
        <table
          className="w-full table-fixed text-left text-xs"
          style={{ minWidth: 260 + 180 * (names.length + 1) }}
        >
          <thead>
            <tr style={{ color: "var(--b-pitch-600)" }}>
              <th scope="col" className="w-[26%] p-1.5 font-medium">
                What contractors expect
              </th>
              <th scope="col" className="p-1.5 font-medium">
                Bolster
              </th>
              {names.map((n) => (
                <th key={n} scope="col" className="p-1.5 font-medium">
                  <span className="flex items-center gap-1">
                    <span className="break-words min-w-0">{n}</span>
                    <Remove
                      label={`Remove ${n}`}
                      onClick={() => setDraft(removeCompetitor(draft, n))}
                    />
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const about = row.name || `row ${i + 1}`;
              return (
                <tr
                  // biome-ignore lint/suspicious/noArrayIndexKey: a row's name is what is being typed
                  key={i}
                  className="align-top"
                  style={{ borderTop: "1px solid var(--b-line-card)" }}
                >
                  <td className="p-1.5">
                    <span className="flex items-center gap-1">
                      <input
                        value={row.name}
                        onChange={(e) => setRow(i, { name: e.target.value })}
                        aria-label={`Name of row ${i + 1}`}
                        maxLength={120}
                        className={INPUT}
                      />
                      <Remove
                        label={`Remove ${about}`}
                        onClick={() =>
                          setDraft({
                            names,
                            rows: rows.filter((_, at) => at !== i),
                          })
                        }
                      />
                    </span>
                  </td>
                  <td className="p-1.5">
                    <AnswerFields
                      about={`Bolster, ${about}`}
                      value={row.ours}
                      onChange={(ours) => setRow(i, { ours })}
                    />
                  </td>
                  {names.map((n) => (
                    <td key={n} className="p-1.5">
                      <AnswerFields
                        about={`${n}, ${about}`}
                        value={row.theirs[n] ?? NOT_SURE}
                        onChange={(answer) =>
                          setRow(i, { theirs: { ...row.theirs, [n]: answer } })
                        }
                      />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!isNew) return;
          setDraft(addCompetitor(draft, typed));
          setName("");
        }}
      >
        <button
          type="button"
          disabled={rows.length >= MOST_ROWS}
          onClick={() => setDraft(addRow(draft))}
          className="b-btn b-btn-secondary"
        >
          <FaIcon name="plus" className="w-3.5 h-3.5" />
          Add a row
        </button>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Name of a competitor"
          placeholder="Name of a competitor"
          maxLength={60}
          className="b-input px-2 py-1.5 text-xs w-44"
        />
        <button
          type="submit"
          disabled={!isNew}
          className="b-btn b-btn-secondary"
        >
          <FaIcon name="plus" className="w-3.5 h-3.5" />
          Add a competitor
        </button>
      </form>
      <ErrorText>{error || problem}</ErrorText>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy || Boolean(problem)}
          onClick={save}
          className="b-btn b-btn-bolster"
        >
          Save
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onClose}
          className="b-btn b-btn-ghost"
        >
          Cancel
        </button>
      </div>
    </Section>
  );
}

function AnswerFields({
  about,
  value,
  onChange,
}: {
  about: string;
  value: CompetitorAnswer;
  onChange: (value: CompetitorAnswer) => void;
}) {
  return (
    <div className="space-y-1">
      <select
        value={value.answer}
        onChange={(e) =>
          onChange({
            ...value,
            answer: e.target.value as CompetitorAnswer["answer"],
            // The note explained the answer that was there before.
            note: "",
          })
        }
        aria-label={`Answer: ${about}`}
        className={INPUT}
      >
        {ANSWERS.map(([id, label]) => (
          <option key={id} value={id}>
            {label}
          </option>
        ))}
      </select>
      <input
        type="url"
        value={value.url}
        onChange={(e) => onChange({ ...value, url: e.target.value })}
        aria-label={`Link: ${about}`}
        placeholder="Link to the page"
        className={INPUT}
      />
    </div>
  );
}

const Remove = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    title={label}
    className="p-1.5 rounded-(--b-radius-control) b-hover-btn shrink-0"
    style={{ color: "var(--b-pitch-600)" }}
  >
    <FaIcon name="x" className="w-3 h-3" />
  </button>
);
