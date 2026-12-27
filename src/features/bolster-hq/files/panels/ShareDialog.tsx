import { useState } from "react";
import { toast } from "sonner";
import { FaIcon } from "../../components/FaIcon";
import { HqDialog } from "../../components/HqDialog";
import { copyToClipboard } from "../../platform/bridge";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { fileLink, publicShareLink } from "../links";
import {
  canDo,
  type HqFile,
  type PublicLinkMode,
  type ShareChange,
  titleOf,
} from "../types";
import { useFiles } from "../useFiles";
import { HQ_ITSELF, listOf, useNames } from "./people";
import { AddPeople } from "./share/AddPeople";
import { followsAbove, reasonOf, type Setting } from "./share/audience";
import { MemberRow } from "./share/MemberRow";
import { SettingChoice } from "./share/SettingChoice";
import { useAdding } from "./share/useAdding";
import { useSharing } from "./share/useSharing";
import { everyoneMay } from "./share/words";

const thingOf = ({ kind }: HqFile) =>
  kind === "folder" || kind === "page" || kind === "database" ? kind : "file";

interface Question {
  text: string;
  answer: string;
  change: ShareChange;
}

/** Who a file is for. Its owner and admins change it, and every change counts at
    once. Everyone else sees who has it and whom to ask. */
export function ShareDialog({
  file,
  onClose,
}: {
  file: HqFile;
  onClose: () => void;
}) {
  const folder = useFiles((s) => s.files[file.parentId ?? ""]);
  const repos = useBolsterHqStore((s) => s.connectedRepos);
  const { me, nameOf } = useNames();
  // A folder they may not see is not named.
  const sameAs = folder
    ? titleOf(folder)
    : file.brain
      ? "the company brain"
      : "the folder it is in";
  const { members, admins, problem, change } = useSharing(file, sameAs);
  const adding = useAdding((people) => void change({ people }));
  const [question, setQuestion] = useState<Question | null>(null);
  const mayShare = canDo(file, "owner") && !file.trashed;

  /* Someone can share a file only because they own the folder it is in. That ends
     when it stops following the folder, so they are asked, and stay on it. */
  const losesSay = file.ownerId !== me && !admins.includes(me);
  const setSetting = (setting: Setting) => {
    const next: ShareChange =
      setting === "same"
        ? { access: null }
        : setting === "public"
          ? { access: "public", everyone: "editor" }
          : { access: "private" };
    if (!losesSay || setting === "same") return void change(next);
    setQuestion({
      text: `${nameOf(file.ownerId)} owns this ${thingOf(file)}. You can still edit it, but only they and admins will decide who it is for.`,
      answer: setting === "public" ? "Make public" : "Make private",
      change: { ...next, people: { [me]: "editor" } },
    });
  };
  const askOwner = (id: string) =>
    setQuestion({
      text: `${nameOf(id)} will own this ${thingOf(file)}. ${file.ownerId === me ? "You can" : `${nameOf(file.ownerId)} can`} still edit it, but only ${nameOf(id)} and admins will decide who it is for.`,
      answer: `Make ${nameOf(id)} the owner`,
      change: { ownerId: id },
    });

  const brainOf = (f: HqFile) => {
    const repo = repos.find((r) => r.id === f.brain?.repoId);
    return repo ? { name: repo.name, memberIds: repo.memberIds } : null;
  };
  const unlisted = admins.filter(
    (id) => !members?.some((m) => m.personId === id && m.role === "owner"),
  );

  return (
    <HqDialog
      title={`Share ${titleOf(file)}`}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            className="b-btn b-btn-secondary mr-auto"
            onClick={() => {
              const externalUrl =
                file.publicLinkMode && file.publicLinkToken
                  ? publicShareLink(file.publicLinkToken)
                  : null;
              const target = externalUrl ?? fileLink(file.id);
              void copyToClipboard(target).then((done) =>
                done
                  ? toast("Link copied", {
                      description: externalUrl
                        ? file.publicLinkMode === "public"
                          ? "Anyone with this link can view it without signing in"
                          : "Anyone with a Google account can sign in to view it"
                        : "Only people who can open it get to see it",
                    })
                  : toast.error("The link could not be copied"),
              );
            }}
          >
            <FaIcon name="link" className="w-3.5 h-3.5" />
            {file.publicLinkMode ? "Copy public link" : "Copy link"}
          </button>
          <button
            type="button"
            className="b-btn b-btn-bolster"
            onClick={() => {
              adding.add();
              onClose();
            }}
          >
            Done
          </button>
        </>
      }
    >
      <div
        // Room for the list of people that opens inside.
        className={`space-y-5 ${mayShare ? "min-h-88" : ""}`}
      >
        {question && (
          <Asking
            question={question}
            onYes={() => {
              setQuestion(null);
              void change(question.change, { undo: false });
            }}
            onNo={() => setQuestion(null)}
          />
        )}
        {mayShare ? (
          <>
            <SettingChoice
              file={file}
              above={
                folder || followsAbove(file) || file.brain
                  ? {
                      name: sameAs,
                      everyone: folder ? folder.everyone : file.everyone,
                    }
                  : null
              }
              onChange={setSetting}
              onEveryone={(everyone) =>
                void change({ access: "public", everyone })
              }
            />
            <ExternalLinkChoice
              mode={file.publicLinkMode ?? null}
              token={file.publicLinkToken ?? null}
              onChange={(publicLinkMode) =>
                void change({ publicLinkMode }, { undo: false })
              }
            />
            {file.kind === "folder" && (
              <p className="text-xs" style={{ color: "var(--b-pitch-600)" }}>
                What is in this folder is for the same people, except where
                someone chose differently.
              </p>
            )}
            <AddPeople file={file} members={members ?? []} adding={adding} />
          </>
        ) : (
          <WhoToAsk file={file} onLeave={onClose} />
        )}
        {problem && !members && (
          <p role="alert" style={{ color: "var(--b-danger-ink)" }}>
            {problem}
          </p>
        )}
        {members && (
          <section aria-label="People">
            <h3 className="b-eyebrow pb-1">
              {file.everyone ? "Added people" : "People with access"}
            </h3>
            <ul>
              {members.map((member) => (
                <MemberRow
                  key={member.personId}
                  member={member}
                  file={file}
                  reason={
                    member.personId === HQ_ITSELF
                      ? "Keeps the company brain"
                      : reasonOf(member, file, brainOf)
                  }
                  canChange={mayShare}
                  onRole={(role) =>
                    void change({ people: { [member.personId]: role } })
                  }
                  onOwner={() => askOwner(member.personId)}
                />
              ))}
            </ul>
            {file.everyone !== "editor" && unlisted.length > 0 && (
              <p
                className="pt-2 text-xs"
                style={{ color: "var(--b-pitch-600)" }}
              >
                {listOf(unlisted.map((id) => (id === me ? "You" : nameOf(id))))}{" "}
                can open and change it too, as{" "}
                {unlisted.length === 1 ? "an admin" : "admins"} of the company.
              </p>
            )}
          </section>
        )}
      </div>
    </HqDialog>
  );
}

function ExternalLinkChoice({
  mode,
  token,
  onChange,
}: {
  mode: PublicLinkMode | null;
  token: string | null;
  onChange: (next: PublicLinkMode | null) => void;
}) {
  const shareUrl = mode && token ? publicShareLink(token) : null;
  const options: {
    id: PublicLinkMode | null;
    label: string;
    detail: string;
  }[] = [
    { id: null, label: "Bolster only", detail: "Company members only" },
    {
      id: "google",
      label: "Anyone with Google",
      detail: "External viewers must sign in with Google",
    },
    {
      id: "public",
      label: "Anyone with the link",
      detail: "Fully public, no login required",
    },
  ];
  return (
    <section
      aria-label="External sharing"
      className="rounded-(--b-radius) p-3 space-y-2.5"
      style={{
        border: "1px solid var(--b-line-card)",
        background: "var(--b-cement-100)",
      }}
    >
      <div className="flex items-center gap-2">
        <FaIcon
          name="globe"
          className="w-3.5 h-3.5 shrink-0"
          style={{ color: "var(--b-pitch-600)" }}
        />
        <span
          className="text-xs font-medium"
          style={{ color: "var(--b-pitch)" }}
        >
          Share outside Bolster
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {options.map((opt) => {
          const active = mode === opt.id;
          return (
            <button
              key={opt.id ?? "off"}
              type="button"
              onClick={() => onChange(opt.id)}
              title={opt.detail}
              className="rounded-(--b-radius-control) px-2 py-1.5 text-left transition"
              style={
                active
                  ? {
                      background: "var(--b-selected-bg)",
                      color: "var(--b-pitch)",
                      border: "1px solid var(--b-focus)",
                    }
                  : {
                      background: "var(--b-white)",
                      color: "var(--b-pitch-600)",
                      border: "1px solid var(--b-line-card)",
                    }
              }
            >
              <span className="block text-xs font-medium truncate">
                {opt.label}
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-[11px]" style={{ color: "var(--b-pitch-600)" }}>
        {options.find((o) => o.id === mode)?.detail}
      </p>
      {shareUrl && (
        <div
          className="flex items-center gap-2 rounded-(--b-radius-control) px-2.5 py-1.5"
          style={{
            background: "var(--b-white)",
            border: "1px solid var(--b-line-card)",
          }}
        >
          <span
            className="flex-1 min-w-0 truncate text-xs"
            style={{ color: "var(--b-pitch)" }}
          >
            {shareUrl}
          </span>
          <button
            type="button"
            onClick={() =>
              void copyToClipboard(shareUrl).then((ok) =>
                ok
                  ? toast.message("Public link copied")
                  : toast.error("Could not copy link"),
              )
            }
            className="b-btn b-btn-ghost text-xs py-0.5 px-2 shrink-0"
          >
            Copy
          </button>
        </div>
      )}
    </section>
  );
}

function Asking({
  question,
  onYes,
  onNo,
}: {
  question: Question;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <div
      role="alertdialog"
      aria-label={question.answer}
      className="p-3 space-y-3 text-sm rounded-(--b-radius)"
      style={{
        background: "var(--b-orange-100)",
        color: "var(--b-orange-900)",
      }}
    >
      <p>{question.text}</p>
      <div className="flex gap-2">
        <button type="button" className="b-btn b-btn-primary" onClick={onYes}>
          {question.answer}
        </button>
        <button
          type="button"
          // biome-ignore lint/a11y/noAutofocus: the question takes the place of what was pressed
          autoFocus
          className="b-btn b-btn-secondary"
          onClick={onNo}
        >
          Leave it as it is
        </button>
      </div>
    </div>
  );
}

/** For people who may only look at who has it. */
function WhoToAsk({ file, onLeave }: { file: HqFile; onLeave: () => void }) {
  const { find, nameOf } = useNames();
  const openDm = useBolsterHqStore((s) => s.openDm);
  const owner = find(file.ownerId);
  return (
    <div
      className="flex items-center gap-3 p-3 rounded-(--b-radius)"
      style={{ border: "1px solid var(--b-line-card)" }}
    >
      <FaIcon
        name={file.everyone ? "users" : "lock"}
        className="w-4 h-4 shrink-0"
        style={{ color: "var(--b-pitch-600)" }}
      />
      <div className="flex-1 min-w-0 text-sm">
        <p className="font-medium" style={{ color: "var(--b-pitch)" }}>
          {everyoneMay(file.everyone)}
        </p>
        <p className="text-xs mt-0.5" style={{ color: "var(--b-pitch-600)" }}>
          {file.trashed
            ? "Take it out of the trash to change who it is for."
            : owner
              ? `Only ${nameOf(owner.id)} or an admin can change that.`
              : "Only an admin can change that."}
        </p>
      </div>
      {owner && !file.trashed && (
        <button
          type="button"
          className="b-btn b-btn-secondary shrink-0"
          onClick={() => {
            onLeave();
            openDm(`person:${owner.id}`);
          }}
        >
          Ask {owner.name.split(" ")[0]}
        </button>
      )}
    </div>
  );
}
