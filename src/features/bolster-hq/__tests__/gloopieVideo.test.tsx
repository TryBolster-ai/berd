import { existsSync } from "node:fs";
import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import {
  HUMAN_GLOOPIE_OPTIONS,
  resolveAgentGloopieId,
} from "../components/DollArtwork";
import { GloopieVideo } from "../components/GloopieVideo";
import type { HqAgent } from "../types";

const AGENTS =
  "coder security designer marketing ads-optimizer ceo coo finance hr someone-new";
const everyone = [
  ...HUMAN_GLOOPIE_OPTIONS.map((o) => o.id),
  ...AGENTS.split(" ").map((id) => resolveAgentGloopieId({ id } as HqAgent)),
];

it.each(everyone)("%s is see-through in the Mac app too", (gloopieId) => {
  const { container } = render(
    <GloopieVideo gloopieId={gloopieId} className="" />,
  );
  const sources = [...container.querySelectorAll("source")];
  // WebKit takes the first that it can play, and it can play both.
  expect(sources.map((s) => s.type)).toEqual([
    'video/quicktime; codecs="hvc1"',
    "video/webm",
  ]);
  for (const { src } of sources)
    expect(existsSync(`public${new URL(src).pathname}`), src).toBe(true);
});
