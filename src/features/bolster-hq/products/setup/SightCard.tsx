import type { ReactNode } from "react";
import { useApps, useConnections, works } from "../../apps/useApps";
import { listed } from "../../lib/words";
import { Pill, plural, Section } from "../parts";
import type { ProductDetail } from "../types";
import { Row } from "./pieces";

/** Where its numbers and its bugs come from. Each line follows from what has really
    arrived, not from what somebody turned on, so "On" means that it works. */
export function SightCard({ detail }: { detail: ProductDetail }) {
  const loaded = useApps((s) => s.loaded);
  const accounts = useConnections("github");
  const bolsterSends = useConnections("bolster").some((c) => c.usedAt);
  if (!loaded) return null;
  const { usage, repos } = detail.product;
  const unread = repos.filter(
    (r) => !works(accounts.find((c) => c.id === r.connectionId)),
  );
  const github = !repos.length
    ? "Not connected"
    : unread.length
      ? "Needs attention"
      : "On";
  const reports = [
    ...(unread.length < repos.length ? ["GitHub issues"] : []),
    ...(bolsterSends ? ["Bolster"] : []),
    "people in HQ",
  ];
  return (
    <Section title="What it can see">
      <div>
        <Source
          name="Bolster's usage"
          state={usage.length > 0 ? "On" : "Not connected"}
        >
          {usage.length > 0
            ? `Who used what, and when. Numbers for ${plural(usage.length, "week")}.`
            : bolsterSends
              ? "Bolster sends numbers, but none for this product yet."
              : "Bolster has not sent anything, so usage is not measured."}
        </Source>
        <Source name="GitHub" state={github}>
          {repos.length > 0
            ? unread.length > 0
              ? `It cannot read ${listed(unread.map((r) => r.repo))}, because the GitHub connection does not work.`
              : `The code, pull requests and checks of ${plural(repos.length, "repo")}.`
            : accounts.length > 0
              ? "Give it a repo to read."
              : "HQ cannot see any code yet."}
        </Source>
        {detail.people.some((p) => p.recordingUrl) && (
          <Source name="Recordings" state="On">
            Links to recordings of people using it.
          </Source>
        )}
        <Source name="Bug reports" state="On">
          From {listed(reports)}.
        </Source>
      </div>
    </Section>
  );
}

function Source({
  name,
  state,
  children,
}: {
  name: string;
  state: "On" | "Needs attention" | "Not connected";
  children: ReactNode;
}) {
  return (
    <Row
      title={name}
      help={children}
      end={
        state === "On" ? (
          <Pill icon="check">On</Pill>
        ) : state === "Needs attention" ? (
          <Pill tone="warn" icon="warning">
            {state}
          </Pill>
        ) : (
          <Pill>{state}</Pill>
        )
      }
    />
  );
}
