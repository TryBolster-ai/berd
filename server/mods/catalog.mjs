/**
 * Everything a mod may use, in one place. The manifest check, the writer's
 * instructions and the publish screen all read it, so an agent is never told
 * about a spot or a call that does not exist. The app implements the same names
 * in src/features/bolster-hq/mods; a test fails when the two drift apart.
 */
export const ANCHORS = {
  "topbar.actions": {
    about:
      "Before the buttons at the right of the top bar. Empty until a mod adds to it.",
  },
  "sidebar.top": {
    about:
      "Under the first items of the sidebar. Empty until a mod adds to it.",
  },
  "sidebar.products": {
    about: "The Products section of the sidebar.",
  },
  "sidebar.channels": {
    about: "The Channels section of the sidebar.",
  },
  "sidebar.files": {
    about: "The Files section of the sidebar.",
  },
  "sidebar.directMessages": {
    about: "The Direct messages section of the sidebar.",
  },
  "sidebar.bottom": {
    about:
      "The end of the sidebar, under Direct messages. Empty until a mod adds to it.",
  },
  "page.top": {
    about:
      "A strip above every screen except Settings. Empty until a mod adds.",
    props: "view, channelId",
  },
  "channel.header": {
    about:
      "Among the buttons at the right of a channel's header. Empty until a mod adds.",
    props: "channelId",
  },
  "channel.messages": {
    about: "The messages of a channel. Not of direct messages.",
    props: "channelId",
  },
  "channel.composer": {
    about: "The message box of a channel, and what sits just above it.",
    props: "channelId",
    position: "before",
  },
  "file.page": {
    about:
      "An open page of the company's files, with its text. Not of other kinds of files, and not of a page that is still empty.",
    props: "filePath",
  },
};

/** Where in an anchor. Every anchor takes all of them. */
export const POSITIONS = ["before", "after", "prepend", "append", "replace"];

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
    returns:
      "the last changed first: [{ path, title, kind: page|database|document|sheet|slides|pdf|image|video|audio|text|other, summary, updated }]. summary is the text of pages in the company brain, and empty for others",
  },
  file: {
    label: "a file's text",
    query: "{ path }",
    returns:
      "{ path, title, kind, text, updated } or null. A page's text is Markdown, a database's a table",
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
  updateTask: {
    label: "change tasks",
    args: "{ taskId, title?, status?, assigneeId?, due?, channelId? }",
  },
  saveFile: {
    label: "add and change files",
    args: "{ path?, title, text }: without path it makes a new page that everyone can open. Text only for pages. Returns { path }",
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
  ["style", "Change HQ's colors while it runs"],
  ["server:post", "Post in open channels under its own name"],
  ["server:ai", "Ask your AI provider, which costs what any question costs"],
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
