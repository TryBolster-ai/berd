import { type ReactNode, useState } from "react";
import { MiniPersonAvatar } from "../../components/DollArtwork";
import { FaIcon, type FaIconName } from "../../components/FaIcon";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { FileMenu } from "../drive/FileMenu";
import { isCompanyTemplate } from "../drive/places";
import { parentsOf, templateOf } from "../drive/tree";
import { driveActions } from "../drive/useDrive";
import { FileIcon } from "../FileIcon";
import { canDo, type HqFile, titleOf } from "../types";
import { FoldedSteps, foldPath } from "../ui/FoldedSteps";
import { useWidth } from "../ui/useWidth";
import { fileActions, useFiles } from "../useFiles";
import { colorOf } from "./presence";
import { openFileActions, type SaveState, useOpenFile } from "./useOpenFile";
import { usePanels } from "./usePanels";

const SAVE_TEXT: Record<SaveState, string> = {
  saved: "Saved",
  saving: "Saving…",
  waiting: "Offline. Kept on this computer",
  failed: "Not saved",
};

/** What everything but the folders needs: the name, whether it is saved, who is here
    and the buttons. */
const ROOM_FOR_THE_REST = 640;

export function FileHeader({
  file,
  onShare,
}: {
  file: HqFile;
  onShare: () => void;
}) {
  const panels = usePanels(file);
  const isPrivate = file.everyone === null;
  const [header, width] = useWidth<HTMLElement>();
  const inTemplate = useFiles((s) => templateOf(s.files, file) !== null);
  return (
    <header
      ref={header}
      className="shrink-0 flex max-sm:flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2"
      style={{ borderBottom: "1px solid var(--b-line-card)" }}
    >
      {/* On a phone each of these two gets a line. They used to be one row that wrapped,
          and with a second person in the file its menu fell onto a third line. */}
      <div className="flex items-center gap-2 min-w-0 flex-1 max-sm:basis-full">
        <Path file={file} width={width} inTemplate={inTemplate} />
        {/* Stars are for the lists of files, which have no templates. */}
        {!inTemplate && (
          <IconButton
            icon="star"
            label={file.starredAt ? "Remove star" : "Star"}
            on={Boolean(file.starredAt)}
            onClick={() =>
              void fileActions.star(file.id, !file.starredAt).catch(() => {})
            }
          />
        )}
        <Saved />
      </div>
      <div className="flex items-center gap-2 shrink-0 ml-auto">
        <Visitors />
        {panels.map(({ id, icon, label, isOn, toggle }) => (
          <IconButton
            key={id}
            icon={icon}
            label={label}
            on={isOn}
            onClick={toggle}
          />
        ))}
        <Present />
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
      </div>
    </header>
  );
}

/** Where the file is, with its name at the end, which can be changed in place.
    @param inTemplate it is a template or in one, and those have a place of their own */
function Path({
  file,
  width,
  inTemplate,
}: {
  file: HqFile;
  width: number;
  inTemplate: boolean;
}) {
  const files = useFiles((s) => s.files);
  const openFile = useBolsterHqStore((s) => s.openFile);
  const parents = parentsOf(files, file);
  const { folded, shown } = foldPath(parents, width - ROOM_FOR_THE_REST);
  // The rows of a database have theirs in it, and the way there is through it.
  const root =
    inTemplate && isCompanyTemplate(files, parents[0] ?? file)
      ? { name: "Templates", open: () => driveActions.show("templates") }
      : { name: "Files", open: () => openFile(null) };
  return (
    <nav aria-label="Location" className="flex items-center min-w-0 text-sm">
      <Up to={parents.at(-1) ?? null} root={root} />
      <Step keeps>
        <StepButton onClick={root.open}>{root.name}</StepButton>
      </Step>
      {folded.length > 0 && (
        <Step keeps>
          <FoldedSteps folders={folded} onOpen={openFile} />
        </Step>
      )}
      {shown.map((p) => (
        <Step key={p.id}>
          <StepButton onClick={() => openFile(p.id)}>{titleOf(p)}</StepButton>
        </Step>
      ))}
      <Name key={`${file.id}:${file.title}`} file={file} />
    </nav>
  );
}

/** On a phone, in place of the steps, which have no room there. Without it the only way
    from a file to the folder it is in was through the sidebar. */
function Up({
  to,
  root,
}: {
  to: HqFile | null;
  /** Where it is when it is in no other file. */
  root: { name: string; open: () => void };
}) {
  const openFile = useBolsterHqStore((s) => s.openFile);
  return (
    <button
      type="button"
      aria-label={`Back to ${to ? titleOf(to) : root.name}`}
      onClick={() => (to ? openFile(to.id) : root.open())}
      className="sm:hidden p-2 -ml-1 rounded-(--b-radius) b-hover-btn shrink-0"
      style={{ color: "var(--b-pitch-600)" }}
    >
      <FaIcon name="arrowLeft" className="w-4 h-4" />
    </button>
  );
}

function Step({
  keeps = false,
  children,
}: {
  /** Too short to be read with less room. */
  keeps?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={`hidden sm:flex items-center ${keeps ? "shrink-0" : "min-w-0"}`}
    >
      {children}
      <FaIcon
        name="chevronRight"
        className="w-2.5 h-2.5 shrink-0"
        style={{ color: "var(--b-pitch-400)" }}
      />
    </span>
  );
}

function StepButton({
  children,
  onClick,
}: {
  children: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={children}
      className="px-1.5 py-1 rounded-(--b-radius) b-hover-btn truncate max-w-40"
      style={{ color: "var(--b-pitch-600)" }}
    >
      {children}
    </button>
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
      className="text-xs truncate shrink-0 max-w-[40%]"
      style={{
        color: save === "failed" ? "var(--b-danger-ink)" : "var(--b-pitch-500)",
      }}
    >
      {problem ?? SAVE_TEXT[save]}
    </span>
  );
}

/** For slides, also for whoever may only look: they present a deck as often as its author
    does. On a phone it is only the sign, as there is no room for the word. */
function Present() {
  const present = useOpenFile((s) => s.editor.present);
  if (!present) return null;
  return (
    <button
      type="button"
      className="b-btn b-btn-secondary"
      onClick={present}
      title="Present from this slide"
      aria-label="Present"
    >
      <FaIcon name="play" className="w-3.5 h-3.5" />
      <span className="max-sm:hidden">Present</span>
    </button>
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
            className="block size-6 rounded-full"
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
