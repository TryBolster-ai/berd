/* Agents write the address of what they started in backticks: `http://localhost:5173`. That is
   the moment somebody wants to press it, and it was plain text. */

type MarkdownNode = {
  type?: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: MarkdownNode[];
  position?: unknown;
};

/** Printed without `http://` by many tools, and nothing else than an address with a port. */
const THIS_COMPUTER = /^(localhost|127\.0\.0\.1):\d+(?=$|[/?#])/i;

/** The address a code span is, or null when it says anything else, too. A command with an
    address in it stays what it is, and so does a pattern such as `https://{host}/`. */
export function addressInCode(code: string): string | null {
  const text = code.trim();
  if (/\s/.test(text)) return null;
  const address = THIS_COMPUTER.test(text) ? `http://${text}` : text;
  if (!/^https?:\/\//i.test(address)) return null;
  try {
    const { hostname, href } = new URL(address);
    return /^(\[[\da-f:.]+\]|[a-z\d][\w.-]*)$/i.test(hostname) ? href : null;
  } catch {
    return null;
  }
}

/** Makes such a code span a link, for the Markdown renderer. It goes the way of every other
    link then, and keeps the look of code. Left alone: code that already is a link, and blocks
    of code, where a press is for selecting. */
export function linkAddressesInCode() {
  return (tree: MarkdownNode) => linkWithin(tree);
}

function linkWithin(node: MarkdownNode) {
  if (!node.children || node.tagName === "a" || node.tagName === "pre") return;
  node.children = node.children.map((child) => {
    const href = child.tagName === "code" && addressInCode(textOf(child));
    if (!href) {
      linkWithin(child);
      return child;
    }
    return {
      type: "element",
      tagName: "a",
      properties: { href },
      children: [child],
      position: child.position,
    };
  });
}

const textOf = (node: MarkdownNode): string =>
  node.value ?? node.children?.map(textOf).join("") ?? "";
