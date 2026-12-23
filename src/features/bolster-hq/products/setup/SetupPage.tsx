import type { ReactNode } from "react";
import { FaIcon } from "../../components/FaIcon";
import { useMay } from "../../lib/permissions";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { ErrorText } from "../../workflows/fields";
import {
  day,
  Muted,
  Pill,
  plural,
  Section,
  useAction,
  usePersonName,
} from "../parts";
import { ProductTabs } from "../ProductTabs";
import type { PmMessage, ProductDetail } from "../types";
import {
  openAllProducts,
  openProduct,
  productApi,
  useProducts,
} from "../useProducts";
import { BaselineStep } from "./BaselineStep";
import { BusyLine, Button, useWhoDecides } from "./pieces";
import { CountStep, NorthStarStep, ReposStep } from "./SetupSteps";

/** Where a product opens until its product manager is on. Before anyone starts it says
    what a product manager does. After that it is four steps in one order. */
export function SetupPage({ detail }: { detail: ProductDetail }) {
  return (
    <div className="h-full flex flex-col">
      <SetupHeader detail={detail} />
      <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-5 space-y-4">
        <NeedsAi />
        {detail.product.stage === "off" ? (
          <BeforeSetup detail={detail} />
        ) : (
          <div className="grid gap-4 items-start lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_327px]">
            <Steps detail={detail} />
            <div className="space-y-4 min-w-0">
              <WhatIsLeft detail={detail} />
              <Fact title="Until then">
                It changes nothing else and suggests nothing.
              </Fact>
              <Fact title="The first 4 weeks">
                Once customers have the count, the first 4 weeks become the
                starting numbers. After that, each change is compared with the
                weeks before it.
              </Fact>
              <Fact title="Not set in stone">
                You can change the north star or the repos later. The old number
                is kept, so nothing is lost.
              </Fact>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SetupHeader({ detail }: { detail: ProductDetail }) {
  const { product, setup, busy, messages } = detail;
  const nameOf = usePersonName();
  const off = product.stage === "off";
  const started = product.setupAt
    ? `Started ${dayName(product.setupAt)} by ${nameOf(product.setupBy)} · it`
    : "It";
  return (
    <header
      className="px-5 pt-3 pb-2.5 shrink-0"
      style={{
        background: "var(--b-white)",
        borderBottom: "1px solid var(--b-line-card)",
      }}
    >
      <button
        type="button"
        onClick={openAllProducts}
        className="flex items-center gap-2 py-1 text-xs"
        style={{ color: "var(--b-pitch-600)" }}
      >
        <FaIcon name="arrowLeft" className="w-3 h-3" />
        All products
      </button>
      <div className="flex items-start gap-3 mt-1">
        <div className="flex-1 min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h1 className="b-h text-xl break-words min-w-0">
              Set up a product manager for {product.name}
            </h1>
            {!off && setup.left.length > 0 && (
              <Pill tone="you">{plural(setup.left.length, "thing")} left</Pill>
            )}
          </div>
          <Muted className="block">
            {started} will be called @{product.handle}
          </Muted>
          {busy ? (
            <BusyLine>{busy}</BusyLine>
          ) : (
            <ErrorText>{lastProblem(messages)}</ErrorText>
          )}
        </div>
        {/* The settings are open before it is on, because a product nobody set up is
            removed there. */}
        <button
          type="button"
          onClick={() => openProduct(product.id, { settings: true })}
          aria-label="Settings for this product"
          title="Settings for this product"
          className="b-btn b-btn-secondary"
          style={{ width: 32, padding: 0 }}
        >
          <FaIcon name="settings" className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="mt-2">
        <ProductTabs product={product} tab="setup" />
      </div>
    </header>
  );
}

/** Reading the code happens after the button was pressed, so what went wrong comes as a
    message in the chat, where nobody who pressed it here would look. */
function lastProblem(messages: PmMessage[]) {
  const last = messages.at(-1);
  return last?.failed && !last.authorId ? last.text : "";
}

const dayName = (iso: string) =>
  new Date(iso).toDateString() === new Date().toDateString()
    ? "today"
    : day(iso);

function NeedsAi() {
  const missing = useProducts((s) => s.home?.aiConnected === false);
  const mayAdd = useMay("admin");
  const openSettings = useBolsterHqStore((s) => s.openSettings);
  if (!missing) return null;
  return (
    <div
      className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 rounded-(--b-radius) text-sm"
      style={{
        background: "var(--b-orange-100)",
        color: "var(--b-orange-900)",
      }}
    >
      <p className="flex-1 min-w-60">
        A product manager needs an AI provider. An admin adds its key in
        Settings, under Vault & credentials.
      </p>
      {mayAdd && (
        <Button onClick={() => openSettings("vault")}>Add a key</Button>
      )}
    </div>
  );
}

function BeforeSetup({ detail }: { detail: ProductDetail }) {
  const { product } = detail;
  const { busy, error, run } = useAction();
  const who = useWhoDecides(product);
  return (
    <Section title="What a product manager does" className="max-w-2xl">
      <ul className="space-y-1.5 text-sm">
        <li>It reads the code and writes down what the product does today.</li>
        <li>
          It sorts bugs, writes plans and builds the changes you say yes to.
        </li>
        <li>It counts how people use the product. A person always merges.</li>
      </ul>
      {product.mayDecide ? (
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Button
            kind="main"
            disabled={busy}
            onClick={() => run(() => productApi.startSetup(product.id))}
          >
            Set up
          </Button>
          <Muted>Four steps. You can stop and go on another day.</Muted>
        </div>
      ) : (
        <Muted className="block">Ask {who} to set it up.</Muted>
      )}
      <ErrorText>{error}</ErrorText>
    </Section>
  );
}

function Steps({ detail }: { detail: ProductDetail }) {
  const { setup } = detail;
  const counted = setup.count === "done";
  const written = setup.baseline === "done";
  // Merging the count can take a day. What exists today can be written down meanwhile.
  const mayWrite =
    counted || setup.count === "ready" || setup.baseline !== "todo";
  // Only the first step that is not done has the main button.
  const first = [setup.repos, setup.northStar, counted, written].indexOf(false);
  return (
    <div className="space-y-4 min-w-0">
      <ReposStep detail={detail} done={setup.repos} main={first === 0} />
      <NorthStarStep
        detail={detail}
        done={setup.northStar}
        waitsFor={setup.repos ? undefined : 1}
        main={first === 1}
      />
      <CountStep
        detail={detail}
        done={counted}
        waitsFor={setup.northStar ? undefined : 2}
        main={first === 2}
      />
      <BaselineStep
        detail={detail}
        done={written}
        waitsFor={mayWrite ? undefined : 3}
        main={first === 3}
      />
    </div>
  );
}

function WhatIsLeft({ detail }: { detail: ProductDetail }) {
  const { product, setup } = detail;
  const { busy, error, run } = useAction();
  const who = useWhoDecides(product);
  const ready = setup.left.length === 0;
  return (
    <Section title="What is left">
      {ready ? (
        <p className="text-sm">Nothing. You can turn it on.</p>
      ) : (
        <ul className="space-y-3">
          {setup.left.map((thing) => (
            <li key={thing} className="flex items-start gap-2.5 text-sm">
              <span
                aria-hidden
                className="w-4 h-4 mt-0.5 rounded-full shrink-0"
                style={{ border: "1px solid var(--b-line-input)" }}
              />
              <span className="font-medium" style={{ color: "var(--b-pitch)" }}>
                {thing}
              </span>
            </li>
          ))}
        </ul>
      )}
      {product.mayDecide ? (
        <Button
          kind={ready ? "main" : "second"}
          disabled={!ready || busy}
          onClick={() => run(() => productApi.finishSetup(product.id))}
          className="w-full"
        >
          Turn on @{product.handle}
        </Button>
      ) : (
        <Muted className="block">Only {who} can turn it on.</Muted>
      )}
      <ErrorText>{error}</ErrorText>
    </Section>
  );
}

function Fact({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Section title={title} className="space-y-2">
      <p className="text-sm">{children}</p>
    </Section>
  );
}
