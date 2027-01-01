import type { AdCreative, CreativeStage } from "./types";

export const STAGES: { value: CreativeStage; label: string }[] = [
  { value: "brief", label: "Brief" },
  { value: "script", label: "Script" },
  { value: "produce", label: "Produce" },
  { value: "edit", label: "Edit" },
  { value: "qa", label: "Check" },
  { value: "live", label: "Live" },
  { value: "winner", label: "Winner" },
  { value: "killed", label: "Killed" },
];
export const stageLabel = (stage: CreativeStage) =>
  STAGES.find((s) => s.value === stage)?.label ?? stage;

export const FORMATS = [
  "UGC Video",
  "Founder Talking Head",
  "Product Demo",
  "Static Carousel",
  "Search RSA",
  "Sponsored Post",
].map((name) => ({ value: name, label: name }));

export const RATIOS = ["9:16", "4:5", "1:1", "16:9"] as const;

/** Few stop for it, but those who do stay: it needs another opening, not another film. */
export const isHiddenGem = ({ stage, metrics: m }: AdCreative) =>
  stage === "live" && m.hookRate > 0 && m.hookRate < 25 && m.holdRate >= 42;

/** The same people have seen it too often. */
export const isWornOut = ({ stage, metrics: m }: AdCreative) =>
  stage === "live" && m.frequency >= 3.2;

/** It had its chance and costs more than it brings in. */
export const losesMoney = ({ stage, metrics: m }: AdCreative) =>
  stage === "live" && m.spendUsd >= 300 && m.roas < 1.5;

/** How many ads a cut makes: each opening in each shape. */
export const adsIn = ({
  hooks,
  ratios,
}: Pick<AdCreative, "hooks" | "ratios">) =>
  Math.max(1, hooks.length) * Math.max(1, ratios.length);
