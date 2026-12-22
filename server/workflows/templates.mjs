import { WorkflowError } from "./errors.mjs";

const t = (key, label, extra = {}) => ({ key, label, type: "text", ...extra });
const hq = (id, action, input, extra = {}) => ({
  id,
  connectorId: "hq",
  action,
  input,
  ...extra,
});

const PLATFORM = {
  key: "platform",
  label: "Platform",
  type: "select",
  options: ["Desktop app", "Mobile app", "Other"],
  required: true,
};
const SOURCE = {
  key: "source",
  label: "Source",
  type: "select",
  options: ["Internal", "Customer request"],
  required: true,
};
const PRIORITY = {
  key: "priority",
  label: "Priority",
  type: "select",
  options: ["Low", "Medium", "High", "Urgent"],
  required: true,
};
const COMPANY = t("company", "Company name");
const EMAIL = t("customerEmail", "Customer email", { type: "email" });
const DETAILS = t("details", "Details", { type: "textarea", required: true });

const ISSUE_BODY = `**Company:** {{trigger.company}}
**Submitted by:** {{trigger.submittedBy}}
**Source:** {{trigger.source}}
**Platform:** {{trigger.platform}}
**Priority:** {{trigger.priority}}
**Date submitted:** {{trigger.date}}

**Details**
{{trigger.details}}

{{steps.summary.text}}

_Filed from the bug request form in Bolster HQ._`;

/**
 * The team's Slack bug tracker, rebuilt as ordinary workflows: a form files the
 * bug, adds it to the list, opens a GitHub issue and replies with its link; then
 * assigning or closing the issue updates the list, and finishing it in the list
 * closes the issue.
 *
 * Nothing here is special to the engine. Once added, the list and each workflow
 * can be edited or deleted like any other. The customer's email stays in HQ and
 * is not copied to the issue.
 */
async function bugTracker(userId, { channelId, connectionId, repo }, services) {
  const { lists, engine, connections } = services;
  if (!/^[\w.-]+\/[\w.-]+$/.test(String(repo ?? "")))
    throw new WorkflowError("Give the GitHub repository as owner/name");
  if ((await connections.get(connectionId)).connectorId !== "github")
    throw new WorkflowError("Choose a GitHub connection");

  const list = await lists.createList(userId, {
    name: "Bug tracker",
    channelId,
    fields: [
      t("request", "Name"),
      SOURCE,
      {
        key: "status",
        label: "Status",
        type: "select",
        options: ["New", "Ticket created", "In progress", "Done"],
      },
      t("assignee", "Assignee"),
      t("submittedBy", "Submitted by"),
      PLATFORM,
      PRIORITY,
      COMPANY,
      EMAIL,
      t("date", "Date submitted"),
      { key: "issueUrl", label: "GitHub issue", type: "url" },
      t("issueNumber", "Issue number", { hidden: true }),
      t("details", "Details", { type: "textarea" }),
      t("messageId", "Message", { hidden: true }),
    ],
  });
  const github = { connectorId: "github", connectionId };
  const onIssue = (type) => ({ ...github, type, config: { repo } });
  const byIssue = (values) => ({
    listId: list.id,
    matchField: "issueUrl",
    matchValue: "{{trigger.url}}",
    values,
  });
  const found = [
    { left: "{{steps.item.found}}", op: "equals", right: "yes" },
    { left: "{{steps.item.messageId}}", op: "is_not_empty" },
  ];
  const save = (name, trigger, steps) =>
    engine.save(userId, { name, channelId, definition: { trigger, steps } });

  const workflows = [
    await save(
      "Bug request form",
      {
        connectorId: "hq",
        type: "form.submitted",
        config: {
          button: "Bug request form",
          fields: [
            t("request", "Request", { required: true }),
            PLATFORM,
            COMPANY,
            EMAIL,
            SOURCE,
            PRIORITY,
            DETAILS,
          ],
        },
      },
      [
        hq("message", "post_message", {
          channelId,
          text: "{{trigger.submittedBy}} filed a request",
          cardTitle: "{{trigger.request}}",
          cardText:
            "{{trigger.priority}} · {{trigger.platform}} · {{trigger.source}}",
        }),
        hq("item", "create_item", {
          listId: list.id,
          values: {
            request: "{{trigger.request}}",
            source: "{{trigger.source}}",
            status: "New",
            submittedBy: "{{trigger.submittedBy}}",
            platform: "{{trigger.platform}}",
            priority: "{{trigger.priority}}",
            company: "{{trigger.company}}",
            customerEmail: "{{trigger.customerEmail}}",
            date: "{{trigger.date}}",
            details: "{{trigger.details}}",
            messageId: "{{steps.message.messageId}}",
          },
        }),
        // A bug still gets filed when no agent is available to summarise it.
        hq(
          "summary",
          "ask_agent",
          {
            agentId: "coder",
            prompt:
              "Summarise this bug report for a developer in one short paragraph headed '**Bug summary (AI-generated)**'. Use only what it says.\n\n{{trigger.request}}\n\n{{trigger.details}}",
          },
          { onError: "continue" },
        ),
        {
          id: "issue",
          ...github,
          action: "create_issue",
          input: {
            repo,
            title: "[Live Bug] {{trigger.request}}",
            body: ISSUE_BODY,
            labels: "live-bug",
          },
        },
        hq("track", "update_item", {
          listId: list.id,
          matchField: "id",
          matchValue: "{{steps.item.itemId}}",
          values: {
            status: "Ticket created",
            issueUrl: "{{steps.issue.url}}",
            issueNumber: "{{steps.issue.number}}",
          },
        }),
        hq("reply", "reply", {
          messageId: "{{steps.message.messageId}}",
          text: "Ticket created: {{steps.issue.url}}",
        }),
      ],
    ),
    await save("Issue assigned", onIssue("issue.assigned"), [
      hq(
        "item",
        "update_item",
        byIssue({ assignee: "{{trigger.assignee}}", status: "In progress" }),
      ),
    ]),
    await save("Issue closed", onIssue("issue.closed"), [
      hq("item", "update_item", byIssue({ status: "Done" })),
      hq(
        "reply",
        "reply",
        {
          messageId: "{{steps.item.messageId}}",
          text: "{{trigger.actor}} closed the ticket.",
        },
        { when: found },
      ),
    ]),
    await save("Issue reopened", onIssue("issue.reopened"), [
      hq("item", "update_item", byIssue({ status: "In progress" })),
    ]),
    await save(
      "Close issue when done",
      {
        connectorId: "hq",
        type: "item.changed",
        config: { listId: list.id, field: "status" },
        when: [
          { left: "{{trigger.status}}", op: "equals", right: "Done" },
          { left: "{{trigger.issueNumber}}", op: "is_not_empty" },
        ],
      },
      [
        {
          id: "close",
          ...github,
          action: "set_issue_state",
          input: { repo, number: "{{trigger.issueNumber}}", state: "closed" },
        },
      ],
    ),
  ];
  return { list, workflows };
}

export const TEMPLATES = {
  "bug-tracker": {
    name: "Bug tracker with GitHub",
    description:
      "A bug form, a tracker list, and GitHub issues that stay in step with it.",
    apply: bugTracker,
  },
};
