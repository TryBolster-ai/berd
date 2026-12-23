import { useState } from "react";
import { cn } from "@/shared/lib/cn";
import { FaIcon } from "../../components/FaIcon";
import { useMay } from "../../lib/permissions";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { Muted, Pill } from "../parts";
import type { Product, ProductRepo } from "../types";
import { useProducts } from "../useProducts";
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
  const connected = useProducts((s) => s.home?.github.length !== 0);
  return (
    <div>
      {product.repos.map((repo) => (
        <RepoRow key={repo.id} product={product} repo={repo} wide={wide} />
      ))}
      {!connected ? (
        <NoGithub />
      ) : (
        product.repos.length === 0 && (
          <p className="text-sm">
            {product.mayDecide
              ? "No repos yet. Add the one its code is in."
              : "No repos yet."}
          </p>
        )
      )}
    </div>
  );
}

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

/** Nothing without a GitHub connection, because there would be no repo to pick. The list
    of repos then says who can connect one. */
export function AddRepo({
  product,
  main = false,
}: {
  product: Product;
  main?: boolean;
}) {
  const connected = useProducts((s) => Boolean(s.home?.github.length));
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

function NoGithub() {
  const mayConnect = useMay("admin");
  const openSettings = useBolsterHqStore((s) => s.openSettings);
  return (
    <div className="space-y-3 pt-1 text-sm">
      <p>
        HQ is not connected to GitHub. An admin connects it in Settings, under
        Integrations.
      </p>
      <Muted className="block">
        Its token needs to read and write Contents and Pull requests, and read
        Issues, Actions and Commit statuses.
      </Muted>
      {mayConnect && (
        <Button onClick={() => openSettings("integrations")}>
          Open integrations
        </Button>
      )}
    </div>
  );
}
