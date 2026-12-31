import type { CSSProperties } from "react";
import { cn } from "@/shared/lib/cn";
import {
  type FormatLifecycle,
  PLATFORM_BY_ID,
  type SocialAsset,
  type SocialFormat,
  type SocialHook,
  type SocialPlatformId,
  type SocialSlide,
  type SocialTopic,
} from "./types";

export function PlatformTile({
  platform,
  size = "md",
  className,
}: {
  platform: SocialPlatformId;
  size?: "xs" | "sm" | "md";
  className?: string;
}) {
  const meta = PLATFORM_BY_ID[platform] ?? PLATFORM_BY_ID.linkedin;
  const dims =
    size === "xs"
      ? "w-5 h-5 text-[9px] rounded-[4px]"
      : size === "sm"
        ? "w-6 h-6 text-[10px] rounded-(--b-radius-control)"
        : "w-7 h-7 text-[11px] rounded-(--b-radius-control)";
  return (
    <span
      title={meta.name}
      className={cn(
        "inline-flex items-center justify-center font-medium shrink-0 select-none tracking-tight",
        dims,
        className,
      )}
      style={{ background: meta.bg, color: meta.fg }}
    >
      {meta.code}
    </span>
  );
}

const LIFECYCLE_META: Record<
  FormatLifecycle,
  { label: string; style: CSSProperties }
> = {
  new: {
    label: "New",
    style: {
      background: "var(--b-blueprint-50)",
      color: "var(--b-blueprint)",
    },
  },
  rising: {
    label: "Rising",
    style: {
      background: "color-mix(in srgb, var(--b-success-ink) 14%, transparent)",
      color: "var(--b-success-ink)",
    },
  },
  peak: {
    label: "Peak",
    style: {
      background: "var(--b-cement-200)",
      color: "var(--b-pitch-700)",
    },
  },
  stale: {
    label: "Stale",
    style: {
      background: "var(--b-orange-100)",
      color: "var(--b-orange-900)",
    },
  },
  retired: {
    label: "Retired",
    style: {
      background: "var(--b-cement-200)",
      color: "var(--b-pitch-500)",
    },
  },
};

export function LifecyclePill({ lifecycle }: { lifecycle: FormatLifecycle }) {
  const meta = LIFECYCLE_META[lifecycle] ?? LIFECYCLE_META.peak;
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap"
      style={meta.style}
    >
      {meta.label}
    </span>
  );
}

export function AvatarCircle({
  initials,
  brand = false,
}: {
  initials: string;
  brand?: boolean;
}) {
  return (
    <span
      className="inline-flex items-center justify-center w-7 h-7 rounded-full text-[11px] font-medium shrink-0 select-none"
      style={
        brand
          ? { background: "var(--b-yellow)", color: "#111111" }
          : { background: "var(--b-cement-200)", color: "var(--b-pitch)" }
      }
    >
      {initials}
    </span>
  );
}

export function buildMixedDraft(input: {
  topic?: SocialTopic;
  hook?: SocialHook;
  format?: SocialFormat;
  personId: string;
  personName: string;
  platform: SocialPlatformId;
  structure: "single" | "thread" | "carousel";
  assetMode: "auto" | "shoot" | "none";
  domain: string;
  firstCommentOn: boolean;
}): {
  text: string;
  slides?: SocialSlide[];
  thread?: string[];
  asset: SocialAsset | null;
  firstComment: string;
} {
  const {
    topic,
    hook,
    format,
    personId,
    platform,
    structure,
    assetMode,
    domain,
    firstCommentOn,
  } = input;
  const hookLine =
    hook?.pattern ??
    "Most teams spend days on workflows that should settle in under a minute.";
  const topicAngle =
    topic?.angle ??
    "Real-world contractor estimating speed changes close rates.";
  const productTie = topic?.productTie ?? "60s interactive quotes";
  const formatName = format?.name ?? "Direct teardown";

  const firstComment = firstCommentOn
    ? `https://${domain}/demo?ref=${encodeURIComponent(personId)}`
    : "";

  let slides: SocialSlide[] | undefined;
  let thread: string[] | undefined;
  let text = "";

  if (structure === "carousel") {
    slides = [
      { title: topic?.title ?? "The old workflow", body: hookLine },
      { title: "Where deals stall", body: topicAngle },
      {
        title: productTie,
        body: "Live options, instant e-sign, deposit paid on site.",
      },
      {
        title: "See it live",
        body: firstCommentOn ? "Link in first comment." : `Try at ${domain}`,
      },
    ];
    text = `${hookLine}\n\n${topicAngle}\n\nSwipe through how ${productTie.toLowerCase()} fixes this in under a minute.`;
  } else if (structure === "thread") {
    thread = [
      `1/ ${hookLine}`,
      `2/ ${topicAngle}`,
      `3/ Shipping ${productTie} removed the 4-day follow-up loop completely.${firstCommentOn ? " Link below." : ""}`,
    ];
    text = thread[0];
  } else {
    text =
      platform === "x" || platform === "threads"
        ? `${hookLine}\n\n${topicAngle} (${productTie}).`
        : `${hookLine}\n\n${topicAngle}\n\nBuilt around ${productTie} using our ${formatName.toLowerCase()} format.`;
  }

  let asset: SocialAsset | null = null;
  if (assetMode === "auto") {
    asset =
      structure === "carousel"
        ? { mode: "auto", kind: "PDF Carousel · 4 slides" }
        : {
            mode: "auto",
            kind: `${formatName} · 4:5`,
            leftTitle: "Static PDF quote",
            leftStat: "4d wait",
            rightTitle: productTie,
            rightStat: "58s close",
          };
  } else if (assetMode === "shoot") {
    asset = {
      mode: "shoot",
      cue: `20s handheld clip showing ${productTie.toLowerCase()} on phone or tablet`,
      shotLength: "20s · 9:16",
      uploaded: false,
    };
  }

  return { text, slides, thread, asset, firstComment };
}
