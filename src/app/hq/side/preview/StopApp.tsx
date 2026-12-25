import { Button } from "@/features/bolster-hq/products/setup/pieces";
import type { Preview } from "./usePreview";

/** Not just "Stop": the agent has a button to stop it too, and that ends something else. */
export function StopApp({ stop }: Pick<Preview, "stop">) {
  return (
    <Button
      icon="stop"
      title="It does not start by itself any more"
      onClick={() => void stop()}
    >
      Stop the app
    </Button>
  );
}
