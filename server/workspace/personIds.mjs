import { hasFiles } from "../files/ownedBy.mjs";
import { hasConversations } from "./directMessages.mjs";

/**
 * Whether a new person may have this id. What someone wrote and owns is stored under
 * their id and stays when they leave. Whoever got the same id later, by the same first
 * name in their email address or by asking for it, would open a former colleague's
 * messages and private files.
 */
export async function isUnusedPersonId(db, id) {
  // Two ids with this between them are a conversation.
  if (String(id).includes(":")) return false;
  return !(await hasConversations(db, id)) && !(await hasFiles(db, id));
}
