import { useState } from "react";
import { useModes } from "../../editors/page/features/together/suggesting/mode";
import { canDo, type FileKind, type HqFile } from "../../types";
import { type AgentChat, askAgent, lastRequest, stopAgent } from "./agentChat";
import { draftOf, MAX_FILES, setDraft, useDraft, useDrafts } from "./drafts";

export type Ask = ReturnType<typeof useAsk>;

/** Where changes can be proposed, to accept or reject one by one: in pages by HQ, and in
    documents by their editor. The others have no such thing. */
const WITH_SUGGESTIONS: FileKind[] = ["page", "document"];

/** What is written to the agent and how it is sent. */
export function useAsk(file: HqFile, chat: AgentChat, selected: string) {
  const { text, files } = useDraft(file.id);
  const agentId = useDrafts((s) => s.agentId);
  const wanted = useDrafts((s) => s.suggest);
  // Someone who suggests in the page would not expect the agent to change it for them.
  const mustSuggest = useModes((s) => s[file.id]) === "suggesting";
  const maySuggest =
    WITH_SUGGESTIONS.includes(file.kind) && canDo(file, "editor");
  const suggest = maySuggest && (wanted || mustSuggest);
  const [problem, setProblem] = useState<string | null>(null);

  const write = (next: string) => {
    setProblem(null);
    setDraft(file.id, { text: next });
  };
  const failed = (err: Error) => setProblem(err.message);

  return {
    text,
    files,
    problem,
    maySuggest,
    suggest,
    mustSuggest,
    write,
    addFile: (id: string) => {
      if (!files.includes(id) && files.length < MAX_FILES)
        setDraft(file.id, { files: [...files, id] });
    },
    removeFile: (id: string) =>
      setDraft(file.id, { files: files.filter((f) => f !== id) }),

    /** Sends what is in the box, or something else, such as an idea. */
    async send(message = text.trim()) {
      if (!message || chat.working) return;
      setProblem(null);
      const typed = message === text.trim();
      setDraft(file.id, { text: typed ? "" : text, files: [] });
      try {
        await askAgent(file, {
          message,
          ...(selected && { selection: selected }),
          ...(files.length > 0 && { files }),
          ...(agentId && { agentId }),
          ...(suggest && { suggest }),
        });
      } catch (err) {
        // Nothing of theirs is lost when it did not arrive, also not what they went on
        // to write in the meantime.
        const since = draftOf(file.id);
        setDraft(file.id, {
          text: typed
            ? [message, since.text].filter(Boolean).join("\n")
            : since.text,
          files: [...new Set([...files, ...since.files])].slice(0, MAX_FILES),
        });
        failed(err as Error);
      }
    },
    /** The last question once more, when it came to nothing. */
    async again() {
      const request = lastRequest(file.id, chat.messages ?? []);
      if (request) await askAgent(file, request).catch(failed);
    },
    stop: () => stopAgent(file.id).catch(failed),
  };
}
