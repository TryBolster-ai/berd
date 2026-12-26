import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { Muted } from "@/features/bolster-hq/products/parts";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { EFFORTS, type EffortChoice } from "./howItWorks";

const ORDER: Array<EffortChoice | "default"> = [
  "default",
  "low",
  "medium",
  "high",
  "max",
];

/** How much thought the model spends on the first turn and beyond, right beside the model
    picker on the start screen. Models that do not take an effort choice ignore it quietly. */
export function EffortPick({
  effort,
  onPick,
}: {
  effort?: EffortChoice;
  onPick: (effort: EffortChoice | undefined) => void;
}) {
  const current = effort ?? "default";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title="Thinking effort"
          className="b-btn b-btn-ghost min-w-0"
        >
          <FaIcon name="brain" className="w-3 h-3 shrink-0" />
          <span className="truncate @max-4xl/work:sr-only">
            {EFFORTS[current].name}
          </span>
          <FaIcon name="chevronDown" className="w-2.5 h-2.5 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuRadioGroup
          value={current}
          onValueChange={(value) =>
            onPick(value === "default" ? undefined : (value as EffortChoice))
          }
        >
          {ORDER.map((id) => (
            <DropdownMenuRadioItem key={id} value={id} className="items-start">
              <span>
                <span className="block text-sm font-medium">
                  {EFFORTS[id].name}
                </span>
                <Muted className="block">{EFFORTS[id].help}</Muted>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
