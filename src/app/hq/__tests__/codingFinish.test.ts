import { beforeEach, describe, expect, it } from "vitest";
import {
  jumpToNextLocalChange,
  useLocalChangesSummary,
} from "@/features/bolster-hq/store/localChangesSummary";
import { useProducts } from "@/features/bolster-hq/products/useProducts";
import { useBolsterHqStore } from "@/features/bolster-hq/store/useBolsterHqStore";
import { resolveEffortOptionId } from "../agents/howItWorks";
import {
  AUTO_ARCHIVE_DAYS,
  archiveWork,
  isSessionArchived,
  keepWork,
  unarchiveWork,
  useLocalWork,
} from "../localWork";
import { statusWords } from "../work/words";

describe("HQ coding completion features", () => {
  beforeEach(() => {
    useLocalChangesSummary.setState({ items: [], shortcutsOpen: false });
    useBolsterHqStore.setState({ view: "product" });
    useProducts.setState({
      place: { page: "all" },
    });
  });

  it("surfaces cut-off and unread finished states in statusWords", () => {
    expect(
      statusWords({
        work: { wasAtIt: true } as never,
        agent: "idle",
        standing: "here",
        unread: false,
      }),
    ).toBe("It was cut off");

    expect(
      statusWords({
        work: {} as never,
        agent: "idle",
        standing: "here",
        unread: true,
      }),
    ).toBe("Finished");
  });

  it("jumps to the next local coding change that needs attention and cycles across urgent items", () => {
    const waitingA = {
      changeId: "c-wait-1",
      productId: "p1",
      title: "Fix login",
      status: "Waits for your answer",
      attention: "waiting" as const,
      commitState: "uncommitted" as const,
      isWorking: false,
    };
    const cutOffB = {
      changeId: "c-cut-2",
      productId: "p2",
      title: "Add Neon harness",
      status: "It was cut off",
      attention: "cutOff" as const,
      commitState: "uncommitted" as const,
      isWorking: false,
    };
    useLocalChangesSummary.setState({ items: [waitingA, cutOffB] });

    expect(jumpToNextLocalChange()).toBe(true);
    expect(useProducts.getState().place).toMatchObject({
      page: "product",
      productId: "p1",
      tab: "code",
      codingId: "c-wait-1",
    });

    // Pressing the shortcut again while on c-wait-1 advances to c-cut-2.
    expect(jumpToNextLocalChange()).toBe(true);
    expect(useProducts.getState().place).toMatchObject({
      page: "product",
      productId: "p2",
      tab: "code",
      codingId: "c-cut-2",
    });
  });

  it("maps start-screen effort wishes onto the model's advertised option ids", () => {
    const neonOptions = [
      { id: "none" },
      { id: "low" },
      { id: "medium" },
      { id: "high" },
      { id: "extra" },
      { id: "max" },
    ];
    expect(resolveEffortOptionId("max", neonOptions)).toBe("max");
    expect(resolveEffortOptionId("high", neonOptions)).toBe("high");

    const codexOptions = [{ id: "low" }, { id: "high" }, { id: "xhigh" }];
    expect(resolveEffortOptionId("max", codexOptions)).toBe("xhigh");
    expect(resolveEffortOptionId("medium", codexOptions)).toBeNull();
    expect(resolveEffortOptionId(undefined, codexOptions)).toBeNull();
  });

  it("keeps merged product sessions persistent until archived or 10 days after merge", () => {
    const now = Date.parse("2026-12-26T12:00:00Z");
    const dayMs = 24 * 60 * 60 * 1000;
    const merged3DaysAgo = new Date(now - 3 * dayMs).toISOString();
    const merged11DaysAgo = new Date(
      now - (AUTO_ARCHIVE_DAYS + 1) * dayMs,
    ).toISOString();

    expect(isSessionArchived({}, { status: "coding" }, now)).toBe(false);
    expect(
      isSessionArchived(
        {},
        { status: "merged", mergedAt: merged3DaysAgo },
        now,
      ),
    ).toBe(false);
    expect(
      isSessionArchived(
        {},
        { status: "merged", mergedAt: merged11DaysAgo },
        now,
      ),
    ).toBe(true);
    expect(
      isSessionArchived({}, { status: "live", liveAt: merged11DaysAgo }, now),
    ).toBe(true);

    keepWork("c-arch", {
      productId: "p1",
      claim: "cl",
      repo: "org/app",
      repoFolder: "/repo",
      folder: "/work",
      branch: "hq/arch",
      sessionId: "s-arch",
      harness: "antigravity",
    });
    archiveWork("c-arch");
    expect(
      isSessionArchived(
        useLocalWork.getState().work["c-arch"],
        { status: "coding" },
        now,
      ),
    ).toBe(true);

    unarchiveWork("c-arch");
    expect(
      isSessionArchived(
        useLocalWork.getState().work["c-arch"],
        { status: "merged", mergedAt: merged11DaysAgo },
        now,
      ),
    ).toBe(false);
  });
});
