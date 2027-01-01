import { type ReactNode, useState } from "react";
import { Badge, Btn, Choose, Input, Textarea } from "../../ui";
import { marketingApi } from "../api";
import { counted } from "../format";
import { Field, FormDialog, PlatformDot, QUIET, STRONG } from "../parts";
import {
  AD_PLATFORMS,
  type AdPlatformId,
  type BuyerObjection,
  type CompetitorSwipe,
  type MarketingHub,
} from "../types";
import { ExtensionDialog } from "./ExtensionDialog";

const PLATFORMS = AD_PLATFORMS.map((p) => ({ value: p.id, label: p.label }));

/** What new ads come from: ads of others that somebody kept, and what buyers say. */
export function Ideas({
  hub,
  onMade,
}: {
  hub: MarketingHub;
  /** A brief was made of one. */
  onMade: (creativeId: string) => void;
}) {
  const [url, setUrl] = useState("");
  const [dialog, setDialog] = useState<"ad" | "quote" | "extension" | null>(
    null,
  );
  const close = () => setDialog(null);
  return (
    <div className="flex-1 overflow-y-auto b-scroll p-4 sm:p-6 space-y-4">
      <form
        className="b-card p-3 flex flex-wrap items-center gap-2"
        onSubmit={(e) => e.preventDefault()}
      >
        <div className="flex-1 min-w-56">
          <Input
            type="url"
            aria-label="Address of an ad"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Paste the address of an ad"
          />
        </div>
        <Btn
          type="submit"
          severity="bolster"
          disabled={!url.trim()}
          action={async () => {
            if (await marketingApi.importSwipe(hub.id, url.trim())) setUrl("");
          }}
        >
          Keep it
        </Btn>
        <Btn icon="plug" onClick={() => setDialog("extension")}>
          Chrome extension
        </Btn>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Column
          title={`Ads of others (${hub.swipes.length})`}
          className="lg:col-span-7"
          onAdd={() => setDialog("ad")}
          add="Write one down"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {hub.swipes.map((s) => (
              <Swipe key={s.id} hub={hub} swipe={s} onMade={onMade} />
            ))}
          </div>
        </Column>
        <Column
          title={`What buyers say (${hub.objections.length})`}
          className="lg:col-span-5"
          onAdd={() => setDialog("quote")}
          add="Add a quote"
        >
          <div className="space-y-2">
            {hub.objections.map((o) => (
              <Quote key={o.id} hub={hub} objection={o} onMade={onMade} />
            ))}
          </div>
        </Column>
      </div>

      {dialog === "ad" && <SwipeDialog hub={hub} onClose={close} />}
      {dialog === "quote" && <QuoteDialog hub={hub} onClose={close} />}
      {dialog === "extension" && <ExtensionDialog hub={hub} onClose={close} />}
    </div>
  );
}

const Column = ({
  title,
  className,
  onAdd,
  add,
  children,
}: {
  title: string;
  className: string;
  onAdd: () => void;
  add: string;
  children: ReactNode;
}) => (
  <section aria-label={title} className={`${className} space-y-2.5`}>
    <div className="flex items-center justify-between gap-2 px-1">
      <h2 className="text-sm font-medium" style={STRONG}>
        {title}
      </h2>
      <Btn size="xs" icon="plus" onClick={onAdd}>
        {add}
      </Btn>
    </div>
    {children}
  </section>
);

/** The same two buttons for everything that a brief can be made of. */
const IdeaButtons = ({
  name,
  makeBrief,
  onMade,
  onDelete,
}: {
  name: string;
  makeBrief: () => ReturnType<typeof marketingApi.swipeToBrief>;
  onMade: (creativeId: string) => void;
  onDelete: () => Promise<unknown>;
}) => (
  <span className="flex items-center gap-1 shrink-0">
    <Btn
      size="xs"
      aria-label={`Make a brief of ${name}`}
      action={async () => {
        const made = await makeBrief();
        if (made) onMade(made.creative.id);
      }}
    >
      Make a brief
    </Btn>
    <Btn
      size="xs"
      square
      icon="trash"
      aria-label={`Delete ${name}`}
      action={onDelete}
    />
  </span>
);

function Swipe({
  hub,
  swipe: s,
  onMade,
}: {
  hub: MarketingHub;
  swipe: CompetitorSwipe;
  onMade: (creativeId: string) => void;
}) {
  return (
    <article className="b-card p-3 space-y-2 flex flex-col">
      {s.thumbnail && (
        <img
          src={s.thumbnail}
          alt=""
          // The site of a competitor does not need to know who looks at its ad.
          referrerPolicy="no-referrer"
          loading="lazy"
          className="w-full h-24 object-cover rounded-(--b-radius-control)"
        />
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 min-w-0">
          <PlatformDot id={s.platform} />
          <span className="text-xs font-medium truncate" style={STRONG}>
            {s.brand}
          </span>
        </span>
        {s.daysActive ? (
          <Badge tone={s.daysActive >= 45 ? "success" : "plain"}>
            Runs {s.daysActive} days
          </Badge>
        ) : null}
      </div>
      {s.hookText && (
        <p className="text-xs font-medium line-clamp-3" style={STRONG}>
          “{s.hookText}”
        </p>
      )}
      {(s.angle || s.notes) && (
        <p className="text-[11px] line-clamp-2" style={QUIET}>
          {[s.angle, s.notes].filter(Boolean).join(" · ")}
        </p>
      )}
      <div className="flex items-center justify-between gap-2 pt-1 mt-auto">
        {s.url ? (
          <a
            href={s.url}
            target="_blank"
            rel="noreferrer"
            className="text-[11px] hover:underline"
            style={{ color: "var(--b-blueprint-400)" }}
          >
            Open
          </a>
        ) : (
          <span />
        )}
        <IdeaButtons
          name={`the ad of ${s.brand}`}
          makeBrief={() => marketingApi.swipeToBrief(hub.id, s.id)}
          onMade={onMade}
          onDelete={() => marketingApi.deleteSwipe(hub.id, s.id)}
        />
      </div>
    </article>
  );
}

const Quote = ({
  hub,
  objection: o,
  onMade,
}: {
  hub: MarketingHub;
  objection: BuyerObjection;
  onMade: (creativeId: string) => void;
}) => (
  <article className="b-card p-3 flex items-center justify-between gap-2.5">
    <div className="min-w-0 space-y-1">
      <div className="flex items-center gap-1.5">
        <Badge tone="warn">{o.bucket}</Badge>
        <span className="text-[11px] tabular-nums" style={QUIET}>
          {o.frequency > 1 && `${o.frequency} times · `}
          {o.source}
          {o.briefCount > 0 && ` · ${counted(o.briefCount, "brief")}`}
        </span>
      </div>
      <p className="text-xs font-medium" style={STRONG}>
        “{o.quote}”
      </p>
    </div>
    <IdeaButtons
      name={`"${o.quote.slice(0, 40)}"`}
      makeBrief={() => marketingApi.objectionToBrief(hub.id, o.id)}
      onMade={onMade}
      onDelete={() => marketingApi.deleteObjection(hub.id, o.id)}
    />
  </article>
);

function SwipeDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const [brand, setBrand] = useState("");
  const [platform, setPlatform] = useState<AdPlatformId>("meta");
  const [hookText, setHookText] = useState("");
  const [angle, setAngle] = useState("");
  const [notes, setNotes] = useState("");
  return (
    <FormDialog
      title="Write down an ad"
      action="Keep it"
      disabled={!brand.trim() || !hookText.trim()}
      onDo={() =>
        marketingApi.addSwipe(hub.id, {
          brand,
          platform,
          hookText,
          angle,
          notes,
        })
      }
      onClose={onClose}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <Field
          label="Whose ad"
          value={brand}
          onChange={(e) => setBrand(e.target.value)}
        />
        <Choose
          label="Seen on"
          value={platform}
          onChange={(v) => setPlatform(v ?? "meta")}
          options={PLATFORMS}
        />
      </div>
      <Field
        label="How it begins"
        value={hookText}
        onChange={(e) => setHookText(e.target.value)}
      />
      <Field
        label="Angle"
        value={angle}
        onChange={(e) => setAngle(e.target.value)}
      />
      <Textarea
        label="Notes"
        rows={2}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />
    </FormDialog>
  );
}

function QuoteDialog({
  hub,
  onClose,
}: {
  hub: MarketingHub;
  onClose: () => void;
}) {
  const [quote, setQuote] = useState("");
  const [bucket, setBucket] = useState("");
  const [source, setSource] = useState("");
  return (
    <FormDialog
      title="Add a quote"
      action="Add"
      disabled={!quote.trim()}
      onDo={() => marketingApi.addObjection(hub.id, { quote, bucket, source })}
      onClose={onClose}
    >
      <Textarea
        label="What they said, in their words"
        rows={3}
        value={quote}
        onChange={(e) => setQuote(e.target.value)}
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <Field
          label="What it is about"
          value={bucket}
          onChange={(e) => setBucket(e.target.value)}
          placeholder="Price"
        />
        <Field
          label="Where it is from"
          value={source}
          onChange={(e) => setSource(e.target.value)}
          placeholder="Sales calls"
        />
      </div>
    </FormDialog>
  );
}
