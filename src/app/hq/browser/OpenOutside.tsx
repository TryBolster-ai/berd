import { openExternalUrl } from "@/features/bolster-hq/platform/bridge";
import { Button } from "@/features/bolster-hq/products/setup/pieces";

export const OPEN_OUTSIDE = "Open in my browser";

/** The way out of the panel, to where the person has their own sign-ins and downloads. */
export function OpenOutside({ address }: { address: string }) {
  return (
    <Button icon="external" onClick={() => void openExternalUrl(address)}>
      {OPEN_OUTSIDE}
    </Button>
  );
}
