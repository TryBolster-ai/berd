import crypto from "node:crypto";
import {
  canSeeSocialHub,
  FORMAT_LIFECYCLES,
  learnVoiceRuleFromEdit,
  SOCIAL_PLATFORMS,
  summarizeSocialHub,
} from "./store.mjs";

const reply = (status, body) => ({ status, body });

export function createSocialRoutes({
  adapter,
  store,
  readBody,
  orgGovernance,
  broadcast,
}) {
  const notify = (hubId) => broadcast?.("social_changed", { hubId });

  const loadPeople = async () => {
    const rows = await adapter.queryAll(
      "SELECT id, name, handle, role, initials, reports_to FROM users",
    );
    return rows.map((u) => ({
      id: u.id,
      name: u.name,
      handle: u.handle,
      role: u.role || "Team",
      initials: u.initials || u.name.slice(0, 2).toUpperCase(),
      reportsTo: u.reports_to ?? null,
    }));
  };

  const loadWorkspace = async () => {
    const people = await loadPeople();
    const agents = await adapter.queryAll(
      "SELECT id, name, handle, reports_to FROM agents",
    );
    return {
      people,
      agents: agents.map((a) => ({
        id: a.id,
        name: a.name,
        handle: a.handle,
        reportsTo: a.reports_to ?? null,
      })),
    };
  };

  /** Dispatches a social post/reply into the target employee's `Needs you` inbox via OrgGovernanceService. */
  async function escalateToNeedsYou(post, hub) {
    if (!orgGovernance || !post || post.personId === "brand") return null;
    const ws = await loadWorkspace();
    const person = ws.people.find((p) => p.id === post.personId);
    const isReply = post.taskKind === "reply";
    return orgGovernance.createEscalation(
      {
        // Target the employee directly so Org Chart resolution assigns Needs you to them
        originAgentId: post.personId,
        ownerId: post.personId,
        ownerName: person?.name || post.personName || post.personId,
        category: "social",
        kind: isReply
          ? `${post.platform.toUpperCase()} reply`
          : `${post.platform.toUpperCase()} post`,
        scope: hub.name,
        toolName: isReply
          ? `social.reply:${hub.id}:${post.id}`
          : `social.post:${hub.id}:${post.id}`,
        appName: post.platform,
        title: isReply
          ? `Reply to ${post.targetAuthor || "thread"}: ${post.text.slice(0, 72)}`
          : post.text.split("\n")[0].slice(0, 88),
        meta: `${post.whenLabel || `${post.day} ${post.time}`}${post.firstComment ? " · +1st comment" : ""}`,
        financial: false,
      },
      ws,
    );
  }

  async function resolveNeedsYou(escalationId, decision, personId) {
    if (!orgGovernance || !escalationId) return;
    try {
      const ws = await loadWorkspace();
      const actor = ws.people.find((p) => p.id === personId);
      await orgGovernance.decideEscalation({
        id: escalationId,
        decision,
        trustScope: false,
        actorId: personId,
        actorName: actor?.name || personId,
        workspace: ws,
      });
    } catch {
      // Escalation may already have been decided directly in Needs you
    }
  }

  return async function handleSocialRoute({ req, pathname, auth }) {
    if (!pathname.startsWith("/api/v1/social")) return null;
    const personId = auth?.userId || "sarah";
    const sub = pathname.slice("/api/v1/social".length);

    /* ==================== STRICTLY PRIVATE PER-USER PROFILE ROUTES ==================== */
    if (req.method === "GET" && sub === "/me") {
      const profile = await store.getPrivateProfile(personId);
      const hubs = await store.listFor(personId);
      const myQueue = [];
      for (const h of hubs) {
        for (const post of h.posts || []) {
          if (post.personId === personId && post.status !== "skipped") {
            myQueue.push({ ...post, hubId: h.id, hubName: h.name });
          }
        }
      }
      return reply(200, { profile, queue: myQueue });
    }

    const meAccMatch = sub.match(/^\/me\/accounts\/([^/]+)$/);
    if (meAccMatch && req.method === "PATCH") {
      const platform = decodeURIComponent(meAccMatch[1]);
      if (!SOCIAL_PLATFORMS.includes(platform)) {
        return reply(400, { error: "Unsupported social platform" });
      }
      const body = await readBody(req);
      const cur = await store.getPrivateProfile(personId);
      const exists = cur.accounts.some((a) => a.platform === platform);
      const accounts = exists
        ? cur.accounts.map((a) =>
            a.platform === platform
              ? {
                  ...a,
                  connected:
                    typeof body.connected === "boolean"
                      ? body.connected
                      : a.connected,
                  handle:
                    typeof body.handle === "string"
                      ? body.handle.trim()
                      : a.handle,
                }
              : a,
          )
        : [
            ...cur.accounts,
            {
              platform,
              connected: Boolean(body.connected),
              handle: String(body.handle || "").trim(),
            },
          ];
      const profile = await store.savePrivateProfile(personId, { accounts });
      notify("me");
      return reply(200, { profile });
    }

    if (req.method === "PATCH" && sub === "/me/voice") {
      const body = await readBody(req);
      const cur = await store.getPrivateProfile(personId);
      let voiceRules = cur.voiceRules || [];
      if (Array.isArray(body.voiceRules)) {
        voiceRules = body.voiceRules
          .map((r) => String(r).trim())
          .filter(Boolean);
      } else if (body.addRule) {
        const clean = String(body.addRule).trim();
        if (clean && !voiceRules.includes(clean)) {
          voiceRules = [clean, ...voiceRules];
        }
      }
      const profile = await store.savePrivateProfile(personId, {
        voiceSummary:
          typeof body.voiceSummary === "string"
            ? body.voiceSummary.trim()
            : cur.voiceSummary,
        voiceRules,
        weeklyCap:
          body.weeklyCap !== undefined ? Number(body.weeklyCap) : cur.weeklyCap,
      });
      notify("me");
      return reply(200, { profile });
    }

    /* ==================== HUB LIST / CREATE ==================== */
    if (req.method === "GET" && (sub === "" || sub === "/")) {
      const hubs = await store.listFor(personId);
      return reply(200, {
        hubs: hubs.map((h) => summarizeSocialHub(h, personId)),
      });
    }

    if (req.method === "POST" && (sub === "" || sub === "/")) {
      const body = await readBody(req);
      const name = String(body.name || "").trim();
      if (!name) return reply(400, { error: "Hub name is required" });
      const hub = await store.create({
        name,
        domain: String(body.domain || "bolsterbuilt.com").trim(),
        brandHandle: String(body.brandHandle || "@BolsterBuilt").trim(),
        ownerId: personId,
        visibility: body.visibility === "private" ? "private" : "company",
        withStarterData: body.withStarterData !== false,
      });
      notify(hub.id);
      const roster = await store.buildRedactedRoster(hub, await loadPeople());
      return reply(201, {
        hub,
        roster,
        summary: summarizeSocialHub(hub, personId),
      });
    }

    /* ==================== HUB-SCOPED ROUTES ==================== */
    const idMatch = sub.match(/^\/([^/]+)(?:\/(.*))?$/);
    if (!idMatch) return null;
    const hubId = decodeURIComponent(idMatch[1]);
    const tail = idMatch[2] || "";
    const hub = await store.get(hubId);
    if (!hub || !canSeeSocialHub(hub, personId)) {
      return reply(404, { error: "Social hub not found" });
    }

    if (req.method === "GET" && !tail) {
      const roster = await store.buildRedactedRoster(hub, await loadPeople());
      return reply(200, {
        hub,
        roster,
        summary: summarizeSocialHub(hub, personId),
      });
    }

    if (req.method === "DELETE" && !tail) {
      await store.remove(hubId);
      notify(hubId);
      return reply(200, { ok: true });
    }

    /* --- Research Engine: Scan trends (discover new rising format + flag stale) --- */
    if (req.method === "POST" && tail === "research/scan") {
      const now = new Date().toISOString();
      const candidates = [
        {
          name: "Annotated Loom frame + 1 metric",
          platforms: ["linkedin", "x"],
          savesLift: "+88%",
          assetDefault: "auto",
          structureDefault: "single",
          spec: "UI screenshot + bold arrow callout + 1 customer ROI number",
        },
        {
          name: "20s receipt vs live quote split",
          platforms: ["tiktok", "instagram"],
          savesLift: "+74%",
          assetDefault: "shoot",
          structureDefault: "single",
          spec: "Side-by-side paper pad vs instant e-sign deposit",
        },
        {
          name: "Single-chart founder teardown",
          platforms: ["linkedin", "x"],
          savesLift: "+61%",
          assetDefault: "auto",
          structureDefault: "single",
          spec: "One sharp data visual with 3-sentence takeaway",
        },
      ];
      const existingNames = new Set((hub.formats || []).map((f) => f.name));
      const pick =
        candidates.find((c) => !existingNames.has(c.name)) || candidates[0];
      const created = existingNames.has(pick.name)
        ? null
        : {
            id: `f-${crypto.randomBytes(4).toString("hex")}`,
            lifecycle: "new",
            ...pick,
            updatedAt: now,
          };
      const formats = created ? [created, ...(hub.formats || [])] : hub.formats;
      const updated = await store.save(hubId, { formats });
      notify(hubId);
      return reply(200, { hub: updated, created });
    }

    /* --- Closed-loop Saves/Leads -> Format Lifecycle sync --- */
    if (req.method === "POST" && tail === "research/sync-outcomes") {
      const byFmt = new Map();
      for (const p of hub.posts || []) {
        if (p.status === "posted" && p.formatId && p.metrics) {
          const cur = byFmt.get(p.formatId) || { saves: 0, leads: 0, n: 0 };
          cur.saves += Number(p.metrics.saves || 0);
          cur.leads += Number(p.metrics.leads || 0);
          cur.n += 1;
          byFmt.set(p.formatId, cur);
        }
      }
      const formats = (hub.formats || []).map((f) => {
        const stat = byFmt.get(f.id);
        if (!stat) return f;
        const avgSaves = Math.round(stat.saves / stat.n);
        const nextLifecycle =
          f.lifecycle === "retired"
            ? "retired"
            : avgSaves >= 80
              ? "rising"
              : avgSaves < 20
                ? "stale"
                : f.lifecycle;
        return {
          ...f,
          lifecycle: nextLifecycle,
          savesLift:
            avgSaves >= 50 ? `+${Math.min(99, avgSaves)}%` : f.savesLift,
        };
      });
      const updated = await store.save(hubId, { formats });
      notify(hubId);
      return reply(200, { hub: updated });
    }

    /* --- Format lifecycle patch (Retire / Restore) --- */
    const fmtMatch = tail.match(/^formats\/([^/]+)$/);
    if (fmtMatch && req.method === "PATCH") {
      const fid = decodeURIComponent(fmtMatch[1]);
      const body = await readBody(req);
      const lifecycle = FORMAT_LIFECYCLES.includes(body.lifecycle)
        ? body.lifecycle
        : undefined;
      const formats = (hub.formats || []).map((f) =>
        f.id === fid
          ? {
              ...f,
              ...(lifecycle ? { lifecycle } : {}),
              updatedAt: new Date().toISOString(),
            }
          : f,
      );
      const updated = await store.save(hubId, { formats });
      notify(hubId);
      return reply(200, { hub: updated });
    }

    /* --- Outlier Watchlist: Add & Extract Format + Hook --- */
    if (req.method === "POST" && tail === "watchlist") {
      const body = await readBody(req);
      const rawHandle = String(body.handle || "").trim();
      if (!rawHandle) return reply(400, { error: "Handle is required" });
      const handle = rawHandle.startsWith("@") ? rawHandle : `@${rawHandle}`;
      const platform = SOCIAL_PLATFORMS.includes(body.platform)
        ? body.platform
        : "linkedin";
      const item = {
        id: `w-${crypto.randomBytes(4).toString("hex")}`,
        handle,
        platform,
        baseline: "1.4k",
        outlierViews: "19.8k",
        mult: "14x",
        extractedFormat: "Before/after quote screenshot",
        extractedHook: `We stopped chasing signatures — here’s the 1 screen ${handle} inspired:`,
        extracted: false,
      };
      const updated = await store.save(hubId, {
        watchlist: [item, ...(hub.watchlist || [])],
      });
      notify(hubId);
      return reply(201, { hub: updated, item });
    }

    const watchExtMatch = tail.match(/^watchlist\/([^/]+)\/extract$/);
    if (watchExtMatch && req.method === "POST") {
      const wid = decodeURIComponent(watchExtMatch[1]);
      const target = (hub.watchlist || []).find((w) => w.id === wid);
      if (!target) return reply(404, { error: "Watchlist item not found" });
      const now = new Date().toISOString();
      const newFormat = {
        id: `f-${crypto.randomBytes(4).toString("hex")}`,
        name: target.extractedFormat,
        lifecycle: "new",
        platforms: [target.platform],
        savesLift: "+92%",
        assetDefault: "auto",
        structureDefault: "single",
        spec: `Extracted ${target.mult} outlier from ${target.handle}`,
        updatedAt: now,
      };
      const newHook = {
        id: `h-${crypto.randomBytes(4).toString("hex")}`,
        pattern: target.extractedHook,
        tag: "Outlier",
        lift: target.mult,
        platforms: [target.platform],
      };
      const watchlist = hub.watchlist.map((w) =>
        w.id === wid ? { ...w, extracted: true } : w,
      );
      const updated = await store.save(hubId, {
        watchlist,
        formats: [newFormat, ...(hub.formats || [])],
        hooks: [newHook, ...(hub.hooks || [])],
      });
      notify(hubId);
      return reply(201, { hub: updated, format: newFormat, hook: newHook });
    }

    /* --- Create Post / Reply (and dispatch to Needs you when assigned) --- */
    if (req.method === "POST" && tail === "posts") {
      const body = await readBody(req);
      const text = String(body.text || "").trim();
      if (!text) return reply(400, { error: "Post text is required" });
      const people = await loadPeople();
      const targetPersonId = String(body.personId || personId);
      const matchedPerson = people.find((p) => p.id === targetPersonId);
      const status =
        targetPersonId === "brand"
          ? body.status || "posted"
          : body.status || "assigned";

      const post = {
        id: `sp-${crypto.randomBytes(5).toString("hex")}`,
        taskKind: body.taskKind === "reply" ? "reply" : "post",
        personId: targetPersonId,
        personName:
          targetPersonId === "brand"
            ? hub.brandHandle
            : matchedPerson?.name || String(body.personName || targetPersonId),
        platform: SOCIAL_PLATFORMS.includes(body.platform)
          ? body.platform
          : "linkedin",
        campaign: String(body.campaign || "Mixed").trim(),
        whenLabel: String(body.whenLabel || "Tomorrow at 9:00 AM"),
        day: String(body.day || "Wed"),
        time: String(body.time || "9:00a"),
        status,
        source: String(body.source || "@social-manager"),
        structure: ["single", "thread", "carousel"].includes(body.structure)
          ? body.structure
          : "single",
        formatId: body.formatId || null,
        topicId: body.topicId || null,
        hookId: body.hookId || null,
        firstComment: String(body.firstComment || "").trim(),
        slides: Array.isArray(body.slides) ? body.slides : undefined,
        thread: Array.isArray(body.thread) ? body.thread : undefined,
        asset: body.asset ?? null,
        targetAuthor: body.targetAuthor ? String(body.targetAuthor) : undefined,
        targetContext: body.targetContext
          ? String(body.targetContext)
          : undefined,
        targetUrl: body.targetUrl ? String(body.targetUrl) : undefined,
        text,
        updatedAt: new Date().toISOString(),
      };

      let escalation = null;
      if (status === "assigned" && targetPersonId !== "brand") {
        escalation = await escalateToNeedsYou(post, hub);
        if (escalation?.id) post.escalationId = escalation.id;
      }
      const updated = await store.save(hubId, {
        posts: [post, ...(hub.posts || [])],
      });
      notify(hubId);
      const roster = await store.buildRedactedRoster(updated, people);
      return reply(201, { hub: updated, post, escalation, roster });
    }

    /* --- Repurpose Raw Input (PR / Loom / Call / Voice -> 3 Staggered Posts) --- */
    if (req.method === "POST" && tail === "repurpose") {
      const body = await readBody(req);
      const raw = String(body.input || "").trim();
      if (!raw) return reply(400, { error: "Raw input is required" });
      const kind = String(body.kind || "PR").trim();
      const excerpt = raw.slice(0, 150);
      const now = new Date().toISOString();

      const generated = [
        {
          id: `sp-${crypto.randomBytes(4).toString("hex")}`,
          taskKind: "post",
          personId: "priya",
          personName: "Priya Patel",
          platform: "linkedin",
          campaign: `Repurposed · ${kind}`,
          whenLabel: "Tue at 9:00 AM",
          day: "Tue",
          time: "9:00a",
          status: "assigned",
          source: "@social-manager",
          structure: "carousel",
          formatId: "f2",
          firstComment: `https://${hub.domain}/demo?ref=priya`,
          slides: [
            { title: "What just shipped", body: excerpt },
            {
              title: "Why it matters",
              body: "Cuts turnaround from days to under a minute.",
            },
            {
              title: "Customer result",
              body: "Higher close rates and +24% average ticket.",
            },
            { title: "Try it live", body: "Link in first comment." },
          ],
          asset: { mode: "auto", kind: "PDF Carousel · 4 slides" },
          text: `Founder takeaway from this week’s ${kind}: builders win bids when homeowners can approve options live.\n\nSwipe through the 4-step workflow.`,
          updatedAt: now,
        },
        {
          id: `sp-${crypto.randomBytes(4).toString("hex")}`,
          taskKind: "post",
          personId: "sarah",
          personName: "Sarah Chen",
          platform: "x",
          campaign: `Repurposed · ${kind}`,
          whenLabel: "Wed at 11:30 AM",
          day: "Wed",
          time: "11:30a",
          status: "assigned",
          source: "@social-manager",
          structure: "thread",
          formatId: "f4",
          firstComment: `https://${hub.domain}/changelog?ref=sarah`,
          thread: [
            `1/ Architecture breakdown (${kind}): optimistic state transitions keep quote recalculations under 16ms.`,
            "2/ Zero spinners on flaky jobsite LTE means crews stay in flow during walk-throughs.",
            "3/ Clean state machines beat flashy redesigns every single time.",
          ],
          asset: null,
          text: `1/ Architecture breakdown (${kind}): optimistic state transitions keep quote recalculations under 16ms.`,
          updatedAt: now,
        },
        {
          id: `sp-${crypto.randomBytes(4).toString("hex")}`,
          taskKind: "post",
          personId: "marcus",
          personName: "Marcus Reed",
          platform: "instagram",
          campaign: `Repurposed · ${kind}`,
          whenLabel: "Thu at 2:00 PM",
          day: "Thu",
          time: "2:00p",
          status: "assigned",
          source: "@social-manager",
          structure: "single",
          formatId: "f3",
          asset: {
            mode: "shoot",
            cue: `20s vertical clip walking through: ${excerpt.slice(0, 72)}`,
            shotLength: "20s · 9:16",
            uploaded: false,
          },
          text: `Field crew test on site today: walked a bath remodel, toggled matte fixtures on the tablet, and collected payment before driving off.`,
          updatedAt: now,
        },
      ];

      for (const p of generated) {
        const esc = await escalateToNeedsYou(p, hub);
        if (esc?.id) p.escalationId = esc.id;
      }
      const updated = await store.save(hubId, {
        posts: [...generated, ...(hub.posts || [])],
      });
      notify(hubId);
      return reply(201, { hub: updated, created: generated });
    }

    /* --- Post-level mutations: Edit (with Voice Memory learning), Publish, Fix Overlap --- */
    const postMatch = tail.match(
      /^posts\/([^/]+)(?:\/(publish|fix-overlap))?$/,
    );
    if (postMatch) {
      const pid = decodeURIComponent(postMatch[1]);
      const action = postMatch[2] || "";
      const target = (hub.posts || []).find((p) => p.id === pid);
      if (!target) return reply(404, { error: "Post not found" });

      if (req.method === "POST" && action === "publish") {
        const body = await readBody(req).catch(() => ({}));
        const now = new Date().toISOString();
        const posts = hub.posts.map((p) =>
          p.id === pid
            ? {
                ...p,
                status: "posted",
                postedAt: now,
                postedUrl: body.postedUrl || null,
                metrics: p.metrics || { saves: 14, replies: 5, leads: 1 },
                updatedAt: now,
              }
            : p,
        );
        const updated = await store.save(hubId, { posts });
        if (target.escalationId) {
          await resolveNeedsYou(target.escalationId, "approve", personId);
        }
        notify(hubId);
        const roster = await store.buildRedactedRoster(
          updated,
          await loadPeople(),
        );
        return reply(200, { hub: updated, roster });
      }

      if (req.method === "POST" && action === "fix-overlap") {
        const now = new Date().toISOString();
        const usedTimes = new Set(
          (hub.posts || [])
            .filter((p) => p.id !== pid && p.day === target.day)
            .map((p) => p.time),
        );
        const slotPool = [
          ["2:15p", "2:15 PM"],
          ["4:00p", "4:00 PM"],
          ["8:15a", "8:15 AM"],
          ["12:45p", "12:45 PM"],
          ["5:15p", "5:15 PM"],
        ];
        const [nextTime, nextClock] =
          slotPool.find(([short]) => !usedTimes.has(short)) || slotPool[0];
        const personAngle = {
          elena:
            "Playbook breakdown: why interactive upgrades lift average remodeling ticket by 24% without adding sales headcount.",
          sarah:
            "Engineering note: sub-16ms optimistic pricing updates let crews edit cabinet tiers offline on flaky LTE.",
          priya:
            "Founder reflection: homeowners decide in the driveway when options are transparent and e-sign takes 58 seconds.",
          marcus:
            "On-site walk-through: showing live fixture swaps on an iPad closed a full kitchen deposit before lunch.",
        };
        const uniqueCopy =
          personAngle[target.personId] ||
          `Unique perspective from ${target.personName || target.personId} on ${target.platform}: faster jobsite approval loops beat static PDFs.`;
        const posts = hub.posts.map((p) =>
          p.id === pid
            ? {
                ...p,
                time: nextTime,
                whenLabel: `${p.day} at ${nextClock}`,
                text: uniqueCopy,
                updatedAt: now,
              }
            : p,
        );
        const updated = await store.save(hubId, { posts });
        notify(hubId);
        return reply(200, { hub: updated });
      }

      if (req.method === "PATCH" && !action) {
        const body = await readBody(req);
        const prevText = target.text;
        const prevStatus = target.status;
        let learnedRule = null;

        // Kleo-style automatic Voice Memory learning when an employee tweaks their own draft
        if (
          typeof body.text === "string" &&
          body.text.trim() !== prevText.trim() &&
          target.personId !== "brand"
        ) {
          learnedRule = learnVoiceRuleFromEdit(prevText, body.text);
          if (learnedRule) {
            const prof = await store.getPrivateProfile(target.personId);
            if (!prof.voiceRules.includes(learnedRule)) {
              await store.savePrivateProfile(target.personId, {
                voiceRules: [learnedRule, ...prof.voiceRules],
              });
            }
          }
        }

        const nextPost = {
          ...target,
          ...body,
          id: pid,
          updatedAt: new Date().toISOString(),
        };
        const posts = hub.posts.map((p) => (p.id === pid ? nextPost : p));
        const updated = await store.save(hubId, { posts });

        if (
          prevStatus === "draft" &&
          nextPost.status === "assigned" &&
          nextPost.personId !== "brand"
        ) {
          const esc = await escalateToNeedsYou(nextPost, updated);
          if (esc?.id) {
            nextPost.escalationId = esc.id;
            await store.save(hubId, {
              posts: updated.posts.map((p) => (p.id === pid ? nextPost : p)),
            });
          }
        } else if (nextPost.status === "skipped" && target.escalationId) {
          await resolveNeedsYou(target.escalationId, "deny", personId);
        }
        notify(hubId);
        return reply(200, { hub: updated, post: nextPost, learnedRule });
      }
    }

    /* --- Routines toggle + manual run --- */
    const routRunMatch = tail.match(/^routines\/([^/]+)\/run$/);
    if (routRunMatch && req.method === "POST") {
      const rid = decodeURIComponent(routRunMatch[1]);
      const routine = (hub.routines || []).find((r) => r.id === rid);
      if (!routine) return reply(404, { error: "Routine not found" });
      const now = new Date().toISOString();
      let nextPosts = hub.posts || [];
      let statusNote = "Ran just now";

      if (rid === "sr-3") {
        // Queue a fresh Golden-Hour reply for the requesting user
        const replyPost = {
          id: `sp-reply-${crypto.randomBytes(3).toString("hex")}`,
          taskKind: "reply",
          personId,
          personName:
            (await loadPeople()).find((p) => p.id === personId)?.name ||
            personId,
          platform: "linkedin",
          campaign: "Golden hour",
          whenLabel: "Reply · 18m left",
          day: "Mon",
          time: "10:20a",
          status: "assigned",
          source: "@social-manager",
          structure: "single",
          targetAuthor: "@BuilderBen",
          targetUrl: "https://www.linkedin.com/feed/",
          targetContext:
            "“Unpopular opinion: contractors lose more margin to slow estimates than material hikes.”",
          text: "100%. Every day an estimate sits unquoted gives the homeowner time to shop three more bids. Live options + instant deposit cut our customers' close cycle to under 60 seconds.",
          updatedAt: now,
        };
        const esc = await escalateToNeedsYou(replyPost, hub);
        if (esc?.id) replyPost.escalationId = esc.id;
        nextPosts = [replyPost, ...nextPosts];
        statusNote = "1 golden-hour reply queued";
      } else if (rid === "sr-1") {
        statusNote = "Scanned 3 watchlists · up to date";
      } else {
        statusNote = "Wave checked · ≥90m gap safe";
      }

      const routines = (hub.routines || []).map((r) =>
        r.id === rid ? { ...r, status: statusNote, lastRunAt: now } : r,
      );
      const updated = await store.save(hubId, {
        posts: nextPosts,
        routines,
      });
      notify(hubId);
      return reply(200, { hub: updated, statusNote });
    }

    const routMatch = tail.match(/^routines\/([^/]+)$/);
    if (routMatch && req.method === "PATCH") {
      const rid = decodeURIComponent(routMatch[1]);
      const body = await readBody(req);
      const routines = (hub.routines || []).map((r) =>
        r.id === rid ? { ...r, enabled: Boolean(body.enabled) } : r,
      );
      const updated = await store.save(hubId, { routines });
      notify(hubId);
      return reply(200, { hub: updated });
    }

    return null;
  };
}
