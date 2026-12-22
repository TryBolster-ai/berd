import {
  Extension,
  InputRule,
  mergeAttributes,
  Node,
  textblockTypeInputRule,
} from "@tiptap/core";
import { Placeholder } from "@tiptap/extensions";
import { Fragment, type Schema, Slice } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import Suggestion from "@tiptap/suggestion";
import { emojiNamed, loadEmoji, rememberEmoji, searchEmoji } from "./emoji";
import { type MentionTarget, searchMentions } from "./mentions";

/** One line of the list that opens while typing @, # or a colon. */
export interface Suggested {
  key: string;
  label: string;
  detail: string;
  icon: MentionTarget["kind"] | { emoji: string };
  /** What picking it puts in the message. */
  insert: { mention: string } | { text: string };
}

export interface SuggestionList {
  title: string;
  items: Suggested[];
  pick: (item: Suggested) => void;
}

/** What the message box is asked to do. Read at the time of the key press, so a
    changed handler never needs a new editor. */
export interface EditorEvents {
  onSuggest: (list: SuggestionList | null) => void;
  /** True when the open list used the key. */
  onSuggestKey: (event: KeyboardEvent) => boolean;
  onSubmit: () => void;
  onLink: () => void;
  /** Up arrow in an empty box. */
  onArrowUp: () => boolean;
  onEscape: () => boolean;
  onFiles: (files: File[]) => void;
}

/** A person, agent or channel, deleted in one piece like a single letter. */
const Mention = Node.create({
  name: "mention",
  group: "inline",
  inline: true,
  atom: true,
  selectable: false,
  addAttributes: () => ({ token: { default: "" } }),
  parseHTML: () => [
    {
      tag: "span[data-mention]",
      getAttrs: (el) => ({ token: el.getAttribute("data-mention") }),
    },
  ],
  renderHTML: ({ node, HTMLAttributes }) => [
    "span",
    mergeAttributes(HTMLAttributes, {
      "data-mention": node.attrs.token,
      class: "b-mention",
    }),
    node.attrs.token,
  ],
  renderText: ({ node }) => node.attrs.token,
});

const MENTION_TITLES = { "@": "People and agents", "#": "Channels" };

const suggestMentions = (char: "@" | "#", query: string): Suggested[] =>
  searchMentions(char, query).map((t) => ({
    key: t.token,
    label: t.name,
    detail: t.kind === "channel" ? t.detail : `${t.token} · ${t.detail}`,
    icon: t.kind,
    insert: { mention: t.token },
  }));

/* One letter after a colon is as likely to be ":D" or "at 5:3", so the list waits
   for two. The emoji start loading at the colon. */
const suggestEmoji = async (query: string): Promise<Suggested[]> => {
  const emoji = await loadEmoji().catch(() => []);
  if (query.length < 2) return [];
  return searchEmoji(emoji, query)
    .slice(0, 12)
    .map((e) => ({
      key: e.char,
      label: `:${e.name}:`,
      detail: "",
      icon: { emoji: e.char },
      insert: { text: e.char },
    }));
};

const Suggestions = Extension.create<{ events: () => EditorEvents }>({
  name: "suggestions",
  // Before the send key, so Enter picks from an open list.
  priority: 1000,
  addProseMirrorPlugins() {
    const { editor } = this;
    const { events } = this.options;
    return (["@", "#", ":"] as const).map((char) =>
      Suggestion<Suggested, Suggested>({
        editor,
        char,
        pluginKey: new PluginKey(`suggest ${char}`),
        allowedPrefixes: [" ", "(", "\u00a0"],
        allow: () => !editor.isActive("code") && !editor.isActive("codeBlock"),
        items: ({ query }) =>
          char === ":" ? suggestEmoji(query) : suggestMentions(char, query),
        command: ({ range, props }) => {
          if ("text" in props.insert) rememberEmoji(props.insert.text);
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              "mention" in props.insert
                ? { type: "mention", attrs: { token: props.insert.mention } }
                : { type: "text", text: props.insert.text },
              { type: "text", text: " " },
            ])
            .run();
        },
        render: () => {
          const show = (props: {
            items: Suggested[];
            command: (item: Suggested) => void;
          }) =>
            events().onSuggest(
              props.items.length > 0
                ? {
                    title: char === ":" ? "Emoji" : MENTION_TITLES[char],
                    items: props.items,
                    pick: props.command,
                  }
                : null,
            );
          return {
            onStart: show,
            onUpdate: show,
            onExit: () => events().onSuggest(null),
            onKeyDown: ({ event }) => events().onSuggestKey(event),
          };
        },
      }),
    );
  },
});

/* Slack's keys. Enter sends, except in a code block, where people expect a new
   line and Command + Enter sends. */
const Keys = Extension.create<{ events: () => EditorEvents }>({
  name: "messageKeys",
  // Above the built-in Enter, below the open list.
  priority: 900,
  addKeyboardShortcuts() {
    const { editor } = this;
    const { events } = this.options;
    const submit = () => {
      events().onSubmit();
      return true;
    };
    const newLine = () =>
      editor.commands.first(({ commands }) => [
        () => commands.newlineInCode(),
        () => commands.splitListItem("listItem"),
        () => commands.liftListItem("listItem"),
        // An empty line at the end of a quote leaves it.
        () =>
          editor.state.selection.$from.parent.content.size === 0 &&
          commands.lift("blockquote"),
        () => commands.splitBlock(),
      ]);
    return {
      Enter: () => !editor.isActive("codeBlock") && submit(),
      "Mod-Enter": submit,
      "Shift-Enter": newLine,
      "Mod-Shift-x": () => editor.commands.toggleStrike(),
      "Mod-Shift-c": () => editor.commands.toggleCode(),
      "Mod-Alt-Shift-c": () => editor.commands.toggleCodeBlock(),
      // Windows reports the capital when Ctrl and Alt are both down.
      "Mod-Alt-Shift-C": () => editor.commands.toggleCodeBlock(),
      "Mod-Shift-7": () => editor.commands.toggleOrderedList(),
      "Mod-Shift-8": () => editor.commands.toggleBulletList(),
      "Mod-Shift-9": () => editor.commands.toggleBlockquote(),
      "Mod-Shift-u": () => {
        events().onLink();
        return true;
      },
      ArrowUp: () => editor.isEmpty && events().onArrowUp(),
      Escape: () => events().onEscape(),
    };
  },
  addInputRules() {
    return [
      // Three backticks are enough. The built-in rule also waits for a space.
      textblockTypeInputRule({
        find: /^```$/,
        type: this.editor.schema.nodes.codeBlock,
      }),
      // A full name between colons turns into its emoji.
      new InputRule({
        find: /(?:^|\s):([a-z0-9_+-]{2,}):$/i,
        handler: ({ range, match, chain }) => {
          const char = emojiNamed(match[1]);
          if (!char) return null;
          const from = range.to - match[1].length - 1;
          chain().insertContentAt({ from, to: range.to }, char).run();
        },
      }),
    ];
  },
  addProseMirrorPlugins() {
    const { events } = this.options;
    const { schema } = this.editor;
    return [
      new Plugin({
        key: new PluginKey("messagePaste"),
        props: {
          handlePaste: (_view, event) => {
            const files = [...(event.clipboardData?.files ?? [])];
            // Office apps put a picture of the text beside the text itself.
            if (
              files.length === 0 ||
              event.clipboardData?.getData("text/plain")
            )
              return false;
            events().onFiles(files);
            return true;
          },
          clipboardTextParser: (text) => pastedLines(text, schema),
        },
      }),
    ];
  },
});

/** Plain text keeps its empty lines. The editor alone would drop them. */
function pastedLines(text: string, schema: Schema) {
  const lines = text
    .replace(/\r\n?/g, "\n")
    .replace(/\n+$/, "")
    .split("\n")
    .map((line) =>
      schema.nodes.paragraph.create(null, line ? schema.text(line) : null),
    );
  return new Slice(Fragment.from(lines), 1, 1);
}

/** The parts of a message a person can write. */
export const messageNodes = [
  StarterKit.configure({
    // Not part of a chat message, or not part of Markdown.
    heading: false,
    horizontalRule: false,
    underline: false,
    trailingNode: false,
    link: {
      openOnClick: false,
      defaultProtocol: "https",
      // Written out in full only. "README.md" and "main.rs" are also valid sites,
      // which anyone can register.
      shouldAutoLink: (url) =>
        /^(https?:\/\/|www\.|mailto:)|^[^\s@/]+@[^\s@/]+$/i.test(url),
      isAllowedUri: (url, { defaultValidate }) =>
        defaultValidate(url) && !/^(javascript|data|vbscript):/i.test(url),
    },
  }),
  Mention,
];

export const messageExtensions = (
  events: () => EditorEvents,
  placeholder: () => string,
) => [
  ...messageNodes,
  Placeholder.configure({ placeholder }),
  Suggestions.configure({ events }),
  Keys.configure({ events }),
];
