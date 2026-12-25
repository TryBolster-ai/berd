import { DropdownMenuCheckboxItem } from "@/shared/ui/dropdown-menu";
import { openLinksHere, useSideChoices } from "./sideChoices";

/** For the ⋯ of a page. Off, everything opens where it did before there was a panel. */
export function OpenLinksHere() {
  return (
    <DropdownMenuCheckboxItem
      checked={useSideChoices((s) => s.linksHere)}
      onCheckedChange={openLinksHere}
    >
      Open links here
    </DropdownMenuCheckboxItem>
  );
}
