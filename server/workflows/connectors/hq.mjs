import crypto from "node:crypto";
import { WorkflowError } from "../errors.mjs";

const time = () =>
  new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

const CHANNEL = {
  key: "channelId",
  label: "Channel",
  type: "channel",
  required: true,
};
const LIST = { key: "listId", label: "List", type: "list", required: true };

/**
 * Bolster HQ itself: the forms, lists, messages and agents every workflow can use
 * without a connection.
 *
 * Every action runs as the workflow's owner and is refused where they have no
 * access, so a workflow can never reach a private channel its owner cannot.
 */
export function createHqConnector({ db, lists, access, askAgent, broadcast }) {
  const announce = (event, data, channelId) =>
    broadcast(event, data, (userId) => access.sees(userId, channelId));

  return {
    id: "hq",
    name: "Bolster HQ",
    description: "Forms, lists, messages, tasks and agents in this workspace.",
    connection: null,
    triggers: [
      {
        id: "form.submitted",
        name: "Form submitted",
        config: [
          { key: "button", label: "Button text", type: "text", required: true },
          { key: "fields", label: "Questions", type: "form", required: true },
        ],
        outputs: ["submittedBy", "date", "each question"],
      },
      {
        id: "item.created",
        name: "List item added",
        config: [LIST],
        outputs: ["itemId", "each field"],
        matches: (config, data) => config.listId === data.listId,
      },
      {
        id: "item.changed",
        name: "List item changed",
        config: [
          LIST,
          { key: "field", label: "Only when this field changes", type: "text" },
        ],
        outputs: ["itemId", "changed", "each field"],
        matches: (config, data) =>
          config.listId === data.listId &&
          (!config.field || data.changed.includes(config.field)),
      },
      {
        id: "message.posted",
        name: "Message posted",
        config: [
          CHANNEL,
          { key: "contains", label: "Only when it contains", type: "text" },
        ],
        outputs: ["messageId", "text", "author"],
        matches: (config, data) =>
          config.channelId === data.channelId &&
          (!config.contains ||
            data.text.toLowerCase().includes(config.contains.toLowerCase())),
      },
      {
        id: "schedule",
        name: "On a schedule",
        config: [
          {
            key: "cron",
            label: "Schedule (cron, UTC)",
            type: "text",
            required: true,
            placeholder: "0 14 * * 1-5",
          },
        ],
        outputs: ["date"],
      },
    ],
    actions: [
      {
        id: "post_message",
        name: "Post a message",
        input: [
          CHANNEL,
          { key: "text", label: "Message", type: "textarea", required: true },
          { key: "cardTitle", label: "Card title", type: "text" },
          { key: "cardText", label: "Card text", type: "text" },
        ],
        outputs: ["messageId"],
        async run({ input, workflow }) {
          await access.requireChannel(workflow.ownerId, input.channelId);
          const message = {
            id: `m-wf-${crypto.randomUUID()}`,
            author: workflow.name,
            badge: "Workflow",
            isAgent: true,
            time: time(),
            text: String(input.text),
            ...(input.cardTitle
              ? {
                  card: {
                    title: String(input.cardTitle),
                    sub: String(input.cardText ?? ""),
                  },
                }
              : {}),
            reactions: [],
            replies: [],
          };
          await db.insertMessage(input.channelId, message);
          announce(
            "message_created",
            { threadKey: input.channelId, message },
            input.channelId,
          );
          return { messageId: message.id };
        },
      },
      {
        id: "reply",
        name: "Reply in a thread",
        input: [
          { key: "messageId", label: "Message", type: "text", required: true },
          { key: "text", label: "Reply", type: "textarea", required: true },
        ],
        outputs: [],
        async run({ input, workflow }) {
          const row = await db.getMessage(String(input.messageId));
          if (!row) throw new WorkflowError("That message no longer exists");
          await access.requireChannel(workflow.ownerId, row.thread_key);
          const replies = [
            ...JSON.parse(row.replies_json || "[]"),
            {
              id: `r-wf-${crypto.randomUUID()}`,
              author: workflow.name,
              isAgent: true,
              time: time(),
              text: String(input.text),
            },
          ];
          await db.updateMessage(row.id, { replies });
          announce(
            "message_updated",
            { threadKey: row.thread_key, msgId: row.id, patch: { replies } },
            row.thread_key,
          );
          return {};
        },
      },
      {
        id: "create_item",
        name: "Add a list item",
        input: [
          LIST,
          { key: "values", label: "Fields", type: "values", required: true },
        ],
        outputs: ["itemId", "each field"],
        async run({ input, workflow, depth }) {
          const item = await lists.createItem(
            workflow.ownerId,
            input.listId,
            input.values,
            { depth },
          );
          return { ...item.values, itemId: item.id };
        },
      },
      {
        id: "update_item",
        name: "Update a list item",
        input: [
          LIST,
          {
            key: "matchField",
            label: "Find by field",
            type: "text",
            required: true,
            placeholder: "id",
          },
          {
            key: "matchValue",
            label: "Equal to",
            type: "text",
            required: true,
          },
          {
            key: "values",
            label: "Fields to change",
            type: "values",
            required: true,
          },
        ],
        outputs: ["itemId", "found", "each field"],
        /**
         * Finding nothing is not a failure: webhooks also report issues that
         * never came from this list. Later steps can check `found`.
         */
        async run({ input, workflow, depth }) {
          const item = await lists.findItem(
            workflow.ownerId,
            input.listId,
            input.matchField,
            input.matchValue,
          );
          if (!item) return { itemId: "", found: "no" };
          const next = await lists.updateItem(
            workflow.ownerId,
            item.id,
            input.values,
            { depth },
          );
          return { ...next.values, itemId: next.id, found: "yes" };
        },
      },
      {
        id: "create_task",
        name: "Create a task",
        input: [
          { key: "title", label: "Task", type: "text", required: true },
          { ...CHANNEL },
          {
            key: "assigneeId",
            label: "Assignee",
            type: "person",
            required: true,
          },
          { key: "due", label: "Due", type: "text", placeholder: "Today" },
        ],
        outputs: ["taskId"],
        async run({ input, workflow }) {
          await access.requireChannel(workflow.ownerId, input.channelId);
          const task = {
            id: `TSK-${crypto.randomUUID().slice(0, 8)}`,
            title: String(input.title),
            channelId: input.channelId,
            assigneeId: String(input.assigneeId),
            due: String(input.due || "Today"),
            status: "todo",
            source: "channel",
          };
          await db.upsertTask(task);
          announce("task_upserted", { task }, input.channelId);
          return { taskId: task.id };
        },
      },
      {
        id: "ask_agent",
        name: "Ask an agent",
        slow: true,
        input: [
          { key: "agentId", label: "Agent", type: "agent", required: true },
          { key: "prompt", label: "Request", type: "textarea", required: true },
        ],
        outputs: ["text"],
        async run({ input, workflow }) {
          const reply = await askAgent({
            agentId: input.agentId,
            prompt: String(input.prompt),
            userId: workflow.ownerId,
          });
          if (!reply.live || !reply.text)
            throw new WorkflowError(
              reply.reason || "The agent did not give an answer",
            );
          return { text: reply.text };
        },
      },
    ],
  };
}
