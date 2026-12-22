/**
 * Everything a mod may use, in one place. The manifest check, the writer's
 * instructions and the publish screen all read it, so an agent is never told
 * about a spot or a call that does not exist. The app implements the same names
 * in src/features/bolster-hq/mods; a test fails when the two drift apart.
 */
export const ANCHORS = {
  "topbar.actions": "Buttons at the right of the top bar. Props: none.",
  "sidebar.top": "Top of the sidebar, under My day. Props: none.",
  "sidebar.bottom": "Under Direct messages in the sidebar. Props: none.",
  "page.top":
    "A strip above every screen except Settings. Props: view, channelId.",
  "channel.header":
    "Buttons at the right of a channel's header. Props: channelId.",
  "channel.composer": "Just above a channel's message box. Props: channelId.",
};

/** Built-in screens a mod's page may stand in for. Settings never is. */
export const REPLACEABLE_VIEWS = ["canvas", "myday"];

export const READS = {
  me: {
    label: "who you are",
    returns: "{ id, name, role }",
  },
  people: {
    label: "the people in the workspace",
    returns: "[{ id, name, handle, role, online, activity }]",
  },
  agents: {
    label: "agents",
    returns: "[{ id, name, handle, status, task }]",
  },
  channels: {
    label: "channels",
    returns: "[{ id, name, desc, unread }]",
  },
  messages: {
    label: "channel messages",
    query: "{ channelId }",
    returns:
      "the last 200, oldest first: [{ id, author, isAgent, time, text, replyCount }]",
  },
  tasks: {
    label: "tasks",
    returns:
      "[{ id, title, status: todo|in_progress|review|done, assigneeId, due, channelId }]",
  },
  files: {
    label: "files",
    returns: "[{ path, title, summary, updated }]",
  },
  lists: {
    label: "lists",
    returns:
      "[{ id, name, channelId, fields: [{ key, label, type, options }] }]",
  },
  items: {
    label: "list items",
    query: "{ listId }",
    returns: "[{ id, values: { fieldKey: text }, createdAt }]",
  },
  workflows: {
    label: "workflows",
    returns: "[{ id, name, channelId, enabled, isForm }]",
  },
  where: {
    label: "the screen you are on",
    returns: "{ view, channelId }",
  },
};

export const ACTIONS = {
  sendMessage: {
    label: "send messages as you",
    args: "{ channelId, text }",
  },
  addTask: {
    label: "add tasks",
    args: "{ title, channelId?, assigneeId?, due?: Today|Tomorrow|This week }",
  },
  toggleTask: { label: "complete and reopen tasks", args: "{ taskId }" },
  saveItem: {
    label: "add and change list items",
    args: "{ listId, itemId?, values }",
  },
  submitForm: {
    label: "submit workflow forms as you",
    args: "{ workflowId, values }",
  },
  open: {
    label: "open screens",
    args: "{ view: canvas|myday } or { channelId } or { filePath } or { page: one of this mod's page ids }",
  },
};

export const PERMISSIONS = Object.fromEntries([
  ...Object.entries(READS).map(([k, v]) => [`read:${k}`, `See ${v.label}`]),
  ...Object.entries(ACTIONS).map(([k, v]) => [
    `do:${k}`,
    v.label.charAt(0).toUpperCase() + v.label.slice(1),
  ]),
  ["storage", "Remember things for everyone who uses it"],
]);

export const ICONS = [
  "arrowDown",
  "arrowLeft",
  "arrowUp",
  "bolt",
  "brain",
  "check",
  "checkSquare",
  "chevronDown",
  "clock",
  "code",
  "database",
  "globe",
  "grid",
  "hash",
  "layers",
  "link",
  "lock",
  "plus",
  "refresh",
  "search",
  "sliders",
  "sparkles",
  "trash",
  "user",
  "x",
];
