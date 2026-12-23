import { type ReactNode, useState } from "react";
import { FaIcon } from "../../components/FaIcon";
import { HqDialog } from "../../components/HqDialog";
import {
  copyToClipboard,
  resolveControlPlaneBaseUrl,
} from "../../platform/bridge";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { ErrorText, INPUT_CLASS, Labelled } from "../../workflows/fields";
import { day, Muted, useAction } from "../parts";
import type { ProductsHome } from "../types";
import { productApi, useProducts } from "../useProducts";
import { addWeeks, mondayOf } from "./weeks";

/** For admins only, who are the ones the server lets make a key. */
export function SendNumbersButton({ handle }: { handle: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="b-btn b-btn-secondary"
      >
        <FaIcon name="plug" className="w-3.5 h-3.5" />
        Send numbers from Bolster
      </button>
      {open && (
        <SendNumbersDialog handle={handle} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

/* Everything the person who runs Bolster's server needs, in one place. HQ never fetches
   the numbers itself, so it needs no way into Bolster's database. */
function SendNumbersDialog({
  handle,
  onClose,
}: {
  handle: string;
  onClose: () => void;
}) {
  const configured = useBolsterHqStore((s) => s.controlPlaneUrl);
  const server =
    resolveControlPlaneBaseUrl(configured) || window.location.origin;
  const keys = useProducts((s) => s.home?.dataKeys) ?? [];
  return (
    <HqDialog
      title="Send numbers from Bolster"
      onClose={onClose}
      wide
      footer={
        <button
          type="button"
          onClick={onClose}
          className="b-btn b-btn-secondary"
        >
          Done
        </button>
      }
    >
      <div className="space-y-5 text-sm">
        <ol className="list-decimal pl-5 space-y-1">
          <li>
            Make a key here. It lets Bolster's server in, and nobody else.
          </li>
          <li>
            Give the key and the two addresses to whoever runs that server.
          </li>
          <li>
            The server sends last week's numbers each Monday, and each bug when
            someone reports it.
          </li>
        </ol>
        <NewKey />
        {keys.length > 0 && (
          <div>
            <h3 className="b-h text-sm mb-1">Keys</h3>
            <ul className="divide-y divide-(--b-line-card)">
              {keys.map((key) => (
                <KeyRow key={key.id} dataKey={key} />
              ))}
            </ul>
          </div>
        )}
        <Address
          title="Numbers, once a week"
          url={`${server}/api/v1/product-data/usage`}
          note="week is a Monday. Leave out what you do not count: HQ shows it as Not measured. persons is only for the list of who used it."
          example={{
            product: handle,
            week: addWeeks(mondayOf(new Date()), -1),
            people: 86,
            uses: 310,
            everyone: 412,
            firstTime: 9,
            started: 104,
            finished: 51,
            failed: 4,
            persons: [
              {
                id: "u1",
                name: "A person",
                company: "A company",
                uses: 14,
                recordingUrl: "https://...",
              },
            ],
          }}
        />
        <Address
          title="Bugs, as they are reported"
          url={`${server}/api/v1/product-data/bugs`}
          note="HQ picks the product from the page and the words."
          example={{
            id: "ticket-1",
            title: "...",
            text: "...",
            page: "/jobs/1/schedule",
            company: "A company",
            stopsWork: false,
          }}
        />
      </div>
    </HqDialog>
  );
}

function NewKey() {
  const [name, setName] = useState("Bolster's server");
  const [made, setMade] = useState("");
  const { busy, error, run } = useAction();
  if (made)
    return (
      <Box>
        <p className="font-medium" style={{ color: "var(--b-pitch)" }}>
          Your new key. Copy it now, it is not shown again.
        </p>
        <Copyable text={made} what="the key" />
      </Box>
    );
  return (
    <div className="space-y-2">
      <Labelled
        label="Name of the key"
        help="So that you know later which server uses it."
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={60}
          className={INPUT_CLASS}
        />
      </Labelled>
      <button
        type="button"
        disabled={busy || !name.trim()}
        onClick={() =>
          run(async () =>
            setMade((await productApi.createDataKey(name.trim())).key),
          )
        }
        className="b-btn b-btn-bolster"
      >
        Make a key
      </button>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

function KeyRow({ dataKey }: { dataKey: ProductsHome["dataKeys"][number] }) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <li className="py-2.5 space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div className="flex-1 min-w-40">
          <p className="font-medium" style={{ color: "var(--b-pitch)" }}>
            {dataKey.name}
          </p>
          <Muted className="block">
            Made {day(dataKey.createdAt)} ·{" "}
            {dataKey.lastUsedAt
              ? `last used ${day(dataKey.lastUsedAt)}`
              : "never used"}
          </Muted>
        </div>
        {!asking && (
          <button
            type="button"
            onClick={() => setAsking(true)}
            className="b-btn b-btn-ghost"
          >
            Remove
          </button>
        )}
      </div>
      {asking && (
        <div className="flex flex-wrap items-center gap-2">
          <Muted className="flex-1 min-w-40">
            A server that uses this key can send nothing more. Remove it?
          </Muted>
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => productApi.removeDataKey(dataKey.id))}
            className="b-btn b-btn-secondary"
            style={{ color: "var(--b-danger-ink)" }}
          >
            Remove the key
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setAsking(false)}
            className="b-btn b-btn-ghost"
          >
            Keep it
          </button>
        </div>
      )}
      <ErrorText>{error}</ErrorText>
    </li>
  );
}

function Address({
  title,
  url,
  note,
  example,
}: {
  title: string;
  url: string;
  note: string;
  example: unknown;
}) {
  return (
    <div className="space-y-2">
      <h3 className="b-h text-sm">{title}</h3>
      <Copyable text={url} what="the address" before="POST" />
      <Box>
        <pre
          className="text-xs overflow-x-auto b-scroll"
          style={{ fontFamily: "var(--b-font-mono)" }}
        >
          {`Authorization: Bearer <key>\n\n${JSON.stringify(example, null, 2)}`}
        </pre>
      </Box>
      <Muted className="block">{note}</Muted>
    </div>
  );
}

function Copyable({
  text,
  what,
  before,
}: {
  text: string;
  what: string;
  before?: string;
}) {
  const [said, setSaid] = useState("Copy");
  return (
    <div className="flex items-center gap-2">
      <code
        className="flex-1 min-w-0 text-xs break-all"
        style={{ fontFamily: "var(--b-font-mono)", color: "var(--b-pitch)" }}
      >
        {before && `${before} `}
        {text}
      </code>
      <button
        type="button"
        onClick={async () =>
          setSaid((await copyToClipboard(text)) ? "Copied" : "Could not copy")
        }
        aria-label={`${said} ${what}`}
        className="b-btn b-btn-secondary"
      >
        <FaIcon name="copy" className="w-3.5 h-3.5" />
        <span aria-live="polite">{said}</span>
      </button>
    </div>
  );
}

const Box = ({ children }: { children: ReactNode }) => (
  <div
    className="rounded-(--b-radius) p-3 space-y-2"
    style={{
      background: "var(--b-page)",
      border: "1px solid var(--b-line-card)",
    }}
  >
    {children}
  </div>
);
