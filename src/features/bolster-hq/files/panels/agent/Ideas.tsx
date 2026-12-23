import { useEffect, useState } from "react";
import { FaIcon } from "../../../components/FaIcon";
import { useOpenFile } from "../../screen/useOpenFile";
import { canDo, type HqFile } from "../../types";
import { type Idea, ideasFor } from "./ideaList";

/** An empty chat: what an agent can do here, one click away. */
export function Ideas({
  file,
  selected,
  onPick,
}: {
  file: HqFile;
  selected: boolean;
  onPick: (idea: Idea) => void;
}) {
  const mayChange = canDo(file, "editor") && !file.trashed;
  const ideas = ideasFor(file.kind, {
    mayChange,
    empty: useIsEmpty(),
    selected,
  });
  return (
    <div className="flex-1 min-h-0 overflow-y-auto b-scroll px-4 pt-6 pb-4 flex flex-col">
      <div className="mt-auto space-y-3">
        <span className="b-agent-face w-9 h-9">
          <FaIcon name="sparkles" className="w-4 h-4" />
        </span>
        <div className="space-y-1">
          <p className="b-h text-base">
            {mayChange
              ? "Ask about this file, or change it"
              : "Ask about this file"}
          </p>
          <p className="text-sm" style={{ color: "var(--b-pitch-600)" }}>
            Only you see this chat.{mayChange && " Changes can be undone."}
          </p>
        </div>
        {ideas.length > 0 && (
          <ul className="space-y-1.5 pt-1" aria-label="Ideas">
            {ideas.map((idea) => (
              <li key={idea.label}>
                <button
                  type="button"
                  className="b-agent-idea"
                  onClick={() => onPick(idea)}
                >
                  {idea.label}
                  <FaIcon
                    name={idea.finish ? "pencil" : "arrowRight"}
                    className="w-3 h-3"
                  />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Whether nothing was written in the file yet, as far as its editor can say. */
function useIsEmpty() {
  const read = useOpenFile((s) => s.editor.read);
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    let left = false;
    read?.().then(
      (text) => !left && setEmpty(!text.trim()),
      () => {},
    );
    return () => {
      left = true;
    };
  }, [read]);
  return empty;
}
