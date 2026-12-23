import { useId, useState } from "react";
import { HqDialog } from "../../components/HqDialog";
import { useLoadModels } from "../../models/ModelPicker";
import type { PickedModel } from "../../models/types";
import { ErrorText } from "../../workflows/fields";
import {
  AgentSelect,
  ROLES,
  useGoneNote,
  useHqModel,
  withModel,
} from "../AgentSelect";
import { Muted, useAction } from "../parts";
import { Choices } from "../setup/pieces";
import type { AgentPicks, AgentRole, Change, Product } from "../types";
import { productApi } from "../useProducts";

interface Start {
  words: string;
  begin: (change: Change) => Promise<unknown>;
  /** Whether it waits while work is paused. Planning never does. */
  waits: boolean;
}
const MAKE_PLAN = { begin: productApi.makePlan, waits: false };
/** The buttons for each place a change can be in. The last one is the main one. */
const STARTS: Partial<Record<Change["status"], Start[]>> = {
  suggested: [{ words: "Make a plan", ...MAKE_PLAN }],
  plan: [
    { words: "Make a new plan", ...MAKE_PLAN },
    { words: "Build it", begin: productApi.buildIt, waits: true },
  ],
  stuck: [{ words: "Go on", begin: productApi.goOn, waits: true }],
};

/** Whether it goes on with the plan it has. Only building and checking are left then. */
const keepsPlan = ({ status, plan }: Change) =>
  status === "stuck" && Boolean(plan);

/** What Deep cannot do any more for a change that has a plan already. */
function noteOnDeep(change: Change, paused: boolean) {
  if (change.status === "plan" && !change.plan?.deep)
    return `One agent wrote the plan there is now. Press Make a new plan to have several look at it${paused ? "" : ", or Build it to keep this one"}.`;
  if (keepsPlan(change))
    return "The plan stays as it is. Deep counts the next time it is built.";
  return null;
}

/** Lets a person choose how one change is made before they press the button that starts
    it: by how many agents, and by which. What they chose is kept with the change, so it
    also holds for later rounds of it. It is saved when they press that button, and stays
    saved when what the button starts is then refused. Closing this saves nothing. */
export function HowDialog({
  change,
  product,
  paused = null,
  onClose,
}: {
  change: Change;
  product: Product;
  /** Why building has to wait now, in words for people. */
  paused?: string | null;
  onClose: () => void;
}) {
  const [deep, setDeep] = useState(change.deep);
  // Only what was picked here. A model that is gone would be refused if it was sent back.
  const [picks, setPicks] = useState<AgentPicks>({});
  const loadError = useLoadModels();
  const { busy, error, run } = useAction();
  const { settings } = product;
  const note = deep ? noteOnDeep(change, paused !== null) : null;

  const start = (begin: Start["begin"]) =>
    run(async () => {
      if (deep !== change.deep || Object.keys(picks).length)
        await productApi.chooseHow(change, { deep, agents: picks });
      await begin(change);
      onClose();
    });
  const starts = STARTS[change.status] ?? [];

  return (
    <HqDialog
      title="Options"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="b-btn b-btn-ghost">
            Cancel
          </button>
          {starts.map(({ words, begin, waits }, i) => (
            <button
              key={words}
              type="button"
              disabled={busy || (waits && paused !== null)}
              onClick={() => void start(begin)}
              className={`b-btn ${i === starts.length - 1 ? "b-btn-bolster" : "b-btn-secondary"}`}
            >
              {words}
            </button>
          ))}
        </>
      }
    >
      <div className="space-y-5">
        <Choices
          label="How much work goes into it"
          choices={[
            {
              id: "usual",
              name: "Normal",
              help: `One agent plans it, one builds it and another checks it. After $${settings.changeLimitUsd} it stops and asks.`,
            },
            {
              id: "deep",
              name: "Deep",
              help: `For a change that is large or could break a lot. Three agents each write a plan and a fourth makes the best one from them. One builds it. Three check it, each for a different kind of mistake, until they find nothing more or have looked four times. It takes longer, and after $${settings.deepLimitUsd} it stops and asks.`,
            },
          ]}
          value={deep ? "deep" : "usual"}
          onChange={(id) => setDeep(id === "deep")}
        />
        {note && <Muted className="block">{note}</Muted>}
        <fieldset className="space-y-3 min-w-0">
          <legend
            className="text-sm font-medium mb-1.5"
            style={{ color: "var(--b-pitch)" }}
          >
            Agents for this change
          </legend>
          {ROLES.filter(({ id }) => !(id === "plan" && keepsPlan(change))).map(
            ({ id, name, forChange = name }) => (
              <Agent
                key={id}
                name={forChange}
                value={(id in picks ? picks[id] : change.agents[id]) ?? null}
                product={product}
                role={id}
                onChange={(picked) =>
                  setPicks((now) => ({ ...now, [id]: picked }))
                }
              />
            ),
          )}
        </fieldset>
        {paused && <Muted className="block">{paused}</Muted>}
        <ErrorText>{error || loadError}</ErrorText>
      </div>
    </HqDialog>
  );
}

function Agent({
  name,
  role,
  value,
  product,
  onChange,
}: {
  name: string;
  role: AgentRole;
  value: PickedModel | null;
  product: Product;
  onChange: (picked: PickedModel | null) => void;
}) {
  const id = useId();
  const hqModel = useHqModel();
  // Without a pick of its own it takes the product's, which may be gone just as well.
  const usual = product.settings.agents[role] ?? null;
  const usualIsGone = useGoneNote(usual) !== null;
  const gone = useGoneNote(value ?? usual);
  const usualModel = usual ? usual.model.name : hqModel;
  return (
    <div className="space-y-1">
      <div className="grid gap-x-3 gap-y-1 items-center sm:grid-cols-[8.5rem_minmax(0,1fr)]">
        <label htmlFor={id} className="text-sm">
          {name}
        </label>
        <AgentSelect
          id={id}
          value={value}
          automaticLabel={withModel(
            "As usual",
            usualIsGone ? null : usualModel,
          )}
          onChange={onChange}
          className="w-full"
        />
      </div>
      {gone && <Muted className="block">{gone}</Muted>}
    </div>
  );
}
