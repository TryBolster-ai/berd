/** The chat beside a file, under /api/v1/files/:id/agent. Null for other paths. */
export async function handleAgentRoute({
  method,
  userId,
  id,
  sub,
  action,
  readBody,
  chats,
}) {
  switch (`${method} ${sub ? "/:message" : ""}${action ? `/${action}` : ""}`) {
    case "GET ":
      return chats.read(userId, id);
    case "POST ":
      return chats.ask(userId, id, await readBody());
    case "DELETE ":
      return chats.clear(userId, id);
    // "stop" can be no message, whose ids begin with "msg-".
    case "POST /:message":
      return sub === "stop" ? chats.stop(userId, id) : null;
    case "POST /:message/undo":
      return chats.undo(userId, id, sub);
    case "POST /:message/done":
      return chats.carriedOut(userId, id, sub, await readBody());
    default:
      return null;
  }
}
