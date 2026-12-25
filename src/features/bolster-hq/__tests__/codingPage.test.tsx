import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BolsterHqApp } from "../BolsterHqApp";
import { type ProductsPlace, useProducts } from "../products/useProducts";
import { useBolsterHqStore } from "../store/useBolsterHqStore";

vi.mock("../products/ProductsView", () => ({ ProductsView: () => null }));
vi.mock("../components/DualSidePanel", () => ({
  DualSidePanel: () =>
    useBolsterHqStore((s) => s.sidePanelOpen) ? "the older panel" : null,
}));

const coding: ProductsPlace = {
  page: "product",
  productId: "p1",
  tab: "code",
  healthTab: "usage",
  codingId: "c1",
};
const goTo = (place: ProductsPlace) =>
  act(() => {
    useProducts.setState({ place });
    useBolsterHqStore.getState().switchView("product");
  });
const olderPanel = () => screen.queryByText("the older panel");

describe("HQ's older side panel on a coding page", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    window.__TAURI_INTERNALS__ = {} as typeof window.__TAURI_INTERNALS__;
    await act(async () => {
      await useBolsterHqStore.getState().resetWorkspaceData();
      useBolsterHqStore.setState({ hydrated: true, sidePanelOpen: true });
    });
  });
  afterEach(() => {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  });

  it("is not there, and is back as it was on every other page", () => {
    render(<BolsterHqApp />);
    expect(olderPanel()).toBeInTheDocument();
    goTo(coding);
    expect(olderPanel()).not.toBeInTheDocument();
    goTo({ ...coding, codingId: undefined });
    expect(olderPanel()).toBeInTheDocument();
    // The change is covered by its settings.
    goTo({ ...coding, settings: true });
    expect(olderPanel()).toBeInTheDocument();
  });

  it("does not open unseen with its key", async () => {
    const user = userEvent.setup();
    useBolsterHqStore.setState({ sidePanelOpen: false });
    render(<BolsterHqApp />);
    goTo(coding);
    await user.keyboard("{Meta>}\\{/Meta}");
    goTo({ page: "all" });
    expect(olderPanel()).not.toBeInTheDocument();
    await user.keyboard("{Meta>}\\{/Meta}");
    expect(olderPanel()).toBeInTheDocument();
  });
});
