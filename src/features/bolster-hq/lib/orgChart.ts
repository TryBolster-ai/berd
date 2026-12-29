import type { HqAgent, HqPerson } from "../types";

export interface OrgNodeRef {
  id: string;
  kind: "person" | "agent";
  name: string;
  role: string;
  reportsTo: string | null;
  x: number;
  y: number;
}

export interface EscalationHop {
  id: string;
  kind: "person" | "agent";
  name: string;
}

export interface EscalationResolution {
  path: EscalationHop[];
  ownerId: string | null;
  ownerName: string;
}

export function allOrgNodes(
  people: HqPerson[],
  agents: HqAgent[],
): OrgNodeRef[] {
  return [
    ...people.map((p) => ({
      id: p.id,
      kind: "person" as const,
      name: p.name,
      role: p.role,
      reportsTo: p.reportsTo ?? null,
      x: p.x,
      y: p.y,
    })),
    ...agents.map((a) => ({
      id: a.id,
      kind: "agent" as const,
      name: a.handle,
      role: a.name,
      reportsTo: a.reportsTo ?? null,
      x: a.x,
      y: a.y,
    })),
  ];
}

/** Prevents wiring cycles (e.g. A -> B -> A) when dragging reporting lines. */
export function wouldCreateCycle(
  people: HqPerson[],
  agents: HqAgent[],
  childId: string,
  newManagerId: string,
): boolean {
  if (!childId || !newManagerId || childId === newManagerId) return true;
  const byId = new Map(allOrgNodes(people, agents).map((n) => [n.id, n]));
  const seen = new Set<string>();
  let cur = byId.get(newManagerId);
  while (cur && !seen.has(cur.id)) {
    if (cur.id === childId) return true;
    seen.add(cur.id);
    cur = cur.reportsTo ? byId.get(cur.reportsTo) : undefined;
  }
  return false;
}

/**
 * Walks upward along reporting wires from `originId` to the nearest human person.
 * Used both client-side (for instant drag feedback) and mirrored on the server.
 */
export function resolveEscalationPath(
  people: HqPerson[],
  agents: HqAgent[],
  originId: string,
): EscalationResolution {
  const clean = String(originId || "")
    .replace(/^@/, "")
    .trim();
  const nodes = allOrgNodes(people, agents);
  const find = (key: string) =>
    nodes.find(
      (n) =>
        n.id === key ||
        n.name.replace(/^@/, "").toLowerCase() === key.toLowerCase(),
    );

  const path: EscalationHop[] = [];
  const seen = new Set<string>();
  let cur = find(clean);

  while (cur && !seen.has(`${cur.kind}:${cur.id}`)) {
    seen.add(`${cur.kind}:${cur.id}`);
    path.push({ id: cur.id, kind: cur.kind, name: cur.name });
    if (cur.kind === "person") {
      return { path, ownerId: cur.id, ownerName: cur.name };
    }
    cur = cur.reportsTo ? find(cur.reportsTo) : undefined;
  }

  const root = people.find((p) => !p.reportsTo) ?? people[0] ?? null;
  if (root) {
    path.push({ id: root.id, kind: "person", name: root.name });
    return { path, ownerId: root.id, ownerName: root.name };
  }
  return { path, ownerId: null, ownerName: "Unassigned" };
}

/**
 * Computes tidy tiered org-chart `(x, y)` coordinates while preserving
 * disconnected nodes cleanly in a bottom row.
 */
export function computeOrgChartLayout(
  people: HqPerson[],
  agents: HqAgent[],
): Map<string, { x: number; y: number }> {
  const nodes = allOrgNodes(people, agents);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const childrenOf = new Map<string, OrgNodeRef[]>();
  const roots: OrgNodeRef[] = [];

  for (const n of nodes) {
    if (n.reportsTo && byId.has(n.reportsTo) && n.reportsTo !== n.id) {
      const list = childrenOf.get(n.reportsTo) ?? [];
      list.push(n);
      childrenOf.set(n.reportsTo, list);
    } else {
      roots.push(n);
    }
  }

  const levels = new Map<number, OrgNodeRef[]>();
  const visited = new Set<string>();
  const walk = (node: OrgNodeRef, depth: number) => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    const row = levels.get(depth) ?? [];
    row.push(node);
    levels.set(depth, row);
    for (const child of childrenOf.get(node.id) ?? []) {
      walk(child, depth + 1);
    }
  };

  for (const r of roots) walk(r, 0);
  for (const n of nodes) {
    if (!visited.has(n.id)) walk(n, 0);
  }

  const positions = new Map<string, { x: number; y: number }>();
  const maxRowWidth = Math.max(
    960,
    ...[...levels.values()].map((row) => row.length * 176),
  );
  const rowGap = 178;
  const colGap = 168;

  for (const [depth, row] of levels.entries()) {
    const totalW = (row.length - 1) * colGap + 120;
    const startX = Math.max(48, Math.round((maxRowWidth - totalW) / 2));
    row.forEach((node, idx) => {
      positions.set(node.id, {
        x: Math.round(startX + idx * colGap),
        y: 96 + depth * rowGap,
      });
    });
  }
  return positions;
}

export interface CrewPackTemplate {
  id: string;
  name: string;
  summary: string;
  agents: Array<{
    handle: string;
    name: string;
    harness: string;
    task: string;
    avatarId: string;
    reportsToIndex?: number; // index into this pack's agents array, or undefined -> managerId
  }>;
}

/** Pre-wired agent crews that can be dropped directly onto any Org Chart manager. */
export const CREW_PACKS: CrewPackTemplate[] = [
  {
    id: "sales-ops",
    name: "Sales ops crew",
    summary:
      "Prospector reports to Deal desk; quote sends bubble up to the manager.",
    agents: [
      {
        handle: "@deal-desk",
        name: "Deal desk",
        harness: "Goose",
        task: "Vetting quote margins & renewals",
        avatarId: "gloopies-14",
      },
      {
        handle: "@prospector",
        name: "Prospector",
        harness: "Goose",
        task: "Researching target accounts",
        avatarId: "gloopies-3",
        reportsToIndex: 0,
      },
    ],
  },
  {
    id: "support-triage",
    name: "Support triage",
    summary:
      "Handles Tier-1 customer inquiries and bubbles refunds or bugs upward.",
    agents: [
      {
        handle: "@support",
        name: "Support triage",
        harness: "Goose",
        task: "Drafting ticket replies & flagging bugs",
        avatarId: "gloopies-6",
      },
    ],
  },
  {
    id: "release-qa",
    name: "Release & QA verifier",
    summary:
      "Verifies staging flows and checks PRs before merge sign-off reaches a person.",
    agents: [
      {
        handle: "@qa",
        name: "QA verifier",
        harness: "Playwright + Stagehand",
        task: "Running diff-driven staging checks",
        avatarId: "gloopies-5",
      },
    ],
  },
];
