import { FaIcon } from "../components/FaIcon";

/** Who wrote a message. Agents are told apart by their colour, not only by a name. */
export function Avatar({
  author,
  isAgent,
}: {
  author: string;
  isAgent: boolean;
}) {
  return (
    <div
      className="w-8 h-8 rounded-(--b-radius) flex items-center justify-center text-xs font-medium shrink-0 mt-0.5"
      style={
        isAgent
          ? {
              background: "var(--b-ai-bg)",
              color: "var(--b-ai-fg)",
              border: "1px solid var(--b-ai-border)",
            }
          : { background: "var(--b-cement-200)", color: "var(--b-pitch)" }
      }
    >
      {isAgent ? (
        <FaIcon name="sparkles" className="w-3.5 h-3.5" />
      ) : (
        author.slice(0, 2).toUpperCase()
      )}
    </div>
  );
}
