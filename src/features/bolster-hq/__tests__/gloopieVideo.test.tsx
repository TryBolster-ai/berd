import { existsSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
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

it("stands still without a play button until the video really plays", () => {
  const shown = (el: Element | null) => !el?.classList.contains("opacity-0");
  const { container, rerender } = render(
    <GloopieVideo gloopieId="gloopies-sam" label="Sam" />,
  );
  const picture = screen.getByRole("img", { name: "Sam" });
  const video = () => container.querySelector("video") as HTMLVideoElement;
  // A Mac in Low Power Mode never gets further than this.
  expect([shown(picture), shown(video())]).toEqual([true, false]);

  fireEvent.playing(video());
  expect([shown(picture), shown(video())]).toEqual([false, true]);
  fireEvent.pause(video());
  expect([shown(picture), shown(video())]).toEqual([true, false]);

  fireEvent.playing(video());
  rerender(<GloopieVideo gloopieId="gloopies-theo" label="Theo" />);
  expect([shown(picture), shown(video())]).toEqual([true, false]);
});
