import { FaIcon } from "../../../components/FaIcon";
import type { HqFile } from "../../types";
import { DropMenu } from "../../ui/Menu";
import {
  type Column,
  type Filter,
  isGroup,
  MAX_DEPTH,
  type Rule,
  RULES,
  type World,
} from "../model";
import { Choice } from "../ui/Choice";
import { TYPES } from "../ui/icons";
import { RuleValue } from "./RuleValue";
import {
  askedNow,
  asksOther,
  changePart,
  emptyFilter,
  needsValue,
  newRule,
  ruleName,
  valueWords,
} from "./rules";

interface Props {
  databaseId: string;
  columns: Column[];
  world: World<HqFile>;
}

/** All rules of a filter, with groups in them that ask for any or all of theirs. */
export function FilterEditor({
  filter,
  onChange,
  ...props
}: Props & {
  filter: Filter | null;
  onChange: (filter: Filter | null) => void;
}) {
  const now = filter ?? emptyFilter();
  return (
    <div className="w-[34rem] max-w-[calc(100vw-24px)] p-2">
      <Group
        {...props}
        group={now}
        depth={1}
        onChange={(id, change) => onChange(changePart(now, id, change))}
      />
      {filter && (
        <button
          type="button"
          className="b-db-line mt-1"
          onClick={() => onChange(null)}
        >
          <FaIcon name="trash" className="h-3.5 w-3.5" />
          Clear the filter
        </button>
      )}
    </div>
  );
}

type Change = (
  id: string,
  change: (part: Rule | Filter) => Rule | Filter | null,
) => void;

function Group({
  group,
  depth,
  onChange,
  ...props
}: Props & { group: Filter; depth: number; onChange: Change }) {
  const { columns, world, databaseId } = props;
  const add = (part: Rule | Filter) =>
    onChange(group.id, (g) => (isGroup(g) ? { ...g, of: [...g.of, part] } : g));
  const rule = (column = columns[0]) =>
    newRule(column, world.kindOf(databaseId, column));
  return (
    <div
      className={depth > 1 ? "rounded-(--b-radius-control) p-1.5" : ""}
      style={depth > 1 ? { background: "var(--b-pitch-50)" } : undefined}
    >
      {group.of.map((part, i) => (
        <div key={part.id} className="flex items-start gap-1.5 py-0.5">
          <span className="b-db-quiet w-14 shrink-0 pt-1.5 text-right">
            {i === 0 ? (
              "Where"
            ) : i === 1 ? (
              <button
                type="button"
                className="b-db-and"
                title="Rows have to fit all, or any one"
                onClick={() =>
                  onChange(group.id, (g) =>
                    isGroup(g) ? { ...g, all: !g.all } : g,
                  )
                }
              >
                {group.all ? "and" : "or"}
              </button>
            ) : group.all ? (
              "and"
            ) : (
              "or"
            )}
          </span>
          <div className="min-w-0 flex-1">
            {isGroup(part) ? (
              <Group
                {...props}
                group={part}
                depth={depth + 1}
                onChange={onChange}
              />
            ) : (
              <RuleLine
                {...props}
                rule={part}
                onChange={(next) => onChange(part.id, () => next)}
              />
            )}
          </div>
          <button
            type="button"
            className="b-tool"
            aria-label="Take this out"
            onClick={() => onChange(part.id, () => null)}
          >
            <FaIcon name="x" className="h-3 w-3" />
          </button>
        </div>
      ))}
      <DropMenu
        align="start"
        entries={[
          { label: "Rule", icon: "filter", onSelect: () => add(rule()) },
          ...(depth < MAX_DEPTH
            ? [
                {
                  label: "Group of rules",
                  icon: "layers" as const,
                  onSelect: () =>
                    add({ ...emptyFilter(), all: !group.all, of: [rule()] }),
                },
              ]
            : []),
        ]}
      >
        <button type="button" className="b-db-line">
          <FaIcon name="plus" className="h-3.5 w-3.5" />
          Add
        </button>
      </DropMenu>
    </div>
  );
}

/** One rule: which column, what is asked, and what it is compared with. */
export function RuleLine({
  databaseId,
  columns,
  world,
  rule: made,
  isNew,
  onChange,
}: Props & {
  rule: Rule;
  isNew?: boolean;
  onChange: (rule: Rule) => void;
}) {
  const column = columns.find((c) => c.id === made.column);
  if (!column) return null;
  const kind = world.kindOf(databaseId, column);
  const rule = askedNow(made, kind);
  return (
    <div className="b-db-rule">
      <Choice
        label="Column"
        items={columns.map((c) => ({
          id: c.id,
          name: c.name,
          icon: TYPES[c.type].icon,
        }))}
        value={column.id}
        onChange={(id) => {
          const next = columns.find((c) => c.id === id);
          if (next && id !== column.id)
            onChange({
              ...newRule(next, world.kindOf(databaseId, next)),
              id: rule.id,
            });
        }}
      />
      <Choice
        label="Has to"
        items={RULES[kind].map((id) => ({ id, name: ruleName(id) }))}
        value={rule.is}
        onChange={(is) => onChange(asksOther(rule, kind, is))}
      />
      {needsValue(rule.is) && (
        <RuleValue
          // Another question starts with an empty field.
          key={`${column.id}:${kind}:${rule.is === "within"}`}
          rule={rule}
          column={column}
          kind={kind}
          startOpen={isNew}
          words={valueWords(rule, column, world)}
          onChange={(value) => onChange({ ...rule, value })}
        />
      )}
    </div>
  );
}
