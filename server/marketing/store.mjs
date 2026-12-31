import crypto from "node:crypto";

export const AD_PLATFORMS = [
  "meta",
  "google",
  "bing",
  "x",
  "tiktok",
  "linkedin",
  "youtube",
];

export const CREATIVE_STAGES = [
  "brief",
  "script",
  "produce",
  "edit",
  "qa",
  "live",
  "winner",
  "killed",
];

/** Ensures `hq_marketing_hubs` and `hq_marketing_events` exist on SQLite & PostgreSQL. */
export async function ensureMarketingSchema(adapter) {
  await adapter.exec(`
    CREATE TABLE IF NOT EXISTS hq_marketing_hubs (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      domain TEXT NOT NULL DEFAULT '',
      product_id TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      monthly_budget_usd REAL NOT NULL DEFAULT 25000,
      target_roas REAL NOT NULL DEFAULT 3.2,
      target_cac_usd REAL NOT NULL DEFAULT 140,
      auto_scale_limit_usd REAL NOT NULL DEFAULT 500,
      accounts_json TEXT NOT NULL DEFAULT '[]',
      campaigns_json TEXT NOT NULL DEFAULT '[]',
      creatives_json TEXT NOT NULL DEFAULT '[]',
      swipes_json TEXT NOT NULL DEFAULT '[]',
      objections_json TEXT NOT NULL DEFAULT '[]',
      partners_json TEXT NOT NULL DEFAULT '[]',
      rules_json TEXT NOT NULL DEFAULT '[]',
      rule_runs_json TEXT NOT NULL DEFAULT '[]',
      commission_config_json TEXT NOT NULL DEFAULT '{}',
      owner_id TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'company',
      members_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  await adapter.exec(`
    CREATE TABLE IF NOT EXISTS hq_marketing_events (
      id TEXT PRIMARY KEY,
      hub_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      session_id TEXT NOT NULL DEFAULT '',
      click_id TEXT NOT NULL DEFAULT '',
      click_source TEXT NOT NULL DEFAULT '',
      utm_source TEXT NOT NULL DEFAULT '',
      utm_campaign TEXT NOT NULL DEFAULT '',
      utm_content TEXT NOT NULL DEFAULT '',
      ref_code TEXT NOT NULL DEFAULT '',
      revenue_usd REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'USD',
      emq_score REAL NOT NULL DEFAULT 8.5,
      payload_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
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

export function buildStarterMarketingData(name, domain = "bolsterbuilt.com") {
  const now = new Date().toISOString();
  const baseDomain =
    domain.replace(/^https?:\/\//, "").replace(/\/$/, "") || "bolsterbuilt.com";

  const accounts = [
    {
      id: "acc-meta",
      platform: "meta",
      name: "Meta Business · Bolster Main",
      accountId: "act_884102944",
      status: "connected",
      capiEnabled: true,
      pixelId: "px_meta_90412",
      monthlySpend: 9420,
      lastSyncAt: now,
    },
    {
      id: "acc-google",
      platform: "google",
      name: "Google Ads · Search & YouTube",
      accountId: "412-890-3318",
      status: "connected",
      capiEnabled: true,
      pixelId: "AW-11048291",
      monthlySpend: 6840,
      lastSyncAt: now,
    },
    {
      id: "acc-bing",
      platform: "bing",
      name: "Microsoft / Bing Ads · High-Intent",
      accountId: "BING-772910",
      status: "connected",
      capiEnabled: true,
      pixelId: "uet_448912",
      monthlySpend: 2150,
      lastSyncAt: now,
    },
    {
      id: "acc-x",
      platform: "x",
      name: "X Ads · Founder & Trades Feed",
      accountId: "18ce55k9x1",
      status: "connected",
      capiEnabled: false,
      pixelId: "tw_o92ks",
      monthlySpend: 1620,
      lastSyncAt: now,
    },
    {
      id: "acc-tiktok",
      platform: "tiktok",
      name: "TikTok Ads · UGC Jobsite Spark",
      accountId: "73190482112",
      status: "connected",
      capiEnabled: true,
      pixelId: "tt_88120a",
      monthlySpend: 3180,
      lastSyncAt: now,
    },
    {
      id: "acc-linkedin",
      platform: "linkedin",
      name: "LinkedIn Ads · Commercial GCs",
      accountId: "510293841",
      status: "disconnected",
      capiEnabled: false,
      pixelId: "",
      monthlySpend: 0,
      lastSyncAt: null,
    },
    {
      id: "acc-youtube",
      platform: "youtube",
      name: "YouTube In-Stream & Shorts",
      accountId: "YT-412-890",
      status: "connected",
      capiEnabled: true,
      pixelId: "AW-11048291",
      monthlySpend: 1940,
      lastSyncAt: now,
    },
  ];

  const campaigns = [
    {
      id: "cmp-meta-ugc",
      name: "Meta · Advantage+ UGC Jobsite Quotes",
      platform: "meta",
      objective: "Conversions",
      status: "active",
      dailyBudgetUsd: 420,
      spendUsd: 5840,
      impressions: 342000,
      clicks: 9410,
      conversions: 58,
      revenueUsd: 24940,
      platformRoas: 4.82,
      attributedRoas: 4.27,
      cpaUsd: 100.69,
      creativeIds: ["cr-1", "cr-2"],
    },
    {
      id: "cmp-meta-retarget",
      name: "Meta · 14d Demo & Pricing Retargeting",
      platform: "meta",
      objective: "Retargeting",
      status: "active",
      dailyBudgetUsd: 180,
      spendUsd: 3580,
      impressions: 128000,
      clicks: 4120,
      conversions: 31,
      revenueUsd: 13020,
      platformRoas: 4.15,
      attributedRoas: 3.64,
      cpaUsd: 115.48,
      creativeIds: ["cr-3"],
    },
    {
      id: "cmp-google-search",
      name: "Google · High-Intent Contractor Estimating Search",
      platform: "google",
      objective: "Search",
      status: "active",
      dailyBudgetUsd: 290,
      spendUsd: 6840,
      impressions: 91200,
      clicks: 5490,
      conversions: 64,
      revenueUsd: 29440,
      platformRoas: 4.61,
      attributedRoas: 4.3,
      cpaUsd: 106.88,
      creativeIds: ["cr-4"],
    },
    {
      id: "cmp-bing-exact",
      name: "Microsoft / Bing · Exact Match Remodel Software",
      platform: "bing",
      objective: "Search",
      status: "active",
      dailyBudgetUsd: 95,
      spendUsd: 2150,
      impressions: 42400,
      clicks: 2380,
      conversions: 23,
      revenueUsd: 10350,
      platformRoas: 5.05,
      attributedRoas: 4.81,
      cpaUsd: 93.48,
      creativeIds: ["cr-4"],
    },
    {
      id: "cmp-x-founder",
      name: "X · Founder Loom Breakdown Thread Promoted",
      platform: "x",
      objective: "Traffic & Trials",
      status: "active",
      dailyBudgetUsd: 80,
      spendUsd: 1620,
      impressions: 215000,
      clicks: 3890,
      conversions: 11,
      revenueUsd: 4620,
      platformRoas: 3.25,
      attributedRoas: 2.85,
      cpaUsd: 147.27,
      creativeIds: ["cr-5"],
    },
    {
      id: "cmp-tiktok-spark",
      name: "TikTok · Spark Ads Field Demo Tests",
      platform: "tiktok",
      objective: "Conversions",
      status: "active",
      dailyBudgetUsd: 150,
      spendUsd: 3180,
      impressions: 412000,
      clicks: 7650,
      conversions: 27,
      revenueUsd: 11340,
      platformRoas: 4.1,
      attributedRoas: 3.57,
      cpaUsd: 117.78,
      creativeIds: ["cr-1", "cr-6"],
    },
    {
      id: "cmp-yt-shorts",
      name: "YouTube · 30s Split-Screen Takeoff Demo",
      platform: "youtube",
      objective: "Video Conversions",
      status: "active",
      dailyBudgetUsd: 110,
      spendUsd: 1940,
      impressions: 184000,
      clicks: 2640,
      conversions: 16,
      revenueUsd: 7040,
      platformRoas: 3.92,
      attributedRoas: 3.63,
      cpaUsd: 121.25,
      creativeIds: ["cr-2"],
    },
  ];

  const creatives = [
    {
      id: "cr-1",
      code: "AD-104",
      title: "60-Second Truck-Cab Estimate (Split Screen)",
      stage: "winner",
      format: "UGC Video",
      productionMode: "ugc",
      angle: "Stop losing Sundays to spreadsheet quotes",
      owner: "Elena Brooks",
      creator: "Jake Miller (GC Creator)",
      ratios: ["9:16", "4:5"],
      platforms: ["meta", "tiktok"],
      parentId: null,
      iterationNote: "Original hero concept",
      landingUrl: `https://${baseDomain}/demo`,
      cta: "Book 10-min walkthrough",
      hooks: [
        {
          id: "h-1a",
          label: "Hook A · Pattern interrupt",
          visual: "Close-up ripping up paper estimate pad on truck dash",
          line: "If you're still quoting kitchens at 9 PM on Sunday, watch this.",
          overlay: "STOP QUOTING ON SUNDAYS",
          hookRate: 44.2,
        },
        {
          id: "h-1b",
          label: "Hook B · Numbers callout",
          visual: "Timer overlay counting up to 00:58 while tapping room specs",
          line: "Watch me price a $48,000 kitchen remodel before I leave the driveway.",
          overlay: "$48K QUOTE IN 58 SECONDS",
          hookRate: 41.8,
        },
        {
          id: "h-1c",
          label: "Hook C · Pain mirror",
          visual: "Homeowner asking 'when can you send the price?'",
          line: "The fastest contractor to send a clean quote wins 70% of jobs.",
          overlay: "FIRST QUOTE WINS",
          hookRate: 36.4,
        },
      ],
      shots: [
        {
          id: "s-1",
          timecode: "0:00–0:03",
          visual: "Truck cab hook shot + audio snap",
          notes: "Shoot 3 hook takes back-to-back",
          done: true,
        },
        {
          id: "s-2",
          timecode: "0:03–0:14",
          visual:
            "Over-the-shoulder iPad screen recording of live interactive quote",
          notes: "Show optional upgrades toggling price live",
          done: true,
        },
        {
          id: "s-3",
          timecode: "0:14–0:24",
          visual: "Homeowner e-sign confirmation notification + deposit paid",
          notes: "Zoom into Stripe deposit badge",
          done: true,
        },
        {
          id: "s-4",
          timecode: "0:24–0:30",
          visual: "Direct-to-camera CTA with logo end card",
          notes: "Keep energy conversational, no teleprompter stiffness",
          done: true,
        },
      ],
      metrics: {
        spendUsd: 4920,
        revenueUsd: 22630,
        roas: 4.6,
        cpaUsd: 94.6,
        ctr: 3.12,
        hookRate: 43.4,
        holdRate: 49.2,
        frequency: 2.1,
        conversions: 52,
      },
      updatedAt: now,
    },
    {
      id: "cr-2",
      code: "AD-109",
      title: "Interactive Upgrades = +24% Higher Ticket",
      stage: "live",
      format: "Product Demo",
      productionMode: "ai",
      angle: "Let homeowners upgrade themselves without awkward upsells",
      owner: "@marketing",
      creator: "AI Video Studio + Screen Capture",
      ratios: ["9:16", "16:9", "1:1"],
      platforms: ["meta", "youtube"],
      parentId: null,
      iterationNote: "High hold rate — candidate for sharper hook v2",
      landingUrl: `https://${baseDomain}/interactive-quotes`,
      cta: "See interactive quote live",
      hooks: [
        {
          id: "h-2a",
          label: "Hook A · UI Reveal",
          visual:
            "Clean zoom onto interactive checkbox adding $8,400 cabinetry upgrade",
          line: "Homeowners upgrade themselves 38% of the time when you let them click.",
          overlay: "+24% AVG JOB SIZE",
          hookRate: 21.8,
        },
        {
          id: "h-2b",
          label: "Hook B · Before/After PDF",
          visual: "Boring grey PDF sliding away to reveal interactive quote",
          line: "Static PDF estimates are silently costing you $100K a year.",
          overlay: "PDF vs INTERACTIVE",
          hookRate: 24.1,
        },
      ],
      shots: [
        {
          id: "s-21",
          timecode: "0:00–0:03",
          visual: "Hook contrast split-screen",
          notes: "Test bolder motion graphic opening",
          done: true,
        },
        {
          id: "s-22",
          timecode: "0:03–0:18",
          visual: "Live option picker toggling Good / Better / Best",
          notes: "Highlight real-time total climbing",
          done: true,
        },
        {
          id: "s-23",
          timecode: "0:18–0:28",
          visual: "Revenue chart + contractor quote testimonial",
          notes: "Subtitle synced with kinetic highlight",
          done: true,
        },
      ],
      metrics: {
        spendUsd: 2860,
        revenueUsd: 11154,
        roas: 3.9,
        cpaUsd: 114.4,
        ctr: 2.34,
        hookRate: 22.4,
        holdRate: 51.8,
        frequency: 1.9,
        conversions: 25,
      },
      updatedAt: now,
    },
    {
      id: "cr-3",
      code: "AD-112",
      title: "Founder Objection Buster: 'Too Busy to Switch'",
      stage: "live",
      format: "Founder Talking Head",
      productionMode: "ugc",
      angle: "14-day done-for-you pricebook migration",
      owner: "Priya Patel",
      creator: "Founder Studio Cam",
      ratios: ["4:5", "1:1"],
      platforms: ["meta"],
      parentId: null,
      iterationNote: "Retargeting sequence — frequency climbing",
      landingUrl: `https://${baseDomain}/migration`,
      cta: "Claim free migration",
      hooks: [
        {
          id: "h-3a",
          label: "Hook A · Direct callout",
          visual: "Founder holding printed Excel spreadsheet",
          line: "Don't migrate your pricebook yourself — hand us your ugly Excel sheet.",
          overlay: "WE MIGRATE YOUR EXCEL",
          hookRate: 35.6,
        },
      ],
      shots: [
        {
          id: "s-31",
          timecode: "0:00–0:03",
          visual: "Founder walking past whiteboard",
          notes: "Natural office audio + lav mic",
          done: true,
        },
        {
          id: "s-32",
          timecode: "0:03–0:20",
          visual: "3-step onboarding walkthrough overlay",
          notes: "Show 14-day guarantee badge",
          done: true,
        },
      ],
      metrics: {
        spendUsd: 3580,
        revenueUsd: 13020,
        roas: 3.64,
        cpaUsd: 115.5,
        ctr: 2.85,
        hookRate: 35.6,
        holdRate: 33.4,
        frequency: 3.6,
        conversions: 31,
      },
      updatedAt: now,
    },
    {
      id: "cr-4",
      code: "AD-115",
      title: "Search RSA Pack · Construction Estimating Software",
      stage: "winner",
      format: "Search RSA",
      productionMode: "ai",
      angle: "High-intent commercial & residential estimators",
      owner: "@ads-optimizer",
      creator: "@ads-optimizer Copy Matrix",
      ratios: ["1:1"],
      platforms: ["google", "bing"],
      parentId: null,
      iterationNote: "Pinned headline 1 + sitelink extensions active",
      landingUrl: `https://${baseDomain}/estimating`,
      cta: "Start free trial",
      hooks: [
        {
          id: "h-4a",
          label: "Headline 1",
          visual: "SERP Ad Copy",
          line: "Interactive Construction Estimates | Win 34% More Bids",
          overlay: "Google & Bing Exact",
          hookRate: 39.0,
        },
      ],
      shots: [],
      metrics: {
        spendUsd: 8990,
        revenueUsd: 39790,
        roas: 4.43,
        cpaUsd: 103.3,
        ctr: 5.88,
        hookRate: 39.0,
        holdRate: 46.5,
        frequency: 1.4,
        conversions: 87,
      },
      updatedAt: now,
    },
    {
      id: "cr-5",
      code: "AD-118",
      title: "X Native Thread · How a 6-Crew Roofer Cut Quote Time 80%",
      stage: "live",
      format: "Sponsored Post",
      productionMode: "ai",
      angle: "Case study breakdown with real margin math",
      owner: "Elena Brooks",
      creator: "@marketing",
      ratios: ["16:9", "1:1"],
      platforms: ["x"],
      parentId: null,
      iterationNote: "Testing native video clip vs static chart",
      landingUrl: `https://${baseDomain}/case-studies/oakridge`,
      cta: "Read full breakdown",
      hooks: [
        {
          id: "h-5a",
          label: "Lead tweet",
          visual: "Margin comparison graphic",
          line: "A 6-crew roofer switched off static PDFs. Close rate jumped from 22% to 37% in 45 days.",
          overlay: "22% → 37% CLOSE RATE",
          hookRate: 28.4,
        },
      ],
      shots: [],
      metrics: {
        spendUsd: 1620,
        revenueUsd: 4620,
        roas: 2.85,
        cpaUsd: 147.3,
        ctr: 1.81,
        hookRate: 28.4,
        holdRate: 41.2,
        frequency: 2.3,
        conversions: 11,
      },
      updatedAt: now,
    },
    {
      id: "cr-6",
      code: "AD-121",
      title: "Generic Feature Montage (Low Hook / Low Hold)",
      stage: "live",
      format: "Product Demo",
      productionMode: "ai",
      angle: "All-in-one software overview",
      owner: "@marketing",
      creator: "Studio Cut",
      ratios: ["9:16"],
      platforms: ["tiktok"],
      parentId: null,
      iterationNote: "Flagged by Kill Bleeder rule",
      landingUrl: `https://${baseDomain}/`,
      cta: "Learn more",
      hooks: [
        {
          id: "h-6a",
          label: "Hook A · Logo intro",
          visual: "Animated logo reveal for 2.5s",
          line: "Meet the all-in-one platform for modern teams.",
          overlay: "ALL-IN-ONE PLATFORM",
          hookRate: 14.2,
        },
      ],
      shots: [],
      metrics: {
        spendUsd: 420,
        revenueUsd: 420,
        roas: 1.0,
        cpaUsd: 210.0,
        ctr: 0.72,
        hookRate: 14.2,
        holdRate: 21.5,
        frequency: 2.8,
        conversions: 2,
      },
      updatedAt: now,
    },
    {
      id: "cr-7",
      code: "AD-124",
      title: "AD-104 v2 · 'Homeowner Ghosted You' Hook Swap",
      stage: "produce",
      format: "UGC Video",
      productionMode: "ugc",
      angle: "Eliminate quote ghosting with live view alerts",
      owner: "Elena Brooks",
      creator: "Tasha Gomez (Remodel Creator)",
      ratios: ["9:16", "4:5"],
      platforms: ["meta", "tiktok", "youtube"],
      parentId: "cr-1",
      iterationNote: "Filming 4 new 3s hooks onto AD-104's winning body",
      landingUrl: `https://${baseDomain}/demo`,
      cta: "Try live quote alerts",
      hooks: [
        {
          id: "h-7a",
          label: "Hook A · Phone ping",
          visual:
            "Phone lighting up: 'Homeowner viewed Kitchen Estimate 4 times'",
          line: "Ever wonder if a homeowner even opened your quote? Watch this.",
          overlay: "OPENED 4x · JUST NOW",
          hookRate: 0,
        },
        {
          id: "h-7b",
          label: "Hook B · Ghosting callout",
          visual: "Creator shaking head at unanswered follow-up text",
          line: "Stop sending 'just checking in' texts after quoting a job.",
          overlay: "NO MORE 'JUST CHECKING IN'",
          hookRate: 0,
        },
      ],
      shots: [
        {
          id: "s-71",
          timecode: "0:00–0:03",
          visual: "Record both 3s hooks in bright outdoor light",
          notes: "Vertical 9:16 native framing",
          done: true,
        },
        {
          id: "s-72",
          timecode: "0:03–0:15",
          visual: "Splice proven AD-104 screen demo body",
          notes: "Reuse editor template v3",
          done: false,
        },
        {
          id: "s-73",
          timecode: "0:15–0:24",
          visual: "Live notification ping + callback win",
          notes: "Add crisp SFX on ping",
          done: false,
        },
      ],
      metrics: {
        spendUsd: 0,
        revenueUsd: 0,
        roas: 0,
        cpaUsd: 0,
        ctr: 0,
        hookRate: 0,
        holdRate: 0,
        frequency: 0,
        conversions: 0,
      },
      updatedAt: now,
    },
    {
      id: "cr-8",
      code: "AD-126",
      title: "Brand-Locked Static Carousel · 5 Pricing Mistakes",
      stage: "qa",
      format: "Static Carousel",
      productionMode: "ai",
      angle: "Margin leaks on allowances & change orders",
      owner: "@designer",
      creator: "@marketing + Design Canvas",
      ratios: ["4:5", "1:1"],
      platforms: ["meta", "linkedin"],
      parentId: null,
      iterationNote: "Waiting final brand-system typography sign-off",
      landingUrl: `https://${baseDomain}/change-orders`,
      cta: "Download pricing checklist",
      hooks: [
        {
          id: "h-8a",
          label: "Slide 1 Headline",
          visual: "High-contrast Pitch + Level Yellow stat card",
          line: "5 change-order leaks costing GCs $4,200/month.",
          overlay: "$4,200/MO MARGIN LEAK",
          hookRate: 0,
        },
      ],
      shots: [],
      metrics: {
        spendUsd: 0,
        revenueUsd: 0,
        roas: 0,
        cpaUsd: 0,
        ctr: 0,
        hookRate: 0,
        holdRate: 0,
        frequency: 0,
        conversions: 0,
      },
      updatedAt: now,
    },
  ];

  const swipes = [
    {
      id: "sw-1",
      brand: "JobTread",
      platform: "meta",
      format: "UGC Video",
      daysActive: 74,
      hookText:
        "POV: You finish a full residential estimate before pulling out of the driveway.",
      angle: "Speed-to-quote in the field",
      landingUrl: "https://jobtread.com/demo",
      notes:
        "Running 74 days straight — strong signal of profitable evergreen hook. Beat it with our live homeowner option-upgrade demo.",
      savedAt: now,
    },
    {
      id: "sw-2",
      brand: "ServiceTitan",
      platform: "youtube",
      format: "Founder Talking Head",
      daysActive: 52,
      hookText:
        "Why the top 5% of trade shops never hand out a single-price PDF.",
      angle: "Good / Better / Best pricing psychology",
      landingUrl: "https://servicetitan.com",
      notes:
        "High authority tone; counter with interactive self-serve pricing without 6-month enterprise onboarding.",
      savedAt: now,
    },
    {
      id: "sw-3",
      brand: "Linear / Ramp Style",
      platform: "x",
      format: "Sponsored Post",
      daysActive: 39,
      hookText:
        "We timed 20 contractors building a $50K bathroom quote. Here's where 4 hours vanished.",
      angle: "Data-backed teardown thread",
      landingUrl: "https://ramp.com",
      notes:
        "Native chart card gets huge bookmark rate on X — great template for our next X test.",
      savedAt: now,
    },
    {
      id: "sw-4",
      brand: "Housecall Pro",
      platform: "tiktok",
      format: "UGC Video",
      daysActive: 61,
      hookText:
        "3 apps every solo contractor deletes after their first $1M year.",
      angle: "Tool consolidation",
      landingUrl: "https://housecallpro.com",
      notes: "Listicle hook gets >40% thumbstop on TikTok Spark Ads.",
      savedAt: now,
    },
  ];

  const objections = [
    {
      id: "obj-1",
      source: "Sales call · Gong",
      quote:
        "I already have 400 line items in Excel — switching software sounds like a weekend nightmare.",
      bucket: "Onboarding friction",
      frequency: 19,
      briefCount: 1,
    },
    {
      id: "obj-2",
      source: "Support ticket",
      quote:
        "My crew in the field won't use anything complicated on their phones.",
      bucket: "Field simplicity",
      frequency: 14,
      briefCount: 0,
    },
    {
      id: "obj-3",
      source: "Meta ad comment",
      quote:
        "Homeowners just take my detailed quote and shop it to a cheaper guy.",
      bucket: "Price shopping",
      frequency: 27,
      briefCount: 1,
    },
    {
      id: "obj-4",
      source: "G2 review",
      quote:
        "Change orders always fall through the cracks and eat our profit margin.",
      bucket: "Margin protection",
      frequency: 11,
      briefCount: 1,
    },
  ];

  const partners = [
    {
      id: "pt-1",
      name: "BuildShow Media (Matt B.)",
      email: "partners@buildshow.example",
      kind: "affiliate",
      tier: "Gold · 25% recurring",
      code: "buildshow",
      commissionPct: 25,
      clicks: 3840,
      signups: 142,
      conversions: 38,
      revenueUsd: 34200,
      unpaidCommissionUsd: 1850,
      paidCommissionUsd: 6700,
      status: "active",
    },
    {
      id: "pt-2",
      name: "Jake Miller (UGC Creator)",
      email: "jake@fieldcreator.example",
      kind: "creator",
      tier: "Creator · $350/vid + 10%",
      code: "jakemiller",
      commissionPct: 10,
      clicks: 2190,
      signups: 84,
      conversions: 19,
      revenueUsd: 15200,
      unpaidCommissionUsd: 920,
      paidCommissionUsd: 3100,
      status: "active",
    },
    {
      id: "pt-3",
      name: "Oakridge Remodeling (Customer)",
      email: "ops@oakridge.example",
      kind: "referral",
      tier: "Customer · $150 credit",
      code: "oakridge",
      commissionPct: 0,
      flatPayoutUsd: 150,
      clicks: 410,
      signups: 18,
      conversions: 7,
      revenueUsd: 8960,
      unpaidCommissionUsd: 300,
      paidCommissionUsd: 750,
      status: "active",
    },
    {
      id: "pt-4",
      name: "Apex Contractor Coaching",
      email: "team@apexcoaching.example",
      kind: "agency",
      tier: "Agency · 20% recurring",
      code: "apexgc",
      commissionPct: 20,
      clicks: 1620,
      signups: 67,
      conversions: 24,
      revenueUsd: 22800,
      unpaidCommissionUsd: 1140,
      paidCommissionUsd: 3420,
      status: "active",
    },
  ];

  const rules = [
    {
      id: "rl-1",
      name: "Kill bleeder creatives",
      enabled: true,
      platforms: ["meta", "tiktok", "x", "youtube"],
      condition: "Spend >= $300 AND ROAS < 1.5x",
      metric: "roas_below",
      threshold: 1.5,
      minSpendUsd: 300,
      action: "pause_creative",
      requireApproval: false,
      lastTriggeredAt: null,
      triggerCount: 2,
    },
    {
      id: "rl-2",
      name: "Scale winning ad sets (+20%)",
      enabled: true,
      platforms: ["meta", "google", "bing", "tiktok"],
      condition: "Attributed ROAS >= 3.8x AND Spend >= $1,500",
      metric: "roas_above",
      threshold: 3.8,
      minSpendUsd: 1500,
      action: "scale_budget_20",
      requireApproval: true,
      lastTriggeredAt: null,
      triggerCount: 4,
    },
    {
      id: "rl-3",
      name: "Creative fatigue → spawn Hook v2 brief",
      enabled: true,
      platforms: ["meta", "tiktok"],
      condition: "Frequency >= 3.2",
      metric: "frequency_above",
      threshold: 3.2,
      minSpendUsd: 500,
      action: "spawn_hook_iteration",
      requireApproval: false,
      lastTriggeredAt: null,
      triggerCount: 1,
    },
    {
      id: "rl-4",
      name: "Hidden gem detector (Low Hook, High Hold)",
      enabled: true,
      platforms: ["meta", "tiktok", "youtube"],
      condition: "Hook Rate < 25% AND Hold Rate >= 42%",
      metric: "hidden_gem",
      threshold: 42,
      minSpendUsd: 500,
      action: "spawn_hook_iteration",
      requireApproval: false,
      lastTriggeredAt: null,
      triggerCount: 1,
    },
  ];

  const commissionConfig = {
    affiliatePct: 20,
    recurringMonths: 12,
    customerCreditUsd: 150,
    cookieWindowDays: 60,
    requireApprovalForPayouts: true,
  };

  return {
    name,
    domain: baseDomain,
    accounts,
    campaigns,
    creatives,
    swipes,
    objections,
    partners,
    rules,
    ruleRuns: [],
    commissionConfig,
  };
}

function stableToken(prefix, seed) {
  return `${prefix}_${crypto
    .createHash("sha256")
    .update(String(seed))
    .digest("hex")
    .slice(0, 14)}`;
}

function defaultRetention(creative) {
  const hook = Number(creative.metrics?.hookRate || 34);
  const hold = Number(creative.metrics?.holdRate || 44);
  const p3 = Math.max(12, Math.min(82, Math.round(hook)));
  const p15 = Math.max(8, Math.min(p3 - 2, Math.round((p3 * hold) / 56)));
  return [
    { sec: 0, pct: 100 },
    { sec: 3, pct: p3 },
    { sec: 7, pct: Math.max(p15 + 3, Math.round((p3 + p15) / 2)) },
    { sec: 15, pct: p15 },
    { sec: 22, pct: Math.max(5, Math.round(p15 * 0.78)) },
    { sec: 30, pct: Math.max(4, Math.round(p15 * 0.6)) },
  ];
}

function defaultAdSets(campaign, creativesById) {
  const linked = (campaign.creativeIds || [])
    .map((cid) => creativesById.get(cid))
    .filter(Boolean);
  const ads = linked.length
    ? linked.map((c) => ({
        id: `ad-${campaign.id}-${c.id}`,
        creativeId: c.id,
        code: c.code,
        name: `${c.code} · ${c.title}`,
        ratio: c.ratios?.[0] || "9:16",
        status: c.stage === "killed" ? "paused" : "active",
        roas: Number(c.metrics?.roas || campaign.attributedRoas || 0),
        hookRate: Number(c.metrics?.hookRate || 0),
        holdRate: Number(c.metrics?.holdRate || 0),
      }))
    : [
        {
          id: `ad-${campaign.id}-main`,
          creativeId: null,
          code: "AD-01",
          name: `${campaign.name} · Primary`,
          ratio: "9:16",
          status: campaign.status,
          roas: Number(campaign.attributedRoas || 0),
          hookRate: 0,
          holdRate: 0,
        },
      ];
  return [
    {
      id: `as-${campaign.id}-broad`,
      name:
        campaign.objective === "Retargeting"
          ? "Site & pricing visitors (14d)"
          : campaign.objective === "Search"
            ? "Exact + phrase intent keywords"
            : "Broad US remodelers & GCs",
      audience:
        campaign.objective === "Retargeting"
          ? "14d engaged visitors"
          : "US 25–58 · Construction & Home Services",
      bidStrategy:
        campaign.objective === "Search"
          ? "Target CPA $110"
          : "Lowest cost (auto)",
      dailyBudgetUsd: Math.round((campaign.dailyBudgetUsd || 100) * 0.7),
      status: campaign.status,
      spendUsd: Math.round((campaign.spendUsd || 0) * 0.72),
      revenueUsd: Math.round((campaign.revenueUsd || 0) * 0.76),
      attributedRoas: Number(campaign.attributedRoas || 0),
      ads,
    },
    {
      id: `as-${campaign.id}-lal`,
      name: "1% Lookalike · Top LTV customers",
      audience: "1% LAL · Closed-won > $15k",
      bidStrategy: "Cost cap $125",
      dailyBudgetUsd: Math.max(
        20,
        Math.round((campaign.dailyBudgetUsd || 100) * 0.3),
      ),
      status: campaign.status,
      spendUsd: Math.round((campaign.spendUsd || 0) * 0.28),
      revenueUsd: Math.round((campaign.revenueUsd || 0) * 0.24),
      attributedRoas: Number(
        Math.max(1.2, (campaign.attributedRoas || 3.2) - 0.35).toFixed(2),
      ),
      ads: ads.slice(0, 1),
    },
  ];
}

function hydrateHubDetails(hub) {
  const accounts = (hub.accounts || []).map((a) => ({
    ...a,
    emqScore:
      typeof a.emqScore === "number"
        ? a.emqScore
        : a.status === "connected"
          ? a.capiEnabled
            ? 8.9
            : 6.4
          : 0,
    syncStatus: a.syncStatus || (a.status === "connected" ? "ok" : "idle"),
  }));

  const creatives = (hub.creatives || []).map((c, idx) => ({
    ...c,
    media: c.media ?? null,
    assets: Array.isArray(c.assets) ? c.assets : c.media ? [c.media] : [],
    shareToken: c.shareToken || stableToken("cr", `${hub.id}:${c.id}`),
    retention:
      Array.isArray(c.retention) && c.retention.length > 0
        ? c.retention
        : defaultRetention(c),
    comments: Array.isArray(c.comments)
      ? c.comments
      : idx === 0
        ? [
            {
              id: `cm-${c.id}-1`,
              sec: 2,
              author: "Elena Brooks",
              text: "Tighten cut to interactive quote screen 0.5s sooner",
              resolved: false,
              at: hub.updatedAt,
            },
          ]
        : [],
  }));

  const creativesById = new Map(creatives.map((c) => [c.id, c]));
  const campaigns = (hub.campaigns || []).map((cmp) => ({
    ...cmp,
    adSets:
      Array.isArray(cmp.adSets) && cmp.adSets.length > 0
        ? cmp.adSets
        : defaultAdSets(cmp, creativesById),
  }));

  const partners = (hub.partners || []).map((p) => ({
    ...p,
    portalToken: p.portalToken || stableToken("pt", `${hub.id}:${p.id}`),
    stripeConnectAccountId: p.stripeConnectAccountId ?? "",
    payouts: Array.isArray(p.payouts) ? p.payouts : [],
    pendingEscalationId: p.pendingEscalationId ?? null,
  }));

  const commissionConfig = {
    affiliatePct: 20,
    recurringMonths: 12,
    customerCreditUsd: 150,
    cookieWindowDays: 60,
    requireApprovalForPayouts: true,
    optimizerCadence: "manual",
    extensionToken:
      hub.commissionConfig?.extensionToken || stableToken("ext", hub.id),
    storageConfig: hub.commissionConfig?.storageConfig ?? null,
    aiProviders: hub.commissionConfig?.aiProviders ?? {
      nano_banana: false,
      veo: false,
      heygen: false,
    },
    stripeConnected: Boolean(hub.commissionConfig?.stripeConnected),
    ...(hub.commissionConfig || {}),
  };

  return {
    ...hub,
    accounts,
    campaigns,
    creatives,
    partners,
    commissionConfig,
  };
}

function toHub(row) {
  if (!row) return null;
  return hydrateHubDetails({
    id: row.id,
    name: row.name,
    domain: row.domain || "bolsterbuilt.com",
    productId: row.product_id || null,
    status: row.status || "active",
    monthlyBudgetUsd: Number(row.monthly_budget_usd || 25000),
    targetRoas: Number(row.target_roas || 3.2),
    targetCacUsd: Number(row.target_cac_usd || 140),
    autoScaleLimitUsd: Number(row.auto_scale_limit_usd || 500),
    accounts: parseJson(row.accounts_json, []),
    campaigns: parseJson(row.campaigns_json, []),
    creatives: parseJson(row.creatives_json, []),
    swipes: parseJson(row.swipes_json, []),
    objections: parseJson(row.objections_json, []),
    partners: parseJson(row.partners_json, []),
    rules: parseJson(row.rules_json, []),
    ruleRuns: parseJson(row.rule_runs_json, []),
    commissionConfig: parseJson(row.commission_config_json, {
      affiliatePct: 20,
      recurringMonths: 12,
      customerCreditUsd: 150,
      cookieWindowDays: 60,
      requireApprovalForPayouts: true,
      optimizerCadence: "manual",
    }),
    ownerId: row.owner_id,
    visibility: row.visibility === "private" ? "private" : "company",
    members: parseJson(row.members_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  });
}

export function canSeeMarketingHub(hub, personId) {
  if (!hub) return false;
  if (hub.visibility === "company") return true;
  if (!personId) return true;
  if (hub.ownerId === personId) return true;
  return (hub.members || []).some((m) => m.personId === personId);
}

/** Summarized hub row for sidebar/list rendering. */
export function summarizeHub(hub) {
  const totalSpend = (hub.campaigns || []).reduce(
    (sum, c) => sum + Number(c.spendUsd || 0),
    0,
  );
  const totalRevenue =
    (hub.campaigns || []).reduce(
      (sum, c) => sum + Number(c.revenueUsd || 0),
      0,
    ) +
    (hub.partners || []).reduce((sum, p) => sum + Number(p.revenueUsd || 0), 0);
  const connectedPlatforms = (hub.accounts || [])
    .filter((a) => a.status === "connected")
    .map((a) => a.platform);
  const pendingPayouts = (hub.partners || []).filter(
    (p) => Number(p.unpaidCommissionUsd || 0) > 0,
  ).length;
  const activeCreatives = (hub.creatives || []).filter(
    (c) => c.stage === "live" || c.stage === "winner",
  ).length;
  return {
    id: hub.id,
    name: hub.name,
    domain: hub.domain,
    productId: hub.productId,
    status: hub.status,
    visibility: hub.visibility,
    ownerId: hub.ownerId,
    monthlyBudgetUsd: hub.monthlyBudgetUsd,
    targetRoas: hub.targetRoas,
    targetCacUsd: hub.targetCacUsd,
    totalSpendUsd: Math.round(totalSpend),
    totalRevenueUsd: Math.round(totalRevenue),
    blendedRoas:
      totalSpend > 0 ? Number((totalRevenue / totalSpend).toFixed(2)) : 0,
    connectedPlatforms,
    activeCreatives,
    pendingPayouts,
    updatedAt: hub.updatedAt,
  };
}

export function createMarketingStore(adapter) {
  return {
    async listFor(personId) {
      let rows = await adapter.queryAll(
        "SELECT * FROM hq_marketing_hubs ORDER BY updated_at DESC",
      );
      if (rows.length === 0) {
        await this.create({
          name: "Growth & Ad Factory",
          domain: "bolsterbuilt.com",
          ownerId: personId || "sarah",
          visibility: "company",
          withStarterData: true,
        });
        rows = await adapter.queryAll(
          "SELECT * FROM hq_marketing_hubs ORDER BY updated_at DESC",
        );
      }
      return rows.map(toHub).filter((h) => canSeeMarketingHub(h, personId));
    },

    async get(id) {
      const row = await adapter.queryOne(
        "SELECT * FROM hq_marketing_hubs WHERE id = ?",
        [id],
      );
      return toHub(row);
    },

    async create({
      name,
      domain = "bolsterbuilt.com",
      productId = null,
      monthlyBudgetUsd = 25000,
      targetRoas = 3.2,
      targetCacUsd = 140,
      autoScaleLimitUsd = 500,
      ownerId = "sarah",
      visibility = "company",
      members = [],
      withStarterData = true,
    }) {
      const id = `mkt-${crypto.randomBytes(6).toString("hex")}`;
      const now = new Date().toISOString();
      const seed = withStarterData
        ? buildStarterMarketingData(name, domain)
        : {
            accounts: AD_PLATFORMS.map((platform) => ({
              id: `acc-${platform}`,
              platform,
              name: `${platform.toUpperCase()} Ads`,
              accountId: "",
              status: "disconnected",
              capiEnabled: false,
              pixelId: "",
              monthlySpend: 0,
              lastSyncAt: null,
            })),
            campaigns: [],
            creatives: [],
            swipes: [],
            objections: [],
            partners: [],
            rules: [],
            ruleRuns: [],
            commissionConfig: {
              affiliatePct: 20,
              recurringMonths: 12,
              customerCreditUsd: 150,
              cookieWindowDays: 60,
              requireApprovalForPayouts: true,
            },
          };

      await adapter.exec(
        `INSERT INTO hq_marketing_hubs (
          id, name, domain, product_id, status,
          monthly_budget_usd, target_roas, target_cac_usd, auto_scale_limit_usd,
          accounts_json, campaigns_json, creatives_json, swipes_json,
          objections_json, partners_json, rules_json, rule_runs_json,
          commission_config_json, owner_id, visibility, members_json,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          name,
          domain,
          productId,
          Number(monthlyBudgetUsd) || 25000,
          Number(targetRoas) || 3.2,
          Number(targetCacUsd) || 140,
          Number(autoScaleLimitUsd) || 500,
          JSON.stringify(seed.accounts),
          JSON.stringify(seed.campaigns),
          JSON.stringify(seed.creatives),
          JSON.stringify(seed.swipes),
          JSON.stringify(seed.objections),
          JSON.stringify(seed.partners),
          JSON.stringify(seed.rules),
          JSON.stringify(seed.ruleRuns),
          JSON.stringify(seed.commissionConfig),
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
      const next = { ...cur, ...patch, updatedAt: now };
      await adapter.exec(
        `UPDATE hq_marketing_hubs SET
          name = ?, domain = ?, product_id = ?, status = ?,
          monthly_budget_usd = ?, target_roas = ?, target_cac_usd = ?, auto_scale_limit_usd = ?,
          accounts_json = ?, campaigns_json = ?, creatives_json = ?, swipes_json = ?,
          objections_json = ?, partners_json = ?, rules_json = ?, rule_runs_json = ?,
          commission_config_json = ?, visibility = ?, members_json = ?, updated_at = ?
         WHERE id = ?`,
        [
          next.name,
          next.domain,
          next.productId,
          next.status,
          Number(next.monthlyBudgetUsd),
          Number(next.targetRoas),
          Number(next.targetCacUsd),
          Number(next.autoScaleLimitUsd),
          JSON.stringify(next.accounts),
          JSON.stringify(next.campaigns),
          JSON.stringify(next.creatives),
          JSON.stringify(next.swipes),
          JSON.stringify(next.objections),
          JSON.stringify(next.partners),
          JSON.stringify(next.rules),
          JSON.stringify(next.ruleRuns),
          JSON.stringify(next.commissionConfig),
          next.visibility,
          JSON.stringify(next.members),
          now,
          id,
        ],
      );
      return this.get(id);
    },

    async remove(id) {
      await adapter.exec("DELETE FROM hq_marketing_hubs WHERE id = ?", [id]);
      await adapter.exec("DELETE FROM hq_marketing_events WHERE hub_id = ?", [
        id,
      ]);
    },

    async recordEvent(hubId, event) {
      const id = `evt-${crypto.randomBytes(5).toString("hex")}`;
      const now = new Date().toISOString();
      await adapter.exec(
        `INSERT INTO hq_marketing_events (
          id, hub_id, event_type, session_id, click_id, click_source,
          utm_source, utm_campaign, utm_content, ref_code,
          revenue_usd, currency, emq_score, payload_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          hubId,
          String(event.eventType || "pageview"),
          String(event.sessionId || ""),
          String(event.clickId || ""),
          String(event.clickSource || ""),
          String(event.utmSource || ""),
          String(event.utmCampaign || ""),
          String(event.utmContent || ""),
          String(event.refCode || ""),
          Number(event.revenueUsd || 0),
          String(event.currency || "USD"),
          Number(event.emqScore || 8.6),
          JSON.stringify(event.payload || {}),
          now,
        ],
      );
      return { id, hubId, ...event, createdAt: now };
    },

    async listEvents(hubId, limit = 40) {
      const rows = await adapter.queryAll(
        "SELECT * FROM hq_marketing_events WHERE hub_id = ? ORDER BY created_at DESC LIMIT ?",
        [hubId, Math.max(1, Math.min(200, Number(limit) || 40))],
      );
      return rows.map((r) => ({
        id: r.id,
        hubId: r.hub_id,
        eventType: r.event_type,
        sessionId: r.session_id,
        clickId: r.click_id,
        clickSource: r.click_source,
        utmSource: r.utm_source,
        utmCampaign: r.utm_campaign,
        utmContent: r.utm_content,
        refCode: r.ref_code,
        revenueUsd: Number(r.revenue_usd || 0),
        currency: r.currency || "USD",
        emqScore: Number(r.emq_score || 8.6),
        payload: parseJson(r.payload_json, {}),
        createdAt: r.created_at,
      }));
    },

    async findCreativeByShareToken(token) {
      if (!token) return null;
      const rows = await adapter.queryAll("SELECT * FROM hq_marketing_hubs");
      for (const row of rows) {
        const hub = toHub(row);
        const creative = (hub?.creatives || []).find(
          (c) => c.shareToken === token,
        );
        if (creative) return { hub, creative };
      }
      return null;
    },

    async findPartnerByPortalToken(token) {
      if (!token) return null;
      const rows = await adapter.queryAll("SELECT * FROM hq_marketing_hubs");
      for (const row of rows) {
        const hub = toHub(row);
        const partner = (hub?.partners || []).find(
          (p) => p.portalToken === token,
        );
        if (partner) return { hub, partner };
      }
      return null;
    },

    async findByExtensionToken(token) {
      if (!token) return null;
      const rows = await adapter.queryAll("SELECT * FROM hq_marketing_hubs");
      for (const row of rows) {
        const hub = toHub(row);
        if (hub?.commissionConfig?.extensionToken === token) return hub;
      }
      return null;
    },

    async findPartnerByEscalationId(escalationId) {
      if (!escalationId) return null;
      const rows = await adapter.queryAll("SELECT * FROM hq_marketing_hubs");
      for (const row of rows) {
        const hub = toHub(row);
        const partner = (hub?.partners || []).find(
          (p) => p.pendingEscalationId === escalationId,
        );
        if (partner) return { hub, partner };
      }
      return null;
    },

    async hasProcessedStripeEvent(hubId, stripeEventId) {
      if (!stripeEventId) return false;
      const rows = await adapter.queryAll(
        "SELECT payload_json FROM hq_marketing_events WHERE hub_id = ? ORDER BY created_at DESC LIMIT 100",
        [hubId],
      );
      return rows.some((r) => {
        const p = parseJson(r.payload_json, {});
        return p.stripeEventId === stripeEventId;
      });
    },
  };
}
