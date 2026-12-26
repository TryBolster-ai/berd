import { useEffect, useState } from "react";
import { ConnectionSelect } from "../../apps/ConnectionSelect";
import { bestOf, openApp, useConnections } from "../../apps/useApps";
import { FaIcon } from "../../components/FaIcon";
import { HqDialog } from "../../components/HqDialog";
import {
  ErrorText,
  errorMessage,
  INPUT_CLASS,
  Labelled,
} from "../../workflows/fields";
import { Muted, useAction } from "../parts";
import type { Product, ProductRepo } from "../types";
import { productApi } from "../useProducts";
import { Button, Choices } from "./pieces";

interface GithubRepo {
  name: string;
  defaultBranch: string;
  private: boolean;
}

const ACCESS: { id: ProductRepo["access"]; name: string; help: string }[] = [
  {
    id: "change",
    name: "Reads and changes",
    help: "It opens pull requests here. A person merges them.",
  },
  {
    id: "read",
    name: "Reads only",
    help: "It looks. A person builds the changes here.",
  },
];

/** Gives a product a repo, or changes what it may do in one it has. Another repo is
    added next to it and never swapped in, because the branches and folders of the old one
    would be wrong for it. */
export function RepoDialog({
  product,
  repo,
  onClose,
}: {
  product: Product;
  repo?: ProductRepo;
  onClose: () => void;
}) {
  const github = useConnections("github");
  // A connection that was removed since then is replaced by one that works. One that only
  // needs attention stays, because repairing it repairs the repo.
  const [connectionId, setConnectionId] = useState(
    github.find((c) => c.id === repo?.connectionId)?.id ??
      bestOf(github)?.id ??
      repo?.connectionId ??
      "",
  );
  const [name, setName] = useState(repo?.repo ?? "");
  const [access, setAccess] = useState(repo?.access ?? "change");
  const [baseBranch, setBaseBranch] = useState(repo?.baseBranch ?? "");
  const [liveBranch, setLiveBranch] = useState(repo?.liveBranch ?? "");
  const [folders, setFolders] = useState(repo?.folders.join("\n") ?? "");
  const [note, setNote] = useState(repo?.note ?? "");
  const [removing, setRemoving] = useState(false);
  const { busy, error, run } = useAction();

  const pick = (picked: GithubRepo) => {
    setName(picked.name);
    setBaseBranch(picked.defaultBranch);
    setLiveBranch(picked.defaultBranch);
  };
  const save = () =>
    run(async () => {
      const wanted = {
        connectionId,
        repo: name,
        access,
        baseBranch: baseBranch.trim(),
        liveBranch: liveBranch.trim(),
        folders: folders
          .split("\n")
          .map((f) => f.trim())
          .filter(Boolean),
        note: note.trim(),
      };
      if (repo) await productApi.updateRepo(product.id, repo.id, wanted);
      else await productApi.addRepo(product.id, wanted);
      onClose();
    });
  const remove = (repoId: string) =>
    run(async () => {
      await productApi.removeRepo(product.id, repoId);
      onClose();
    });

  return (
    <HqDialog
      title={repo ? repo.repo : "Add a repo"}
      onClose={onClose}
      footer={
        <>
          {repo && (
            <Button
              kind="quiet"
              disabled={busy}
              onClick={() => (removing ? remove(repo.id) : setRemoving(true))}
              onBlur={() => setRemoving(false)}
              className="mr-auto -ml-3"
            >
              {removing ? "It stops reading it. Remove?" : "Remove"}
            </Button>
          )}
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button
            kind="main"
            disabled={busy || !name || !baseBranch.trim() || !liveBranch.trim()}
            onClick={save}
          >
            {repo ? "Save" : "Add repo"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <ConnectionSelect
          appId="github"
          label="GitHub connection"
          value={connectionId}
          onChange={(id) => {
            setConnectionId(id);
            // The next one may not see the repo that was picked with this one.
            if (!repo) setName("");
          }}
        />
        {!repo && (
          <RepoPicker
            connectionId={connectionId}
            taken={product.repos.map((r) => r.repo)}
            picked={name}
            onPick={pick}
          />
        )}
        <Choices
          label="What it may do"
          choices={ACCESS}
          value={access}
          onChange={setAccess}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Labelled
            label="Branch it works from"
            help="Its pull requests go here."
          >
            <input
              value={baseBranch}
              onChange={(e) => setBaseBranch(e.target.value)}
              className={INPUT_CLASS}
            />
          </Labelled>
          <Labelled
            label="Branch customers have"
            help="A change here counts as released."
          >
            <input
              value={liveBranch}
              onChange={(e) => setLiveBranch(e.target.value)}
              className={INPUT_CLASS}
            />
          </Labelled>
        </div>
        <Labelled
          label="Folders that belong to this product"
          optional
          help="One on each line. Leave it empty for the whole repo."
        >
          <textarea
            rows={3}
            value={folders}
            onChange={(e) => setFolders(e.target.value)}
            className={INPUT_CLASS}
          />
        </Labelled>
        <Labelled label="What is in it" optional>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={INPUT_CLASS}
          />
        </Labelled>
        <ErrorText>{error}</ErrorText>
      </div>
    </HqDialog>
  );
}

/** Every repo a connection can see, without the ones the product already has. The list
    is read when it opens and kept nowhere, so a repo made a minute ago is in it. */
function RepoPicker({
  connectionId,
  taken,
  picked,
  onPick,
}: {
  connectionId: string;
  taken: string[];
  picked: string;
  onPick: (repo: GithubRepo) => void;
}) {
  const [repos, setRepos] = useState<GithubRepo[] | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => {
    let gone = false;
    setRepos(null);
    setError("");
    productApi
      .githubRepos(connectionId)
      .then((found) => !gone && setRepos(found.repos))
      .catch((err) => !gone && setError(errorMessage(err)));
    return () => {
      gone = true;
    };
  }, [connectionId]);

  const free = repos?.filter((r) => !taken.includes(r.name)) ?? [];
  const wanted = search.trim().toLowerCase();
  // The picked one stays in sight, or the search could hide what is about to be added.
  const shown = free.filter(
    (r) => r.name === picked || r.name.toLowerCase().includes(wanted),
  );
  const nothing = !repos
    ? "Loading…"
    : free.length === 0
      ? `This connection sees no ${taken.length ? "other repos" : "repos"}.`
      : shown.length === 0
        ? "No repo has that in its name."
        : "";

  return (
    <fieldset className="space-y-1.5 min-w-0">
      <legend
        className="text-sm font-medium mb-1.5"
        style={{ color: "var(--b-pitch)" }}
      >
        Repo
      </legend>
      {error ? (
        <ErrorText>{error}</ErrorText>
      ) : (
        <>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Find a repo"
            placeholder="Find a repo"
            data-start-here
            className={INPUT_CLASS}
          />
          <div
            className="max-h-44 overflow-y-auto b-scroll rounded-(--b-radius) py-1"
            style={{ border: "1px solid var(--b-line-card)" }}
          >
            {nothing && <Muted className="block px-3 py-2">{nothing}</Muted>}
            {shown.map((r) => (
              <label
                key={r.name}
                className="flex items-center gap-2.5 px-3 py-1.5 text-sm cursor-pointer b-hover-btn"
              >
                <input
                  type="radio"
                  name="repo"
                  checked={r.name === picked}
                  onChange={() => onPick(r)}
                  className="w-4 h-4 shrink-0"
                  style={{ accentColor: "var(--b-check)" }}
                />
                <span className="truncate">{r.name}</span>
                {r.private && (
                  <FaIcon
                    name="lock"
                    className="w-3 h-3 shrink-0 ml-auto"
                    style={{ color: "var(--b-pitch-500)" }}
                  />
                )}
              </label>
            ))}
          </div>
          {repos && repos.length > 0 && !repos.some((r) => r.private) && (
            <div
              className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-(--b-radius) px-3 py-2 text-xs"
              style={{
                background: "var(--b-cement-100)",
                border: "1px solid var(--b-line-card)",
                color: "var(--b-pitch-600)",
              }}
            >
              <span>
                Only public repos are showing — this GitHub token doesn’t
                include private organization repos yet.
              </span>
              <button
                type="button"
                onClick={() => openApp("github")}
                className="b-btn b-btn-secondary text-xs"
              >
                Update GitHub access
              </button>
            </div>
          )}
        </>
      )}
    </fieldset>
  );
}
