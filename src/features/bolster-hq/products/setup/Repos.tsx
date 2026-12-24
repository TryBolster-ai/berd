import { useState } from "react";
import { cn } from "@/shared/lib/cn";
import { useProblem } from "../../apps/needs";
import { useConnections } from "../../apps/useApps";
import { FaIcon } from "../../components/FaIcon";
import { Muted, Pill } from "../parts";
import type { Product, ProductRepo } from "../types";
import { Button, EditButton } from "./pieces";
import { RepoDialog } from "./RepoDialog";

/** The repos of a product, for its setup and its settings. `wide` puts the note next to
    the name instead of under it. */
export function RepoList({
  product,
  wide = false,
}: {
  product: Product;
  wide?: boolean;
}) {
  return (
    <div>
      {product.repos.map((repo) => (
        <RepoRow key={repo.id} product={product} repo={repo} wide={wide} />
      ))}
      {product.repos.length === 0 && (
        <p className="text-sm">
          {product.mayDecide
            ? "No repos yet. Add the one its code is in."
            : "No repos yet."}
        </p>
      )}
    </div>
  );
}

/* A repo keeps the connection it was picked with. When GitHub is disconnected and connected
   again, that is a new one, so the repo has to say itself that its own is gone. */
const PROBLEMS = {
  gone: "Its GitHub connection is gone. Choose another one.",
  broken: "Its GitHub connection needs attention.",
};

function RepoRow({
  product,
  repo,
  wide,
}: {
  product: Product;
  repo: ProductRepo;
  wide: boolean;
}) {
  const [open, setOpen] = useState(false);
  const problem = useProblem("github", repo.connectionId);
  // Without the owner, which is the same for every repo of a company.
  const name = repo.repo.split("/").pop() ?? repo.repo;
  return (
    <div
      className="flex items-center gap-3 py-2.5"
      style={{ borderTop: "1px solid var(--b-line-card)" }}
    >
      {wide && (
        <FaIcon
          name="pullRequest"
          className="w-3.5 h-3.5 shrink-0"
          style={{ color: "var(--b-pitch-600)" }}
        />
      )}
      <div className="flex-1 min-w-0 flex flex-wrap items-center gap-x-4 gap-y-1">
        <div
          className={cn(
            "flex-1 min-w-32 break-words",
            wide && "sm:flex sm:items-baseline sm:gap-5",
          )}
        >
          <span
            title={repo.repo}
            className={cn("block text-sm font-medium", wide && "sm:min-w-12")}
            style={{ color: "var(--b-pitch)" }}
          >
            {name}
          </span>
          <Muted className="block min-w-0">{repo.note || repo.repo}</Muted>
          {problem && (
            <span
              className="block text-xs"
              style={{ color: "var(--b-danger-ink)" }}
            >
              {PROBLEMS[problem]}
            </span>
          )}
        </div>
        <Pill tone={repo.access === "change" ? "info" : "plain"}>
          {repo.access === "change" ? "Reads and changes" : "Reads only"}
        </Pill>
      </div>
      {product.mayDecide && (
        <EditButton label={`Change ${name}`} onClick={() => setOpen(true)} />
      )}
      {open && (
        <RepoDialog
          product={product}
          repo={repo}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

/** Nothing without a GitHub connection, because there would be no repo to pick. The top of
    the page then asks for one. */
export function AddRepo({
  product,
  main = false,
}: {
  product: Product;
  main?: boolean;
}) {
  const connected = useConnections("github").length > 0;
  const [open, setOpen] = useState(false);
  if (!connected || !product.mayDecide) return null;
  return (
    <>
      <Button
        kind={main ? "main" : "second"}
        icon="plus"
        onClick={() => setOpen(true)}
      >
        Add a repo
      </Button>
      {open && <RepoDialog product={product} onClose={() => setOpen(false)} />}
    </>
  );
}
