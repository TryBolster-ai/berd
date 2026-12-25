import { LONGEST } from "@hq-shared/products/changes.mjs";
import {
  getTextContent,
  isToolRequest,
  isToolResponse,
  type Message,
} from "@/shared/types/messages";

/** The agent ends with what people get from the change, because HQ tells it to. That is a
    good start for the words that go with it, and the person reads and changes them before
    anybody else does. Empty when it said nothing yet. */
export function lastSummary(messages: Message[]): string {
  const last = messages.findLast(
    (message) => message.role === "assistant" && getTextContent(message).trim(),
  );
  if (!last) return "";
  // Between its steps it says what it is about to do. The summary comes after them.
  const step = last.content.findLastIndex(
    (part) => isToolRequest(part) || isToolResponse(part),
  );
  const atTheEnd = getTextContent({
    ...last,
    content: last.content.slice(step + 1),
  }).trim();
  return (atTheEnd || getTextContent(last)).trim().slice(0, LONGEST.what);
}
