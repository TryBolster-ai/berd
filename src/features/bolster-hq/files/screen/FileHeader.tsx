import { useState } from "react";
import { MiniPersonAvatar } from "../../components/DollArtwork";
import { FaIcon, type FaIconName } from "../../components/FaIcon";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { FileMenu } from "../drive/FileMenu";
import { FileIcon } from "../FileIcon";
import { canDo, type HqFile, titleOf } from "../types";
import { fileActions, useFiles } from "../useFiles";
import { colorOf } from "./presence";
import {
  type FilePanel,
  openFileActions,
  type SaveState,
  useOpenFile,
} from "./useOpenFile";

const SAVE_TEXT: Record<SaveState, string> = {
  saved: "Saved",
  saving: "Saving…",
  waiting: "Offline. Kept on this computer",
  failed: "Not saved",
};

const PANELS: { id: FilePanel; icon: FaIconName; label: string }[] = [
  { id: "comments", icon: "message", label: "Comments" },
  { id: "history", icon: "history", label: "History" },
  { id: "agent", icon: "sparkles", label: "Ask an agent" },
];

export function FileHeader({
  file,
  onShare,
}: {
  file: HqFile;
  onShare: () => void;
}) {
  const panel = useOpenFile((s) => s.panel);
  const isPrivate = file.everyone === null;
  return (
    <header
      className="shrink-0 flex max-sm:flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2"
      style={{ borderBottom: "1px solid var(--b-line-card)" }}
    >
      <Path file={file} />
      <IconButton
        icon="star"
        label={file.starredAt ? "Remove star" : "Star"}
        on={Boolean(file.starredAt)}
        onClick={() =>
          void fileActions.star(file.id, !file.starredAt).catch(() => {})
        }
      />
      <Saved />
      <div className="flex-1" />
      <Visitors />
      {PANELS.filter(
        // An earlier version can hold what was taken out before it was shared.
        ({ id }) => id !== "history" || canDo(file, "editor"),
      ).map(({ id, icon, label }) => (
        <IconButton
          key={id}
          icon={icon}
          label={label}
          on={panel === id}
          onClick={() => openFileActions.setPanel(panel === id ? null : id)}
        />
      ))}
      <button
        type="button"
        className="b-btn b-btn-secondary"
        onClick={onShare}
        title={
          isPrivate ? "Only people added to it" : "Everyone in the company"
        }
      >
        <FaIcon name={isPrivate ? "lock" : "users"} className="w-3.5 h-3.5" />
        Share
      </button>
      <FileMenu files={[file]} />
    </header>
  );
}

/** Where the file is, with its name at the end, which can be changed in place. */
function Path({ file }: { file: HqFile }) {
  const files = useFiles((s) => s.files);
  const openFile = useBolsterHqStore((s) => s.openFile);
  const parents: HqFile[] = [];
  for (
    let up = files[file.parentId ?? ""];
    up && !parents.includes(up);
    up = files[up.parentId ?? ""]
  )
    parents.unshift(up);
  return (
    // On a phone the name gets a line of its own.
    <nav
      aria-label="Location"
      className="flex items-center min-w-0 text-sm max-sm:basis-full"
    >
      <Step onClick={() => openFile(null)}>Files</Step>
      {parents.map((p) => (
        <Step key={p.id} onClick={() => openFile(p.id)}>
          {titleOf(p)}
        </Step>
      ))}
      <Name key={`${file.id}:${file.title}`} file={file} />
    </nav>
  );
}

function Step({
  children,
  onClick,
}: {
  children: string;
  onClick: () => void;
}) {
  return (
    <span className="hidden sm:flex items-center min-w-0">
      <button
        type="button"
        onClick={onClick}
        className="px-1.5 py-1 rounded-(--b-radius) b-hover-btn truncate max-w-40"
        style={{ color: "var(--b-pitch-600)" }}
      >
        {children}
      </button>
      <FaIcon
        name="chevronRight"
        className="w-2.5 h-2.5 shrink-0"
        style={{ color: "var(--b-pitch-400)" }}
      />
    </span>
  );
}

function Name({ file }: { file: HqFile }) {
  const [title, setTitle] = useState(file.title);
  const save = () => {
    if (title.trim() === file.title) return;
    fileActions
      .update(file.id, { title })
      .catch((err: Error) => openFileActions.setSave("failed", err.message));
  };
  return (
    <span className="flex items-center gap-1.5 px-1.5 min-w-0 font-medium">
      <FileIcon file={file} />
      {canDo(file, "editor") && !file.trashed ? (
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setTitle(file.title);
          }}
          placeholder="Untitled"
          aria-label="Name"
          className="bg-transparent outline-none min-w-0 truncate rounded-(--b-radius) px-1 py-0.5 field-sizing-content max-w-72"
        />
      ) : (
        <span className="truncate">{titleOf(file)}</span>
      )}
    </span>
  );
}

function Saved() {
  const save = useOpenFile((s) => s.save);
  const problem = useOpenFile((s) => s.problem);
  return (
    <span
      role="status"
      className="text-xs truncate"
      style={{
        color: save === "failed" ? "var(--b-danger-ink)" : "var(--b-pitch-500)",
      }}
    >
      {problem ?? SAVE_TEXT[save]}
    </span>
  );
}

const MAX_FACES = 4;

/** Who else is here, each once however many tabs they have. Clicking a face goes to
    where they are. */
function Visitors() {
  const visitors = useOpenFile((s) => s.visitors);
  const follow = useOpenFile((s) => s.editor.follow);
  const people = useBolsterHqStore((s) => s.people);
  const me = useBolsterHqStore((s) => s.currentUserId);
  const here = visitors.filter(
    (v, i) =>
      v.userId !== me && visitors.findIndex((o) => o.userId === v.userId) === i,
  );
  if (here.length === 0) return null;
  return (
    <div className="flex items-center -space-x-1.5 pr-1">
      {here.slice(0, MAX_FACES).map((v) => {
        const person = people.find((p) => p.id === v.userId);
        if (!person) return null;
        return (
          <button
            key={v.clientId}
            type="button"
            title={`${person.name} is here`}
            aria-label={`Go to ${person.name}`}
            onClick={() => follow?.(v)}
            className="rounded-full"
            style={{ boxShadow: `0 0 0 2px ${colorOf(v.userId)}` }}
          >
            <MiniPersonAvatar person={person} size={24} showOnlineDot={false} />
          </button>
        );
      })}
      {here.length > MAX_FACES && (
        <span className="pl-3 text-xs">+{here.length - MAX_FACES}</span>
      )}
    </div>
  );
}

export function IconButton({
  icon,
  label,
  on = false,
  onClick,
}: {
  icon: FaIconName;
  label: string;
  on?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={on}
      className="p-2 rounded-(--b-radius) b-hover-btn shrink-0"
      style={
        on
          ? {
              background: "var(--b-nav-active-bg)",
              color: "var(--b-nav-active-fg)",
            }
          : { color: "var(--b-pitch-600)" }
      }
    >
      <FaIcon name={icon} className="w-4 h-4" />
    </button>
  );
}
