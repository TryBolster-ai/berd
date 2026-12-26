import { LONGEST } from "@hq-shared/products/changes.mjs";
import {
  getTextContent,
  isToolRequest,
  isToolResponse,
  type Message,
} from "@/shared/types/messages";

const PUSH_REFUSAL =
  /^(no\s*[—–-]\s*per the workspace instructions|i can['’]t push\b|i cannot push\b)/i;

function extractSummaryText(message: Message): string {
  // Between its steps it says what it is about to do. The summary comes after them.
  const step = message.content.findLastIndex(
    (part) => isToolRequest(part) || isToolResponse(part),
  );
  const atTheEnd = getTextContent({
    ...message,
    content: message.content.slice(step + 1),
  }).trim();
  return (atTheEnd || getTextContent(message)).trim().slice(0, LONGEST.what);
}

/** The agent ends with what people get from the change, because HQ tells it to. That is a
    good start for the words that go with it, and the person reads and changes them before
    anybody else does. Skips a trailing "I can't push from here" reply if the person asked
    the agent to push afterwards. Empty when it said nothing yet. */
export function lastSummary(messages: Message[]): string {
  const assistantMessages = messages.filter(
    (message) => message.role === "assistant" && getTextContent(message).trim(),
  );
  if (!assistantMessages.length) return "";
  const meaningful = assistantMessages.findLast(
    (m) => !PUSH_REFUSAL.test(extractSummaryText(m)),
  );
  return extractSummaryText(
    meaningful ?? assistantMessages[assistantMessages.length - 1],
  );
}
