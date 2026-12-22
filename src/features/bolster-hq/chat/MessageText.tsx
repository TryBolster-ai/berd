import { memo, useId, useMemo, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../components/FaIcon";
import { copyToClipboard } from "../platform/bridge";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { isEmojiOnly } from "./emoji";
import { splitFiles } from "./files";
import { MessageFiles } from "./MessageFiles";
import { MENTION } from "./mentionPattern";

type MdNode = {
  type: string;
  value?: string;
  alt?: string | null;
  children?: MdNode[];
  data?: { hName: string; hProperties: Record<string, string> };
};

/* A picture in a link would become a link in a link. */
function picturesToText(node: MdNode) {
  node.children = node.children?.map((child) =>
    child.type === "image" || child.type === "imageReference"
      ? { type: "text", value: child.alt || "Picture" }
      : child,
  );
  node.children?.forEach(picturesToText);
}

/* Turns @names and #channels into marked spans. Code and links are left alone. */
function remarkMentions() {
  const visit = (node: MdNode) => {
    if (!node.children) return;
    if (node.type === "link" || node.type === "linkReference") {
      picturesToText(node);
      return;
    }
    node.children = node.children.flatMap((child) => {
      if (child.type !== "text" || !child.value) {
        visit(child);
        return [child];
      }
      const text = child.value;
      const out: MdNode[] = [];
      let from = 0;
      for (const match of text.matchAll(MENTION)) {
        const at = match.index + match[1].length;
        const token = match[2];
        out.push({ type: "text", value: text.slice(from, at) });
        out.push({
          type: "mention",
          data: { hName: "span", hProperties: { "data-mention": token } },
          children: [{ type: "text", value: token }],
        });
        from = at + token.length;
      }
      out.push({ type: "text", value: text.slice(from) });
      return out;
    });
  };
  return visit;
}

const PLUGINS = [remarkGfm, remarkBreaks, remarkMentions];

const COMPONENTS: Components = {
  a: ({ node: _node, href, children, ...rest }) => {
    // To a footnote and back.
    if (href?.startsWith("#"))
      return (
        <a href={href} {...rest}>
          {children}
        </a>
      );
    // A path in someone's project leads nowhere from here.
    if (!/^(https?|mailto):/i.test(href ?? "")) return <>{children}</>;
    return (
      <a href={href} target="_blank" rel="noopener noreferrer">
        {children}
      </a>
    );
  },
  // Not loaded: a picture from elsewhere tells its owner who read the message.
  img: ({ src, alt }) =>
    /^https?:/i.test(String(src)) ? (
      <a href={String(src)} target="_blank" rel="noopener noreferrer">
        {alt || String(src)}
      </a>
    ) : (
      alt || "Picture"
    ),
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  table: ({ children }) => (
    <div className="overflow-x-auto b-scroll">
      <table>{children}</table>
    </div>
  ),
  span: ({ node, children }) => (
    <MentionText token={String(node?.properties["data-mention"] ?? "")}>
      {children}
    </MentionText>
  ),
};

/* What a message says, from its Markdown. HTML in it is shown as text and never
   run, because agents and other people write it. Messages used to show the
   Markdown signs themselves, so "**done**" kept its stars. */
export const MessageText = memo(function MessageText({
  text,
}: {
  text: string;
}) {
  const { body, files } = splitFiles(text);
  // Footnotes in two messages would otherwise share their ids.
  const prefix = useId();
  const rehype = useMemo(() => ({ clobberPrefix: `${prefix}-` }), [prefix]);
  return (
    <>
      {body && (
        <div
          className={cn(
            "b-message",
            isEmojiOnly(body) && "text-3xl leading-tight",
          )}
        >
          <ReactMarkdown
            remarkPlugins={PLUGINS}
            remarkRehypeOptions={rehype}
            components={COMPONENTS}
          >
            {body}
          </ReactMarkdown>
        </div>
      )}
      {files.length > 0 && <MessageFiles files={files} />}
    </>
  );
});

/** A known person, agent or channel. Any other word with an @ or # is plain. */
function MentionText({
  token,
  children,
}: {
  token: string;
  children: React.ReactNode;
}) {
  const lower = token.toLowerCase();
  const channelId = useBolsterHqStore((s) =>
    lower.startsWith("#")
      ? s.channels.find((c) => `#${c.name}`.toLowerCase() === lower)?.id
      : undefined,
  );
  const known = useBolsterHqStore(
    (s) =>
      s.people.some((p) => p.handle.toLowerCase() === lower) ||
      s.agents.some((a) => a.handle.toLowerCase() === lower),
  );
  const openChannel = useBolsterHqStore((s) => s.openChannel);
  if (channelId)
    return (
      <button
        type="button"
        onClick={() => openChannel(channelId)}
        className="b-mention hover:underline"
      >
        {children}
      </button>
    );
  return <span className={known ? "b-mention" : undefined}>{children}</span>;
}

function CodeBlock({ children }: { children: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="relative group/code">
      <pre className="b-scroll">{children}</pre>
      <button
        type="button"
        onClick={(e) => {
          const code = e.currentTarget.previousElementSibling?.textContent;
          void copyToClipboard(code ?? "").then((done) => {
            if (!done) {
              toast.error("The code could not be copied");
              return;
            }
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
        aria-label={copied ? "Copied" : "Copy code"}
        title={copied ? "Copied" : "Copy code"}
        className="b-tool absolute top-1.5 right-1.5 opacity-0 group-hover/code:opacity-100 focus-visible:opacity-100"
      >
        <FaIcon name={copied ? "check" : "copy"} className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
