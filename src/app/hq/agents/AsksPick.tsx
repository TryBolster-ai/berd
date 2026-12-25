import { FaIcon } from "@/features/bolster-hq/components/FaIcon";
import { agentName } from "@/features/bolster-hq/products/code/agents";
import { Muted } from "@/features/bolster-hq/products/parts";
import {
  type PermissionMode,
  permissionModesFor,
} from "@/features/chat/lib/permissionMode";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/shared/ui/dropdown-menu";
import { helpFor, MODES, neverAsks } from "./howItWorks";

/** How much the agent asks. Only what that agent can really do is offered, so for some it
    is a single choice, and the menu then says that they never ask. */
export function AsksPick({
  harness,
  mode,
  onPick,
}: {
  harness: string;
  mode: PermissionMode;
  onPick: (mode: PermissionMode) => void;
}) {
  const never = mode === "auto";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title="How much it asks"
          className="b-btn b-btn-ghost min-w-0"
        >
          <FaIcon
            name={never ? "bolt" : "hand"}
            className="w-3 h-3 shrink-0"
            style={{ color: never ? "var(--b-orange-900)" : undefined }}
          />
          {/* In a narrow header the title of the change needs the room more. */}
          <span className="truncate @max-4xl/work:sr-only">
            {MODES[mode].name}
          </span>
          <FaIcon name="chevronDown" className="w-2.5 h-2.5 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-80">
        <DropdownMenuRadioGroup
          value={mode}
          onValueChange={(value) => onPick(value as PermissionMode)}
        >
          {permissionModesFor(harness).map((id) => (
            <DropdownMenuRadioItem key={id} value={id} className="items-start">
              <span>
                <span className="block text-sm font-medium">
                  {MODES[id].name}
                </span>
                <Muted className="block">{helpFor(harness, id)}</Muted>
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {neverAsks(harness) && (
          <Muted className="block px-2 py-1.5">
            {agentName(harness)} has no way to ask. Pick another agent if you
            want to be asked.
          </Muted>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
