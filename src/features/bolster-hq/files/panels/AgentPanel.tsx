import { useRef } from "react";
import { toast } from "sonner";
import { FaIcon } from "../../components/FaIcon";
import type { HqFile } from "../types";
import { DropMenu } from "../ui/Menu";
import { clearChat, useAgentChat } from "./agent/agentChat";
import { Composer } from "./agent/Composer";
import { Conversation } from "./agent/Conversation";
import { Ideas } from "./agent/Ideas";
import { useAgentHere } from "./agent/useAgentHere";
import { useAsk } from "./agent/useAsk";
import { useSelected } from "./agent/useSelected";
import { PanelHeader, PanelNote } from "./PanelHeader";
import "./agent/agent.css";

/** Someone's own chat with an agent about the open file. The others in the file do
    not see it, only what it changes. */
export function AgentPanel({ file }: { file: HqFile }) {
  const chat = useAgentChat(file.id);
  const { selected, leaveOut } = useSelected();
  const box = useRef<HTMLTextAreaElement>(null);
  const ask = useAsk(file, chat, selected);
  useAgentHere(file);
  const { messages, problem } = chat;
  const empty = messages?.length === 0;

  return (
    <>
      <PanelHeader title="Agent">
        {messages && !empty && (
          <DropMenu
            entries={[
              {
                label: "Clear this chat",
                icon: "trash",
                danger: true,
                onSelect: () =>
                  void clearChat(file.id).catch((err: Error) =>
                    toast.error(err.message),
                  ),
              },
            ]}
          >
            <button
              type="button"
              aria-label="More"
              title="More"
              className="p-1.5 rounded-(--b-radius) b-hover-btn"
              style={{ color: "var(--b-pitch-600)" }}
            >
              <FaIcon name="ellipsis" className="w-4 h-4" />
            </button>
          </DropMenu>
        )}
      </PanelHeader>
      {!messages && problem ? (
        <div className="flex-1">
          <PanelNote title="The chat could not be loaded">{problem}</PanelNote>
        </div>
      ) : empty ? (
        <Ideas
          file={file}
          selected={Boolean(selected)}
          onPick={(idea) => {
            if (!idea.finish) return void ask.send(idea.ask);
            ask.write(idea.ask);
            box.current?.focus();
          }}
        />
      ) : (
        <Conversation file={file} chat={chat} onAgain={ask.again} />
      )}
      <Composer
        ref={box}
        file={file}
        chat={chat}
        ask={ask}
        selected={selected}
        onLeaveOut={leaveOut}
      />
    </>
  );
}
