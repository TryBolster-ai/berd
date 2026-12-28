import { beforeEach, describe, expect, it } from "vitest";
import { useApps } from "../../apps/useApps";
import { useBolsterHqStore } from "../../store/useBolsterHqStore";
import { useWorkspaceBrowser } from "../useWorkspaceBrowser";

const tab = {
  id: "tab-1",
  title: "Linear",
  url: "https://linear.app",
};

beforeEach(() => {
  useWorkspaceBrowser.setState({
    activeTab: null,
    recentTabs: [],
    tabNav: {},
    pendingNav: {},
    viewMode: "closed",
  });
  useBolsterHqStore.setState({
    view: "canvas",
    lastWorkspaceView: "canvas",
  });
  useApps.setState({
    pageMode: "marketplace",
    returnView: null,
  });
});

describe("useWorkspaceBrowser", () => {
  it("opens the Add app launcher on the left when opening a tab in split view", () => {
    useWorkspaceBrowser.getState().openTab(tab, "split");

    expect(useWorkspaceBrowser.getState().viewMode).toBe("split");
    expect(useBolsterHqStore.getState().view).toBe("apps");
    expect(useApps.getState().pageMode).toBe("launcher");
  });

  it("opens the Add app launcher on the left when toggling from full view to split view", () => {
    useWorkspaceBrowser.getState().openTab(tab, "full");
    expect(useBolsterHqStore.getState().view).toBe("browser");

    useWorkspaceBrowser.getState().toggleSplit();

    expect(useWorkspaceBrowser.getState().viewMode).toBe("split");
    expect(useBolsterHqStore.getState().view).toBe("apps");
    expect(useApps.getState().pageMode).toBe("launcher");
  });
});
