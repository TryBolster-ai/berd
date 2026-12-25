/* The parts Bolster is split into, so that HQ starts with a list and not an empty
   page. Only a start: names, words and the list itself are edited in HQ, and what
   somebody removed does not come back. */
export const FIRST_PRODUCTS = [
  {
    name: "Scheduling",
    covers: "Schedule, calendar, tasks and appointments",
    words: [
      "schedule",
      "calendar",
      "task",
      "appointment",
      "gantt",
      "timeline",
      "predecessor",
    ],
  },
  {
    name: "Estimating",
    covers: "Estimate sheet, list and cards, catalog, AutoCost and imports",
    words: [
      "estimate",
      "quote",
      "cost item",
      "assembly",
      "catalog",
      "autocost",
      "markup",
      "import",
      "line item",
    ],
  },
  {
    name: "AI estimating & Bolton",
    handle: "bolton",
    covers: "AI estimates, the assistant and mods",
    words: ["bolton", "ai estimate", "assistant", "ai", "mod", "prompt"],
  },
  {
    name: "Takeoff & design tools",
    handle: "takeoff",
    covers: "Takeoff, kitchen, floor, roof and address tools",
    words: [
      "takeoff",
      "kitchen",
      "floor plan",
      "roof",
      "measurement",
      "drawing",
      "blueprint",
      "3d",
      "layer",
    ],
  },
  {
    name: "Proposals & customer portal",
    handle: "proposals",
    covers:
      "Presentation, selections, variations, e-signature and change orders",
    words: [
      "proposal",
      "presentation",
      "selection",
      "variation",
      "signature",
      "change order",
      "customer portal",
      "contract",
    ],
  },
  {
    name: "Sales",
    covers: "Pipeline, customers, lead forms, website and marketplace",
    words: [
      "pipeline",
      "customer list",
      "lead",
      "website",
      "marketplace",
      "crm",
      "landing page",
    ],
  },
  {
    name: "Jobs & field",
    handle: "jobs",
    covers:
      "Job pages, daily logs, time, the field and estimator apps, chat and files",
    words: [
      "job page",
      "daily log",
      "time tracking",
      "timesheet",
      "field app",
      "chat",
      "file",
      "photo",
      "clock in",
    ],
  },
  {
    name: "Invoicing & payments",
    handle: "invoicing",
    covers: "Invoices, payments, financials and reports",
    words: [
      "invoice",
      "payment",
      "financial",
      "report",
      "deposit",
      "billing",
      "tax",
    ],
  },
  {
    name: "Purchasing & vendors",
    handle: "purchasing",
    covers: "Orders, expenses, bids and the vendor portal",
    words: [
      "purchase order",
      "purchasing",
      "expense",
      "bid",
      "vendor",
      "bill",
      "receipt",
      "supplier",
    ],
  },
  {
    name: "Integrations",
    covers: "QuickBooks and every connected app",
    words: [
      "quickbooks",
      "integration",
      "sync",
      "connect",
      "zapier",
      "xero",
      "app marketplace",
      "webhook",
    ],
  },
  {
    name: "Onboarding & plans",
    handle: "onboarding",
    covers: "Signup, trial, plans and billing",
    words: [
      "signup",
      "sign up",
      "trial",
      "onboarding",
      "plan limit",
      "upgrade",
      "subscription",
    ],
  },
  {
    name: "Shared app",
    handle: "shared",
    covers: "Sign-in, menus, company settings, roles and shared parts",
    words: [
      "login",
      "log in",
      "sign in",
      "menu",
      "sidebar",
      "company settings",
      "role",
      "permission",
      "notification",
      "search",
      "dark mode",
    ],
  },
];

/* HQ itself. Its words are narrow on purpose: with "chat" or "files" among them, what
   customers report about those parts of Bolster would be sorted here. The folders are where
   HQ is in this repo, so that a release of something else in it does not count as one of
   HQ's. */
export const HQ_PRODUCT = {
  name: "Bolster HQ",
  handle: "bolster-hq",
  covers: "This app: chat, products, files, workflows, apps and mods",
  words: ["bolster hq", "hq app"],
  repo: {
    repo: "TryBolster-ai/berd",
    access: "change",
    baseBranch: "main",
    liveBranch: "main",
    folders: ["server", "src/features/bolster-hq", "src/app", "src-tauri"],
  },
};
