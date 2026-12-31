import { useMemo, useState } from "react";
import { FaIcon } from "../components/FaIcon";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import { Badge, Btn, Switch } from "../ui";
import { AvatarCircle, PlatformTile } from "./parts";
import {
  PLATFORM_BY_ID,
  type SocialHub,
  type SocialPost,
  type SocialRosterEntry,
} from "./types";
import { openSocialPostWithBolton, socialApi } from "./useSocial";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri"] as const;

/* ==================== CALENDAR VIEW (MON–FRI + ANTI-POD GUARDRAIL + FLOATING INSPECTOR) ==================== */
export function CalendarView({
  hub,
  roster,
}: {
  hub: SocialHub;
  roster: SocialRosterEntry[];
}) {
  const currentUserId = useBolsterHqStore((s) => s.currentUserId) || "sarah";
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);

  const visiblePosts = useMemo(
    () =>
      hub.posts.filter((p) => p.taskKind !== "reply" && p.status !== "skipped"),
    [hub.posts],
  );

  const overlaps = useMemo(
    () => visiblePosts.filter((p) => Boolean(p.similarityWarning)),
    [visiblePosts],
  );

  const selectedPost = useMemo(
    () => visiblePosts.find((p) => p.id === selectedPostId) ?? null,
    [visiblePosts, selectedPostId],
  );

  const rows = useMemo(() => {
    if (roster.length > 0) return roster;
    const seen = new Map<string, SocialRosterEntry>();
    for (const p of visiblePosts) {
      if (!seen.has(p.personId)) {
        seen.set(p.personId, {
          id: p.personId,
          kind: p.personId === "brand" ? "brand" : "person",
          name: p.personName,
          role: p.personId === "brand" ? "Brand · Vault" : "Team",
          initials: p.personName.slice(0, 2).toUpperCase(),
          connectedPlatforms: [],
          voiceSummary: "",
          voiceRuleCount: 0,
          weeklyCap: 3,
          weeklyUsed: 0,
          saves: 0,
          leads: 0,
        });
      }
    }
    return [...seen.values()];
  }, [roster, visiblePosts]);

  const postsByCell = useMemo(() => {
    const map = new Map<string, SocialPost[]>();
    for (const post of visiblePosts) {
      const day = DAYS.includes(post.day as (typeof DAYS)[number])
        ? post.day
        : "Wed";
      const key = `${post.personId}:${day}`;
      const list = map.get(key) ?? [];
      list.push(post);
      map.set(key, list);
    }
    return map;
  }, [visiblePosts]);

  const fixAllOverlaps = async () => {
    for (const p of overlaps) {
      await socialApi.fixOverlap(hub.id, p.id);
    }
  };

  return (
    <div
      className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3.5 p-3 sm:p-4 overflow-hidden"
      style={{ background: "var(--b-page)" }}
    >
      {/* Main Mon–Fri Schedule Card */}
      <section className="b-card flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        <div
          className="h-12 px-4 flex items-center justify-between gap-3 shrink-0"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <span
            className="text-xs font-medium tabular-nums"
            style={{ color: "var(--b-pitch-600)" }}
          >
            {visiblePosts.length} posts scheduled
          </span>
          {overlaps.length > 0 ? (
            <div className="flex items-center gap-2">
              <Badge tone="warn" icon="warning">
                {overlaps.length} overlap
              </Badge>
              <Btn
                severity="secondary"
                size="xs"
                icon="sparkles"
                action={fixAllOverlaps}
              >
                Auto-fix
              </Btn>
            </div>
          ) : (
            <span
              className="inline-flex items-center gap-1.5 text-xs font-medium"
              style={{ color: "var(--b-success-ink)" }}
            >
              <FaIcon name="check" className="w-3.5 h-3.5" />
              Safe spacing
            </span>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-auto b-scroll">
          <div className="min-w-[680px]">
            {/* Sticky Sunken Day Header */}
            <div
              className="grid grid-cols-[190px_repeat(5,minmax(0,1fr))] h-9 items-center text-xs font-medium sticky top-0 z-10"
              style={{
                background: "var(--b-cement-100)",
                color: "var(--b-pitch-600)",
                borderBottom: "1px solid var(--b-line-card)",
              }}
            >
              <div className="px-3.5">Account</div>
              {DAYS.map((d) => (
                <div key={d} className="px-2.5">
                  {d}
                </div>
              ))}
            </div>

            <div
              className="divide-y"
              style={{ borderColor: "var(--b-line-card)" }}
            >
              {rows.map((entry) => (
                <div
                  key={entry.id}
                  className="grid grid-cols-[190px_repeat(5,minmax(0,1fr))] items-stretch"
                >
                  <div
                    className="px-3.5 py-3 flex items-center gap-2.5 min-w-0"
                    style={{ borderRight: "1px solid var(--b-line-card)" }}
                  >
                    <AvatarCircle
                      initials={entry.initials}
                      brand={entry.kind === "brand"}
                    />
                    <div className="min-w-0">
                      <div
                        className="text-xs font-medium truncate"
                        style={{ color: "var(--b-pitch)" }}
                      >
                        {entry.name}
                      </div>
                      <div
                        className="text-[11px] truncate"
                        style={{ color: "var(--b-pitch-500)" }}
                      >
                        {entry.role}
                      </div>
                    </div>
                  </div>

                  {DAYS.map((day) => {
                    const cellPosts =
                      postsByCell.get(`${entry.id}:${day}`) ?? [];
                    return (
                      <div
                        key={day}
                        className="p-2 space-y-1.5 min-h-[68px]"
                        style={{ borderRight: "1px solid var(--b-line-card)" }}
                      >
                        {cellPosts.map((post) => {
                          const isSelected = selectedPost?.id === post.id;
                          const hasWarn = Boolean(post.similarityWarning);
                          return (
                            <button
                              key={post.id}
                              type="button"
                              onClick={() => setSelectedPostId(post.id)}
                              className="w-full text-left px-2 py-1.5 rounded-(--b-radius-control) flex items-center gap-1.5 text-xs transition"
                              style={{
                                background: isSelected
                                  ? "var(--b-selected-bg)"
                                  : hasWarn
                                    ? "var(--b-orange-100)"
                                    : "var(--b-cement-100)",
                                border: isSelected
                                  ? "1px solid var(--b-focus)"
                                  : hasWarn
                                    ? "1px solid var(--b-orange)"
                                    : "1px solid transparent",
                              }}
                            >
                              <PlatformTile
                                platform={post.platform}
                                size="xs"
                              />
                              <span
                                className="truncate font-medium flex-1"
                                style={{
                                  color: hasWarn
                                    ? "var(--b-orange-900)"
                                    : "var(--b-pitch)",
                                }}
                              >
                                {post.time}
                              </span>
                              {post.status === "posted" && (
                                <FaIcon
                                  name="check"
                                  className="w-2.5 h-2.5 shrink-0"
                                  style={{ color: "var(--b-success-ink)" }}
                                />
                              )}
                              {hasWarn && (
                                <FaIcon
                                  name="warning"
                                  className="w-3 h-3 shrink-0"
                                  style={{ color: "var(--b-orange-900)" }}
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Right Floating Inspector Drawer (when a pill is clicked) */}
      {selectedPost && (
        <aside className="b-card w-full lg:w-80 shrink-0 flex flex-col min-h-0 overflow-hidden">
          <div
            className="h-12 px-3.5 flex items-center justify-between gap-2 shrink-0"
            style={{ borderBottom: "1px solid var(--b-line-card)" }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <PlatformTile platform={selectedPost.platform} size="sm" />
              <span
                className="text-xs font-medium truncate"
                style={{ color: "var(--b-pitch)" }}
              >
                {selectedPost.personName} · {selectedPost.day}{" "}
                {selectedPost.time}
              </span>
            </div>
            <button
              type="button"
              aria-label="Close inspector"
              onClick={() => setSelectedPostId(null)}
              className="b-icon-btn b-hover-btn"
              style={{ color: "var(--b-pitch-500)" }}
            >
              <FaIcon name="x" className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto b-scroll p-4 space-y-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Badge
                tone={
                  selectedPost.status === "posted"
                    ? "plain"
                    : selectedPost.status === "draft"
                      ? "warn"
                      : "info"
                }
              >
                {selectedPost.status === "posted"
                  ? "Posted"
                  : selectedPost.status === "draft"
                    ? "Draft"
                    : "In Needs you"}
              </Badge>
              <Badge tone="plain">
                {PLATFORM_BY_ID[selectedPost.platform].name}
              </Badge>
            </div>

            {selectedPost.similarityWarning && (
              <div
                className="p-2.5 rounded-(--b-radius) space-y-2 text-xs"
                style={{
                  background: "var(--b-orange-100)",
                  color: "var(--b-orange-900)",
                }}
              >
                <div className="font-medium flex items-center gap-1.5">
                  <FaIcon name="warning" className="w-3.5 h-3.5 shrink-0" />
                  {selectedPost.similarityWarning}
                </div>
                <Btn
                  severity="secondary"
                  size="xs"
                  icon="sparkles"
                  action={() => socialApi.fixOverlap(hub.id, selectedPost.id)}
                >
                  Rewrite &amp; stagger
                </Btn>
              </div>
            )}

            <p
              className="text-xs leading-relaxed whitespace-pre-wrap"
              style={{ color: "var(--b-pitch)" }}
            >
              {selectedPost.text}
            </p>

            {selectedPost.firstComment && (
              <div
                className="px-2.5 py-2 rounded-(--b-radius) text-xs truncate"
                style={{
                  background: "var(--b-cement-100)",
                  color: "var(--b-blueprint)",
                }}
              >
                1st comment: {selectedPost.firstComment}
              </div>
            )}
          </div>

          <div
            className="px-3.5 py-3 flex items-center justify-end gap-2 shrink-0"
            style={{ borderTop: "1px solid var(--b-line-card)" }}
          >
            {selectedPost.status === "draft" && (
              <Btn
                severity="bolster"
                size="xs"
                icon="send"
                action={() =>
                  socialApi.updatePost(hub.id, selectedPost.id, {
                    status: "assigned",
                  })
                }
              >
                Send to {selectedPost.personName.split(" ")[0]}
              </Btn>
            )}
            {selectedPost.status === "assigned" &&
              selectedPost.personId === currentUserId && (
                <Btn
                  severity="bolster"
                  size="xs"
                  icon="bolt"
                  onClick={() =>
                    openSocialPostWithBolton(hub.id, selectedPost.id)
                  }
                >
                  Post with Bolton
                </Btn>
              )}
          </div>
        </aside>
      )}
    </div>
  );
}

/* ==================== ROUTINES VIEW (CLEAN SINGLE-CARD AGENT AUTOMATIONS) ==================== */
export function RoutinesView({ hub }: { hub: SocialHub }) {
  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto b-scroll p-3 sm:p-4"
      style={{ background: "var(--b-page)" }}
    >
      <div className="b-card max-w-4xl mx-auto overflow-hidden">
        <div
          className="h-12 px-4 flex items-center justify-between gap-2"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <span className="b-h text-sm">Social routines</span>
          <span
            className="text-xs tabular-nums"
            style={{ color: "var(--b-pitch-500)" }}
          >
            {hub.routines.filter((r) => r.enabled).length} active
          </span>
        </div>

        <div className="divide-y" style={{ borderColor: "var(--b-line-card)" }}>
          {hub.routines.map((routine) => (
            <div
              key={routine.id}
              className="px-4 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className="text-sm font-medium"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {routine.name}
                  </span>
                  <Badge tone="info">{routine.agent}</Badge>
                </div>
                <div
                  className="text-xs flex items-center gap-2"
                  style={{ color: "var(--b-pitch-500)" }}
                >
                  <span>{routine.cadence}</span>
                  <span>·</span>
                  <span>{routine.status}</span>
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <Btn
                  severity="tertiary"
                  size="xs"
                  icon="play"
                  action={() => socialApi.runRoutine(hub.id, routine.id)}
                >
                  Run now
                </Btn>
                <Switch
                  checked={routine.enabled}
                  aria-label={`Toggle ${routine.name}`}
                  onChange={(enabled) =>
                    void socialApi.toggleRoutine(hub.id, routine.id, enabled)
                  }
                />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ==================== ROSTER VIEW (5-COLUMN PRIVACY-SAFE RELEASE 1010 TABLE) ==================== */
export function RosterView({ roster }: { roster: SocialRosterEntry[] }) {
  return (
    <div
      className="flex-1 min-h-0 overflow-y-auto b-scroll p-3 sm:p-4"
      style={{ background: "var(--b-page)" }}
    >
      <div className="b-card max-w-5xl mx-auto overflow-hidden">
        <div
          className="h-12 px-4 flex items-center justify-between gap-2"
          style={{ borderBottom: "1px solid var(--b-line-card)" }}
        >
          <span className="b-h text-sm">Team &amp; brand accounts</span>
          <span
            className="inline-flex items-center gap-1.5 text-xs"
            style={{ color: "var(--b-pitch-500)" }}
          >
            <FaIcon name="shield" className="w-3.5 h-3.5" />
            Employee status only
          </span>
        </div>

        <div className="overflow-x-auto b-scroll">
          <table className="w-full text-left border-collapse min-w-[600px]">
            <thead>
              <tr
                className="h-9 text-xs font-medium"
                style={{
                  background: "var(--b-cement-100)",
                  color: "var(--b-pitch-600)",
                  borderBottom: "1px solid var(--b-line-card)",
                }}
              >
                <th className="px-4 font-medium">Account</th>
                <th className="px-4 font-medium">Connected</th>
                <th className="px-4 font-medium">Voice</th>
                <th className="px-4 font-medium text-right">Saves</th>
                <th className="px-4 font-medium text-right">Leads</th>
              </tr>
            </thead>
            <tbody
              className="divide-y text-xs"
              style={{ borderColor: "var(--b-line-card)" }}
            >
              {roster.map((row) => (
                <tr key={row.id} className="hover:bg-(--b-cement-50)">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2.5">
                      <AvatarCircle
                        initials={row.initials}
                        brand={row.kind === "brand"}
                      />
                      <div>
                        <div
                          className="font-medium"
                          style={{ color: "var(--b-pitch)" }}
                        >
                          {row.name}
                        </div>
                        <div style={{ color: "var(--b-pitch-500)" }}>
                          {row.role}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {row.connectedPlatforms.length === 0 ? (
                        <span style={{ color: "var(--b-pitch-500)" }}>
                          None yet
                        </span>
                      ) : (
                        row.connectedPlatforms.map((plat) => (
                          <PlatformTile key={plat} platform={plat} size="xs" />
                        ))
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div
                      className="font-medium"
                      style={{ color: "var(--b-pitch)" }}
                    >
                      {row.voiceSummary || "Default"}
                    </div>
                    <div
                      className="tabular-nums"
                      style={{ color: "var(--b-pitch-500)" }}
                    >
                      {row.voiceRuleCount} rules · {row.weeklyUsed}/
                      {row.weeklyCap}/wk
                    </div>
                  </td>
                  <td
                    className="px-4 py-3 text-right font-medium tabular-nums"
                    style={{ color: "var(--b-pitch)" }}
                  >
                    {row.saves}
                  </td>
                  <td
                    className="px-4 py-3 text-right font-medium tabular-nums"
                    style={{ color: "var(--b-blueprint)" }}
                  >
                    {row.leads}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
