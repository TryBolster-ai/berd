import type { ReactNode } from "react";
import { Button } from "@/features/bolster-hq/products/setup/pieces";
import { useInPanel } from "./inPanel";
import { putInMessage } from "./toMessage";

/** Puts words into the message box. The person says what should be done and sends it. It is
    missing while nobody can write there, such as after the change was merged. */
export function GiveToAgent({
  text,
  kind = "second",
  children = "Give it to the agent",
}: {
  text: string;
  kind?: "main" | "second";
  children?: ReactNode;
}) {
  const { changeId, takesWords } = useInPanel();
  if (!takesWords) return null;
  return (
    <Button
      kind={kind}
      icon="message"
      onClick={() => putInMessage(changeId, { text })}
    >
      {children}
    </Button>
  );
}
