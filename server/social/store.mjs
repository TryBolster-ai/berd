import crypto from "node:crypto";

export const SOCIAL_PLATFORMS = [
  "linkedin",
  "x",
  "instagram",
  "tiktok",
  "youtube",
  "threads",
];

export const FORMAT_LIFECYCLES = ["new", "rising", "peak", "stale", "retired"];

/** Ensures `hq_social_hubs` and private per-user `hq_social_profiles` exist on SQLite & Postgres. */
export async function ensureSocialSchema(adapter) {
  await adapter.exec(`
    CREATE TABLE IF NOT EXISTS hq_social_hubs (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      domain TEXT NOT NULL DEFAULT 'bolsterbuilt.com',
      brand_handle TEXT NOT NULL DEFAULT '@BolsterBuilt',
      status TEXT NOT NULL DEFAULT 'active',
      formats_json TEXT NOT NULL DEFAULT '[]',
      hooks_json TEXT NOT NULL DEFAULT '[]',
      topics_json TEXT NOT NULL DEFAULT '[]',
      watchlist_json TEXT NOT NULL DEFAULT '[]',
      posts_json TEXT NOT NULL DEFAULT '[]',
      routines_json TEXT NOT NULL DEFAULT '[]',
      brand_accounts_json TEXT NOT NULL DEFAULT '[]',
      owner_id TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'company',
      members_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await adapter.exec(`
    CREATE TABLE IF NOT EXISTS hq_social_profiles (
      user_id TEXT PRIMARY KEY,
      accounts_json TEXT NOT NULL DEFAULT '[]',
      voice_summary TEXT NOT NULL DEFAULT 'Direct & authentic',
      voice_rules_json TEXT NOT NULL DEFAULT '[]',
      weekly_cap INTEGER NOT NULL DEFAULT 3,
      updated_at TEXT NOT NULL
    )
  `);
}

function parseJson(raw, fallback) {
  try {
    const parsed = JSON.parse(raw || "");
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

/** Token-level Jaccard similarity for anti-pod / anti-duplicate wave safety. */
export function computeTextSimilarity(a, b) {
  const tokenize = (s) =>
    new Set(
      String(s || "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 3),
    );
  const sa = tokenize(a);
  const sb = tokenize(b);
  if (sa.size === 0 || sb.size === 0) return 0;
  let shared = 0;
  for (const w of sa) {
    if (sb.has(w)) shared++;
  }
  return shared / (sa.size + sb.size - shared);
}

/** Annotates draft/assigned posts that overlap too closely with another person's post on the same day. */
export function annotateSimilarityWarnings(posts) {
  const active = (posts || []).filter(
    (p) => p.taskKind !== "reply" && p.status !== "skipped",
  );
  return (posts || []).map((post) => {
    if (
      post.taskKind === "reply" ||
      post.status === "posted" ||
      post.status === "skipped"
    ) {
      return { ...post, similarityWarning: null };
    }
    let warning = null;
    for (const other of active) {
      if (other.id === post.id || other.personId === post.personId) continue;
      if (other.day !== post.day) continue;
      const sim = computeTextSimilarity(post.text, other.text);
      if (sim >= 0.42) {
        const pct = Math.round(sim * 100);
        warning = `${pct}% overlap with ${other.personName || other.personId} · ${other.day} ${other.time}`;
        break;
      }
    }
    return { ...post, similarityWarning: warning };
  });
}

/** Kleo-style voice diff learner: distills an employee's manual edit into a concise Voice Memory rule. */
export function learnVoiceRuleFromEdit(prevText, nextText) {
  const before = String(prevText || "").trim();
  const after = String(nextText || "").trim();
  if (!after || before === after) return null;

  const prevExcl = (before.match(/!/g) || []).length;
  const nextExcl = (after.match(/!/g) || []).length;
  if (prevExcl > 0 && nextExcl === 0) {
    return "Avoid exclamation marks — keep tone understated";
  }

  const buzzwords = [
    "revolutionary",
    "game-changer",
    "disruptive",
    "synergy",
    "unlock",
  ];
  for (const bw of buzzwords) {
    if (
      before.toLowerCase().includes(bw) &&
      !after.toLowerCase().includes(bw)
    ) {
      return `Never use buzzword “${bw}”`;
    }
  }

  if (after.length < before.length * 0.82) {
    return "Prefer tighter, shorter sentences";
  }
  if (
    /\d+%|\$\d+|\d+ms|\d+s\b/i.test(after) &&
    !/\d+%|\$\d+|\d+ms|\d+s\b/i.test(before)
  ) {
    return "Lead with concrete numbers and timings";
  }
  return "Learned phrasing preference from recent edit";
}

export function buildStarterSocialData(domain = "bolsterbuilt.com") {
  const cleanDomain =
    domain.replace(/^https?:\/\//, "").replace(/\/$/, "") || "bolsterbuilt.com";
  const now = new Date().toISOString();

  const formats = [
    {
      id: "f1",
      name: "2-panel napkin math",
      lifecycle: "new",
      platforms: ["linkedin", "x"],
      savesLift: "+78%",
      assetDefault: "auto",
      structureDefault: "single",
      spec: "Left: old broken cost · Right: Bolster 60s flow",
      updatedAt: now,
    },
    {
      id: "f2",
      name: "4-slide PDF carousel",
      lifecycle: "rising",
      platforms: ["linkedin", "instagram"],
      savesLift: "+64%",
      assetDefault: "auto",
      structureDefault: "carousel",
      spec: "Swipeable Release 1010 deck maximizing dwell time",
      updatedAt: now,
    },
    {
      id: "f3",
      name: "25s jobsite walk-and-talk",
      lifecycle: "peak",
      platforms: ["tiktok", "instagram", "linkedin"],
      savesLift: "+28%",
      assetDefault: "shoot",
      structureDefault: "single",
      spec: "Handheld vertical raw clip with natural background audio",
      updatedAt: now,
    },
    {
      id: "f4",
      name: "3-post contrarian thread",
      lifecycle: "peak",
      platforms: ["x", "threads"],
      savesLift: "+31%",
      assetDefault: "auto",
      structureDefault: "thread",
      spec: "Sharp claim → proof breakdown → first-comment link",
      updatedAt: now,
    },
    {
      id: "f5",
      name: "10-slide generic tip carousel",
      lifecycle: "stale",
      platforms: ["linkedin"],
      savesLift: "-48%",
      assetDefault: "auto",
      structureDefault: "carousel",
      spec: "Trailing 14d saves dropped below baseline",
      updatedAt: now,
    },
    {
      id: "f6",
      name: "Stock quote graphic",
      lifecycle: "retired",
      platforms: ["linkedin"],
      savesLift: "-62%",
      assetDefault: "auto",
      structureDefault: "single",
      spec: "Retired automatically by @social-researcher",
      updatedAt: now,
    },
  ];

  const hooks = [
    {
      id: "h1",
      pattern:
        "We asked 40 contractors what broke their week — 37 said the same thing:",
      tag: "Data",
      lift: "4.1x",
      platforms: ["linkedin", "x"],
    },
    {
      id: "h2",
      pattern:
        "Unpopular take: faster APIs didn’t lift checkout — clickable upgrades did.",
      tag: "Contrarian",
      lift: "3.6x",
      platforms: ["x", "linkedin"],
    },
    {
      id: "h3",
      pattern:
        "Watch a $48k kitchen quote go from walk-through to paid deposit in 58s.",
      tag: "Proof",
      lift: "4.4x",
      platforms: ["tiktok", "linkedin", "instagram"],
    },
    {
      id: "h4",
      pattern:
        "Homeowners upgrade themselves 38% of the time when you let them click.",
      tag: "Myth bust",
      lift: "3.9x",
      platforms: ["linkedin", "x", "threads"],
    },
  ];

  const topics = [
    {
      id: "t1",
      title: "Sunday quoting burnout",
      heat: "Hot",
      productTie: "60s interactive quotes",
      angle:
        "Contractors lose bids because building spreadsheet quotes takes 4 days.",
      source: "Sales calls",
    },
    {
      id: "t2",
      title: "Self-serve homeowner upgrades",
      heat: "Rising",
      productTie: "Clickable upgrades (+24%)",
      angle:
        "Homeowners toggle cabinetry & tile options live without awkward upsells.",
      source: "Ad AD-109",
    },
    {
      id: "t3",
      title: "Instant deposit vs checks",
      heat: "Hot",
      productTie: "E-sign + Stripe deposit",
      angle:
        "Collecting deposits inside the quote link before leaving the driveway kills ghosting.",
      source: "PR #412",
    },
    {
      id: "t4",
      title: "Jobsite offline reliability",
      heat: "Rising",
      productTie: "<16ms offline iPad",
      angle:
        "Field software fails when LTE drops — offline-first edits protect trust on site.",
      source: "Changelog",
    },
  ];

  const watchlist = [
    {
      id: "w1",
      handle: "@MattBuildShow",
      platform: "linkedin",
      baseline: "2.1k",
      outlierViews: "38.4k",
      mult: "18x",
      extractedFormat: "Annotated jobsite cost card",
      extractedHook:
        "Everyone quotes kitchens wrong — here’s the $6,400 item they miss:",
      extracted: false,
    },
    {
      id: "w2",
      handle: "@BuilderBen",
      platform: "x",
      baseline: "900",
      outlierViews: "13.2k",
      mult: "14x",
      extractedFormat: "Estimate receipt comparison",
      extractedHook: "Before vs after ditching Word doc proposals:",
      extracted: false,
    },
    {
      id: "w3",
      handle: "@AustinRemodelCo",
      platform: "tiktok",
      baseline: "3.4k",
      outlierViews: "41.0k",
      mult: "12x",
      extractedFormat: "18s truck-dash POV",
      extractedHook: "Client asked for the price in the driveway. Watch this.",
      extracted: true,
    },
  ];

  const brandAccounts = [
    {
      platform: "linkedin",
      handle: "company/bolsterbuilt",
      connected: true,
      vaultScoped: true,
    },
    {
      platform: "x",
      handle: "@BolsterBuilt",
      connected: true,
      vaultScoped: true,
    },
    {
      platform: "instagram",
      handle: "@bolsterbuilt",
      connected: true,
      vaultScoped: true,
    },
    {
      platform: "tiktok",
      handle: "@bolsterbuilt",
      connected: true,
      vaultScoped: true,
    },
    {
      platform: "youtube",
      handle: "@BolsterBuilt",
      connected: true,
      vaultScoped: true,
    },
    {
      platform: "threads",
      handle: "@bolsterbuilt",
      connected: false,
      vaultScoped: true,
    },
  ];

  const posts = annotateSimilarityWarnings([
    {
      id: "sp-1",
      taskKind: "post",
      personId: "sarah",
      personName: "Sarah Chen",
      platform: "linkedin",
      campaign: "Q1 Checkout",
      whenLabel: "Today at 9:00 AM",
      day: "Mon",
      time: "9:00a",
      status: "assigned",
      source: "@social-manager",
      structure: "carousel",
      formatId: "f2",
      topicId: "t1",
      hookId: "h1",
      firstComment: `https://${cleanDomain}/demo?ref=sarah`,
      slides: [
        {
          title: "Why contractors lose bids Sunday night",
          body: "4 days waiting on a static PDF kills momentum.",
        },
        {
          title: "The 58-second interactive quote",
          body: "Homeowner taps upgrades live on their phone.",
        },
        {
          title: "Embedded e-sign + Stripe deposit",
          body: "Oakridge closed a $48k kitchen in the driveway.",
        },
        { title: "See an interactive quote", body: "Link in first comment." },
      ],
      asset: { mode: "auto", kind: "PDF Carousel · 4 slides" },
      text: "We asked 40 contractors what broke their week — 37 said the same thing: quoting kitchens at 9 PM on Sunday.\n\nSwipe through the shift from 4-day PDFs to 58-second interactive deposits.",
      updatedAt: now,
    },
    {
      id: "sp-reply-1",
      taskKind: "reply",
      personId: "sarah",
      personName: "Sarah Chen",
      platform: "linkedin",
      campaign: "Golden hour",
      whenLabel: "Reply · 14m left",
      day: "Mon",
      time: "9:35a",
      status: "assigned",
      source: "@social-manager",
      structure: "single",
      targetAuthor: "@MattBuildShow",
      targetUrl: "https://www.linkedin.com/feed/",
      targetContext:
        "“Still shocked how many remodelers wait 5 days to send a kitchen quote…”",
      text: "Spot on — saw the same across 40 GCs. Cutting turnaround under 2 minutes with live upgrades moved close rate way more than discounting.",
      updatedAt: now,
    },
    {
      id: "sp-2",
      taskKind: "post",
      personId: "sarah",
      personName: "Sarah Chen",
      platform: "x",
      campaign: "Q1 Checkout",
      whenLabel: "Today at 2:30 PM",
      day: "Mon",
      time: "2:30p",
      status: "assigned",
      source: "@social-manager",
      structure: "thread",
      formatId: "f4",
      topicId: "t2",
      hookId: "h2",
      firstComment: `https://${cleanDomain}/changelog?ref=sarah`,
      thread: [
        "1/ Unpopular engineering take: the best checkout lift wasn’t a faster API — it was letting homeowners toggle upgrades themselves.",
        "2/ Static PDFs force a 4-day revision loop. Clickable checkboxes let buyers upgrade themselves 38% of the time.",
        "3/ Built optimistic <16ms recalculation so shaky jobsite LTE never shows a spinner.",
      ],
      asset: null,
      text: "1/ Unpopular engineering take: the best checkout lift wasn’t a faster API — it was letting homeowners toggle upgrades themselves.",
      updatedAt: now,
    },
    {
      id: "sp-3",
      taskKind: "post",
      personId: "sarah",
      personName: "Sarah Chen",
      platform: "threads",
      campaign: "Field Speed",
      whenLabel: "Tomorrow at 10:15 AM",
      day: "Tue",
      time: "10:15a",
      status: "assigned",
      source: "@social-manager",
      structure: "single",
      formatId: "f3",
      topicId: "t4",
      hookId: "h4",
      firstComment: "",
      asset: {
        mode: "shoot",
        cue: "15s vertical at desk showing iPad quote working in Airplane Mode",
        shotLength: "15s · 9:16",
        uploaded: false,
      },
      text: "One rule on our estimating UI: every price update settles in <16ms even when jobsite LTE drops.",
      updatedAt: now,
    },
    {
      id: "sp-4",
      taskKind: "post",
      personId: "sarah",
      personName: "Sarah Chen",
      platform: "linkedin",
      campaign: "Customer Wins",
      whenLabel: "Yesterday · 11:00 AM",
      day: "Fri",
      time: "11:00a",
      status: "posted",
      source: "Elena",
      structure: "single",
      formatId: "f1",
      topicId: "t3",
      hookId: "h3",
      metrics: { saves: 64, replies: 19, leads: 4 },
      asset: {
        mode: "auto",
        kind: "Graphic · 4:5",
        leftTitle: "Net-30 invoice",
        leftStat: "11d wait",
        rightTitle: "Deposit in quote",
        rightStat: "Paid on-site",
      },
      text: "When we added live deposit confirmation inside the quote link, Oakridge Remodeling closed a $48k kitchen before leaving the driveway.",
      updatedAt: now,
    },
    {
      id: "sp-brand-1",
      taskKind: "post",
      personId: "brand",
      personName: "@BolsterBuilt",
      platform: "linkedin",
      campaign: "Q1 Checkout",
      whenLabel: "Mon at 8:00 AM",
      day: "Mon",
      time: "8:00a",
      status: "posted",
      source: "Elena",
      structure: "carousel",
      formatId: "f2",
      metrics: { saves: 142, replies: 31, leads: 9 },
      text: "Introducing interactive quote upgrades + instant Stripe deposits in Bolster Release 1010.",
      updatedAt: now,
    },
    {
      id: "sp-priya-1",
      taskKind: "post",
      personId: "priya",
      personName: "Priya Patel",
      platform: "linkedin",
      campaign: "Q1 Checkout",
      whenLabel: "Mon at 10:45 AM",
      day: "Mon",
      time: "10:45a",
      status: "posted",
      source: "@social-manager",
      structure: "single",
      formatId: "f1",
      metrics: { saves: 118, replies: 27, leads: 7 },
      text: "Contractors don’t lose jobs on price. They lose jobs Sunday night building spreadsheet quotes.",
      updatedAt: now,
    },
    {
      id: "sp-marcus-1",
      taskKind: "post",
      personId: "marcus",
      personName: "Marcus Reed",
      platform: "instagram",
      campaign: "Customer Wins",
      whenLabel: "Tue at 4:30 PM",
      day: "Tue",
      time: "4:30p",
      status: "assigned",
      source: "@social-manager",
      structure: "single",
      formatId: "f3",
      asset: {
        mode: "shoot",
        cue: "20s truck-cab vertical showing bath upgrade toggle",
        shotLength: "20s · 9:16",
        uploaded: false,
      },
      text: "Walked a full bath remodel in Austin. Homeowner picked matte black fixtures on the tablet and locked the deposit.",
      updatedAt: now,
    },
    {
      id: "sp-elena-overlap",
      taskKind: "post",
      personId: "elena",
      personName: "Elena Brooks",
      platform: "linkedin",
      campaign: "Q1 Checkout",
      whenLabel: "Mon at 11:05 AM",
      day: "Mon",
      time: "11:05a",
      status: "draft",
      source: "@social-manager",
      structure: "single",
      formatId: "f1",
      text: "Contractors don’t lose jobs on price — they lose them Sunday night building spreadsheet quotes.",
      updatedAt: now,
    },
  ]);

  const routines = [
    {
      id: "sr-1",
      agent: "@social-researcher",
      name: "Watchlist & format radar",
      cadence: "Daily 6am",
      enabled: true,
      status: "1 new · 1 stale",
      lastRunAt: now,
    },
    {
      id: "sr-2",
      agent: "@social-manager",
      name: "Mix & stagger waves",
      cadence: "Mon & Thu 8am",
      enabled: true,
      status: "4 sent · ≥90m gap",
      lastRunAt: now,
    },
    {
      id: "sr-3",
      agent: "@social-manager",
      name: "Golden-hour replies",
      cadence: "Every 30m",
      enabled: true,
      status: "1 queued",
      lastRunAt: now,
    },
  ];

  return { formats, hooks, topics, watchlist, brandAccounts, posts, routines };
}

const STARTER_PROFILES = {
  priya: {
    accounts: [
      { platform: "linkedin", handle: "in/priyapatel", connected: true },
      { platform: "x", handle: "@priyabuilds", connected: true },
      { platform: "youtube", handle: "@priyapatel", connected: true },
      { platform: "instagram", handle: "", connected: false },
      { platform: "tiktok", handle: "", connected: false },
      { platform: "threads", handle: "", connected: false },
    ],
    voiceSummary: "Founder · Direct",
    voiceRules: [
      "Lead with founder conviction, zero corporate filler",
      "Frame every post around customer Sunday-night pain",
      "Keep LinkedIn openings under 14 words",
      "Always place demo links in first comment",
    ],
    weeklyCap: 3,
  },
  sarah: {
    accounts: [
      { platform: "linkedin", handle: "in/sarahchen", connected: true },
      { platform: "x", handle: "@sarahbuilds", connected: true },
      { platform: "threads", handle: "@sarahbuilds", connected: true },
      { platform: "instagram", handle: "", connected: false },
      { platform: "tiktok", handle: "", connected: false },
      { platform: "youtube", handle: "", connected: false },
    ],
    voiceSummary: "Technical builder",
    voiceRules: [
      "Short 2-line paragraphs, direct engineering tone",
      "No exclamation marks or buzzwords (“revolutionary”)",
      "Lead with concrete metrics (<16ms, 58s)",
    ],
    weeklyCap: 2,
  },
  elena: {
    accounts: [
      { platform: "linkedin", handle: "in/elenabrooks", connected: true },
      { platform: "x", handle: "@elenagrowth", connected: true },
      { platform: "instagram", handle: "@elenabrooks", connected: true },
      { platform: "tiktok", handle: "@elenagrowth", connected: true },
      { platform: "youtube", handle: "", connected: false },
      { platform: "threads", handle: "", connected: false },
    ],
    voiceSummary: "Tactical playbook",
    voiceRules: [
      "Use numbered breakdowns with concrete conversion lifts",
      "Share teardown screenshots and before/after math",
    ],
    weeklyCap: 4,
  },
  marcus: {
    accounts: [
      { platform: "linkedin", handle: "in/marcusreed", connected: true },
      { platform: "instagram", handle: "@marcusfieldops", connected: true },
      { platform: "x", handle: "", connected: false },
      { platform: "tiktok", handle: "", connected: false },
      { platform: "youtube", handle: "", connected: false },
      { platform: "threads", handle: "", connected: false },
    ],
    voiceSummary: "Jobsite practical",
    voiceRules: [
      "Talk like you're standing on a jobsite with a builder",
      "Skip SaaS jargon — focus on winning bids and getting paid",
    ],
    weeklyCap: 2,
  },
};

function defaultProfileFor(userId) {
  const seed = STARTER_PROFILES[userId];
  if (seed) {
    return {
      userId,
      accounts: seed.accounts,
      voiceSummary: seed.voiceSummary,
      voiceRules: seed.voiceRules,
      weeklyCap: seed.weeklyCap,
      updatedAt: new Date().toISOString(),
    };
  }
  return {
    userId,
    accounts: SOCIAL_PLATFORMS.map((platform) => ({
      platform,
      handle: "",
      connected: false,
    })),
    voiceSummary: "Direct & authentic",
    voiceRules: [],
    weeklyCap: 2,
    updatedAt: new Date().toISOString(),
  };
}

function toHub(row) {
  if (!row) return null;
  const posts = annotateSimilarityWarnings(parseJson(row.posts_json, []));
  return {
    id: row.id,
    name: row.name,
    domain: row.domain || "bolsterbuilt.com",
    brandHandle: row.brand_handle || "@BolsterBuilt",
    status: row.status || "active",
    formats: parseJson(row.formats_json, []),
    hooks: parseJson(row.hooks_json, []),
    topics: parseJson(row.topics_json, []),
    watchlist: parseJson(row.watchlist_json, []),
    posts,
    routines: parseJson(row.routines_json, []),
    brandAccounts: parseJson(row.brand_accounts_json, []),
    ownerId: row.owner_id,
    visibility: row.visibility === "private" ? "private" : "company",
    members: parseJson(row.members_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function canSeeSocialHub(hub, personId) {
  if (!hub) return false;
  if (hub.visibility === "company") return true;
  if (!personId || hub.ownerId === personId) return true;
  return (hub.members || []).some((m) => m.personId === personId);
}

export function summarizeSocialHub(hub, forUserId = null) {
  const pendingAll = (hub.posts || []).filter((p) => p.status === "assigned");
  const myPending = forUserId
    ? pendingAll.filter((p) => p.personId === forUserId).length
    : pendingAll.length;
  const postedCount = (hub.posts || []).filter(
    (p) => p.status === "posted",
  ).length;
  const risingFormats = (hub.formats || []).filter(
    (f) => f.lifecycle === "new" || f.lifecycle === "rising",
  ).length;
  return {
    id: hub.id,
    name: hub.name,
    domain: hub.domain,
    brandHandle: hub.brandHandle,
    status: hub.status,
    visibility: hub.visibility,
    ownerId: hub.ownerId,
    myPendingCount: myPending,
    totalPendingCount: pendingAll.length,
    postedCount,
    risingFormats,
    updatedAt: hub.updatedAt,
  };
}

export function createSocialStore(adapter) {
  return {
    async listFor(personId) {
      let rows = await adapter.queryAll(
        "SELECT * FROM hq_social_hubs ORDER BY updated_at DESC",
      );
      if (rows.length === 0) {
        await this.create({
          name: "Social",
          domain: "bolsterbuilt.com",
          brandHandle: "@BolsterBuilt",
          ownerId: personId || "elena",
          visibility: "company",
          withStarterData: true,
        });
        rows = await adapter.queryAll(
          "SELECT * FROM hq_social_hubs ORDER BY updated_at DESC",
        );
      }
      return rows.map(toHub).filter((h) => canSeeSocialHub(h, personId));
    },

    async get(id) {
      const row = await adapter.queryOne(
        "SELECT * FROM hq_social_hubs WHERE id = ?",
        [id],
      );
      return toHub(row);
    },

    async create({
      name,
      domain = "bolsterbuilt.com",
      brandHandle = "@BolsterBuilt",
      ownerId = "elena",
      visibility = "company",
      members = [],
      withStarterData = true,
    }) {
      const id = `soc-${crypto.randomBytes(6).toString("hex")}`;
      const now = new Date().toISOString();
      const seed = withStarterData
        ? buildStarterSocialData(domain)
        : {
            formats: [],
            hooks: [],
            topics: [],
            watchlist: [],
            brandAccounts: SOCIAL_PLATFORMS.map((platform) => ({
              platform,
              handle: "",
              connected: false,
              vaultScoped: true,
            })),
            posts: [],
            routines: [],
          };

      await adapter.exec(
        `INSERT INTO hq_social_hubs (
          id, name, domain, brand_handle, status,
          formats_json, hooks_json, topics_json, watchlist_json,
          posts_json, routines_json, brand_accounts_json,
          owner_id, visibility, members_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          name,
          domain,
          brandHandle,
          JSON.stringify(seed.formats),
          JSON.stringify(seed.hooks),
          JSON.stringify(seed.topics),
          JSON.stringify(seed.watchlist),
          JSON.stringify(seed.posts),
          JSON.stringify(seed.routines),
          JSON.stringify(seed.brandAccounts),
          ownerId,
          visibility === "private" ? "private" : "company",
          JSON.stringify(members),
          now,
          now,
        ],
      );
      return this.get(id);
    },

    async save(id, patch) {
      const cur = await this.get(id);
      if (!cur) return null;
      const now = new Date().toISOString();
      const next = {
        ...cur,
        ...patch,
        posts: annotateSimilarityWarnings(patch.posts ?? cur.posts),
        updatedAt: now,
      };
      await adapter.exec(
        `UPDATE hq_social_hubs SET
          name = ?, domain = ?, brand_handle = ?, status = ?,
          formats_json = ?, hooks_json = ?, topics_json = ?, watchlist_json = ?,
          posts_json = ?, routines_json = ?, brand_accounts_json = ?,
          visibility = ?, members_json = ?, updated_at = ?
         WHERE id = ?`,
        [
          next.name,
          next.domain,
          next.brandHandle,
          next.status,
          JSON.stringify(next.formats),
          JSON.stringify(next.hooks),
          JSON.stringify(next.topics),
          JSON.stringify(next.watchlist),
          JSON.stringify(next.posts),
          JSON.stringify(next.routines),
          JSON.stringify(next.brandAccounts),
          next.visibility,
          JSON.stringify(next.members),
          now,
          id,
        ],
      );
      return this.get(id);
    },

    async remove(id) {
      await adapter.exec("DELETE FROM hq_social_hubs WHERE id = ?", [id]);
    },

    /** Strictly private profile for `userId` — never exposed verbatim to managers. */
    async getPrivateProfile(userId) {
      const row = await adapter.queryOne(
        "SELECT * FROM hq_social_profiles WHERE user_id = ?",
        [userId],
      );
      if (!row) {
        const def = defaultProfileFor(userId);
        await this.savePrivateProfile(userId, def);
        return def;
      }
      return {
        userId: row.user_id,
        accounts: parseJson(row.accounts_json, []),
        voiceSummary: row.voice_summary || "Direct & authentic",
        voiceRules: parseJson(row.voice_rules_json, []),
        weeklyCap: Number(row.weekly_cap || 2),
        updatedAt: row.updated_at,
      };
    },

    async savePrivateProfile(userId, patch) {
      const existing = await adapter.queryOne(
        "SELECT * FROM hq_social_profiles WHERE user_id = ?",
        [userId],
      );
      const base = existing
        ? {
            accounts: parseJson(existing.accounts_json, []),
            voiceSummary: existing.voice_summary,
            voiceRules: parseJson(existing.voice_rules_json, []),
            weeklyCap: Number(existing.weekly_cap || 2),
          }
        : defaultProfileFor(userId);
      const next = {
        accounts: patch.accounts ?? base.accounts,
        voiceSummary: patch.voiceSummary ?? base.voiceSummary,
        voiceRules: (patch.voiceRules ?? base.voiceRules).slice(0, 16),
        weeklyCap: Math.max(
          1,
          Math.min(14, Number(patch.weeklyCap ?? base.weeklyCap)),
        ),
      };
      const now = new Date().toISOString();
      if (existing) {
        await adapter.exec(
          `UPDATE hq_social_profiles SET accounts_json = ?, voice_summary = ?, voice_rules_json = ?, weekly_cap = ?, updated_at = ? WHERE user_id = ?`,
          [
            JSON.stringify(next.accounts),
            next.voiceSummary,
            JSON.stringify(next.voiceRules),
            next.weeklyCap,
            now,
            userId,
          ],
        );
      } else {
        await adapter.exec(
          `INSERT INTO hq_social_profiles (user_id, accounts_json, voice_summary, voice_rules_json, weekly_cap, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
          [
            userId,
            JSON.stringify(next.accounts),
            next.voiceSummary,
            JSON.stringify(next.voiceRules),
            next.weeklyCap,
            now,
          ],
        );
      }
      return { userId, ...next, updatedAt: now };
    },

    /** Privacy-safe roster summary for managers: readiness booleans + counts ONLY (zero credentials/handles/rules text). */
    async buildRedactedRoster(hub, people = []) {
      const roster = [];
      const brandPosts = (hub.posts || []).filter(
        (p) => p.personId === "brand",
      );
      roster.push({
        id: "brand",
        kind: "brand",
        name: hub.brandHandle || "@BolsterBuilt",
        role: "Brand · Vault",
        initials: "B",
        connectedPlatforms: (hub.brandAccounts || [])
          .filter((a) => a.connected)
          .map((a) => a.platform),
        voiceSummary: "Release 1010",
        voiceRuleCount: 5,
        weeklyCap: 10,
        weeklyUsed: brandPosts.filter((p) => p.status !== "skipped").length,
        saves: brandPosts.reduce(
          (s, p) => s + Number(p.metrics?.saves || 0),
          0,
        ),
        leads: brandPosts.reduce(
          (s, p) => s + Number(p.metrics?.leads || 0),
          0,
        ),
      });

      const list = people.length
        ? people
        : [
            { id: "priya", name: "Priya Patel", role: "CEO", initials: "PP" },
            {
              id: "sarah",
              name: "Sarah Chen",
              role: "Lead engineer",
              initials: "SC",
            },
            {
              id: "elena",
              name: "Elena Brooks",
              role: "Growth",
              initials: "EB",
            },
            {
              id: "marcus",
              name: "Marcus Reed",
              role: "Field ops",
              initials: "MR",
            },
            { id: "devon", name: "Devon Park", role: "Sales", initials: "DP" },
          ];

      for (const p of list) {
        const prof = await this.getPrivateProfile(p.id);
        const userPosts = (hub.posts || []).filter(
          (post) => post.personId === p.id && post.taskKind !== "reply",
        );
        roster.push({
          id: p.id,
          kind: "person",
          name: p.name,
          role: p.role || "Team",
          initials:
            p.initials ||
            p.name
              .split(/\s+/)
              .map((w) => w[0])
              .join("")
              .slice(0, 2)
              .toUpperCase(),
          connectedPlatforms: (prof.accounts || [])
            .filter((a) => a.connected)
            .map((a) => a.platform),
          voiceSummary: prof.voiceSummary,
          voiceRuleCount: (prof.voiceRules || []).length,
          weeklyCap: prof.weeklyCap,
          weeklyUsed: userPosts.filter((x) => x.status !== "skipped").length,
          saves: userPosts.reduce(
            (s, x) => s + Number(x.metrics?.saves || 0),
            0,
          ),
          leads: userPosts.reduce(
            (s, x) => s + Number(x.metrics?.leads || 0),
            0,
          ),
        });
      }
      return roster;
    },
  };
}
