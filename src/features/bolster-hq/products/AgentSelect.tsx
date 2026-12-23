import { cn } from "@/shared/lib/cn";
import { isGone, ModelSelect } from "../models/ModelPicker";
import type { PickedModel } from "../models/types";
import { useModels } from "../models/useModels";
import type { AgentRole } from "./types";

/** What agents do for a product. Everything that is neither building nor checking counts
    as planning, because it is the same agent that people talk to. `forChange` is what is
    left of it for a single change: who talks in the chat is the product's choice. */
export const ROLES: {
  id: AgentRole;
  name: string;
  forChange?: string;
  help: string;
}[] = [
  {
    id: "plan",
    name: "Talks and plans",
    forChange: "Plans",
    help: "Answers in the chat, writes plans, suggests what to do and draws mock-ups.",
  },
  { id: "build", name: "Builds", help: "Writes the code." },
  {
    id: "check",
    name: "Checks",
    help: "Looks for what a change breaks. A model of another company may see what the one that builds does not.",
  },
];

/** The AI accounts somebody connected in Settings. Load them with `useLoadModels`. */
const useAccounts = () => {
  const providers = useModels((s) => s.providers);
  return providers.filter((p) => p.connected);
};

/** The model that runs when nobody picked. HQ takes the first account there is. null
    while none is known. */
export const useHqModel = () => useAccounts()[0]?.using.name ?? null;

/** What an empty choice is called, with the model behind it once that is known. */
export const withModel = (words: string, model: string | null) =>
  model ? `${words} (${model})` : words;

/** Picks a model of any connected AI account for one role. */
export function AgentSelect({
  id,
  value,
  automaticLabel,
  onChange,
  className,
}: {
  id: string;
  value: PickedModel | null;
  automaticLabel: string;
  onChange: (picked: PickedModel | null) => void;
  className?: string;
}) {
  return (
    <ModelSelect
      id={id}
      value={value}
      automaticLabel={automaticLabel}
      providers={useAccounts()}
      onChange={onChange}
      className={cn("max-w-full px-3 py-2", className)}
    />
  );
}

/** Said under a pick that cannot be used any more. Work goes on without it: with a model
    like it when the account is still connected, and otherwise with the next choice. */
export function useGoneNote(picked: PickedModel | null) {
  const accounts = useAccounts();
  return picked && isGone(accounts, picked)
    ? `${picked.model.name} is no longer available. HQ uses another one until somebody picks again.`
    : null;
}
