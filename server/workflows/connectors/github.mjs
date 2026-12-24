import crypto from "node:crypto";
import { WorkflowError } from "../errors.mjs";

const API = "https://api.github.com";
const REPO = /^[\w.-]+\/[\w.-]+$/;

function repoPath(repo) {
  const clean = String(repo ?? "").trim();
  if (!REPO.test(clean)) {
    throw new WorkflowError(`"${clean}" is not a repository. Use owner/name.`);
  }
  return clean;
}

function issueNumber(value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) {
    throw new WorkflowError("The issue number is missing");
  }
  return number;
}

const names = (value) =>
  (Array.isArray(value) ? value : String(value ?? "").split(","))
    .map((v) => String(v).trim())
    .filter(Boolean);

const call = (request, method, path, body) =>
  request({
    method,
    url: `${API}${path}`,
    headers: {
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "bolster-hq",
    },
    body,
  });

const REPO_FIELD = {
  key: "repo",
  label: "Repository",
  type: "text",
  required: true,
  placeholder: "owner/name",
};
const NUMBER_FIELD = {
  key: "number",
  label: "Issue number",
  type: "text",
  required: true,
};
const ISSUE_OUTPUTS = [
  "repo",
  "number",
  "title",
  "url",
  "state",
  "author",
  "assignee",
  "actor",
];

const issueTrigger = (id, name, extra = []) => ({
  id,
  name,
  config: [{ ...REPO_FIELD, required: false }],
  outputs: [...ISSUE_OUTPUTS, ...extra],
  matches: (config, data) =>
    !config.repo || config.repo.toLowerCase() === data.repo.toLowerCase(),
});

export const github = {
  id: "github",
  name: "GitHub",
  description:
    "Create and update issues, and react to issues and pull requests.",
  connection: {
    fields: [],
    secret: {
      label: "Access token",
      help: "A fine-grained token with read and write access to Issues. For product managers, give it read and write access to Contents and Pull requests, and read access to Actions and Commit statuses, as well.",
      required: true,
    },
    vault: () => ({ allowedDomains: ["api.github.com"], injectMode: "bearer" }),
    webhookHelp:
      "In the repository's webhook settings, choose content type application/json and send Issues, Issue comments and Pull requests.",
  },
  /** Something every token may ask, whatever else it may do. */
  check: (request) => call(request, "GET", "/user"),
  triggers: [
    issueTrigger("issue.opened", "Issue opened"),
    issueTrigger("issue.closed", "Issue closed"),
    issueTrigger("issue.reopened", "Issue reopened"),
    issueTrigger("issue.assigned", "Issue assigned"),
    issueTrigger("issue.commented", "Comment added to an issue", ["comment"]),
    issueTrigger("pull_request.merged", "Pull request merged"),
  ],
  actions: [
    {
      id: "create_issue",
      name: "Create an issue",
      input: [
        REPO_FIELD,
        { key: "title", label: "Title", type: "text", required: true },
        { key: "body", label: "Description", type: "textarea" },
        {
          key: "labels",
          label: "Labels",
          type: "text",
          placeholder: "bug, live",
        },
        { key: "assignees", label: "Assignees", type: "text" },
      ],
      outputs: ["number", "url"],
      async run({ input, request }) {
        const issue = await call(
          request,
          "POST",
          `/repos/${repoPath(input.repo)}/issues`,
          {
            title: String(input.title).slice(0, 250),
            body: String(input.body ?? ""),
            labels: names(input.labels),
            assignees: names(input.assignees),
          },
        );
        return { number: issue.number, url: issue.html_url };
      },
    },
    {
      id: "comment_issue",
      name: "Comment on an issue",
      input: [
        REPO_FIELD,
        NUMBER_FIELD,
        { key: "body", label: "Comment", type: "textarea", required: true },
      ],
      outputs: ["url"],
      async run({ input, request }) {
        const comment = await call(
          request,
          "POST",
          `/repos/${repoPath(input.repo)}/issues/${issueNumber(input.number)}/comments`,
          { body: String(input.body) },
        );
        return { url: comment.html_url };
      },
    },
    {
      id: "set_issue_state",
      name: "Close or reopen an issue",
      input: [
        REPO_FIELD,
        NUMBER_FIELD,
        {
          key: "state",
          label: "State",
          type: "select",
          options: ["closed", "open"],
          required: true,
        },
      ],
      outputs: ["number", "url"],
      async run({ input, request }) {
        const issue = await call(
          request,
          "PATCH",
          `/repos/${repoPath(input.repo)}/issues/${issueNumber(input.number)}`,
          { state: input.state },
        );
        return { number: issue.number, url: issue.html_url };
      },
    },
  ],
  webhook: {
    /** HQ makes the secret, because GitHub lets you choose it. */
    generatesSecret: true,
    /** GitHub signs the exact bytes it sent with the connection's secret. */
    verify({ rawBody, headers, secret }) {
      const expected = Buffer.from(
        `sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`,
      );
      const given = Buffer.from(String(headers["x-hub-signature-256"] ?? ""));
      return (
        given.length === expected.length &&
        crypto.timingSafeEqual(given, expected)
      );
    },
    parse({ headers, body }) {
      const kind = headers["x-github-event"];
      const subject = body.issue ?? body.pull_request;
      if (!subject || !body.repository) return [];
      let type = null;
      if (kind === "issues") type = `issue.${body.action}`;
      if (kind === "issue_comment" && body.action === "created")
        type = "issue.commented";
      if (kind === "pull_request" && body.action === "closed" && subject.merged)
        type = "pull_request.merged";
      if (!type) return [];
      return [
        {
          type,
          deliveryId: headers["x-github-delivery"],
          data: {
            repo: body.repository.full_name,
            number: subject.number,
            title: subject.title,
            url: subject.html_url,
            state: subject.state,
            author: subject.user?.login ?? "",
            assignee: body.assignee?.login ?? subject.assignee?.login ?? "",
            actor: body.sender?.login ?? "",
            comment: body.comment?.body ?? "",
          },
        },
      ];
    },
  },
};
