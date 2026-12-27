import { useCallback, useEffect, useRef } from "react";
import { create } from "zustand";
import { DesignBoard } from "@/features/bolster-hq/products/design/DesignBoard";
import type {
  Change,
  ProductDetail,
} from "@/features/bolster-hq/products/types";
import {
  openProduct,
  useProducts,
} from "@/features/bolster-hq/products/useProducts";
import { useAgentState } from "../agents/agentState";
import { workOn } from "../localWork";
import { useInPanel } from "./inPanel";
import { Markable } from "./Markable";
import { putInMessage } from "./toMessage";

/** The mock-up that is open beside each change, by the id of the change. An empty one is the
    canvas with none open. Kept while HQ is open, so that looking at another tab does not
    lose it. */
const useOpenSeries = create<Record<string, { seriesId?: string }>>(() => ({}));

/** The product's canvas, open on the mock-up this change was made from (or the newest one
    the coding agent just drew). Inline notes, boxes, and requests in the sidebar Design
    canvas go directly to the coding agent when coding, matching Claude's sidebar Design mode. */
export function DesignSide({
  detail,
  change,
}: {
  detail: ProductDetail;
  change: Change;
}) {
  const { id } = change;
  const { takesWords } = useInPanel();
  const sessionId = workOn(id)?.sessionId ?? "";
  const agent = useAgentState(sessionId);
  const productId = detail.product.id;

  // Refresh the canvas on open and once the agent finishes. Live mock-up updates already arrive
  // over SSE; keep only a slow 30s safety fallback while visible instead of polling every 3s.
  useEffect(() => {
    void useProducts
      .getState()
      .refresh(productId)
      .catch(() => {});
  }, [productId]);
  useEffect(() => {
    if (agent === "idle") return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void useProducts
        .getState()
        .refresh(productId)
        .catch(() => {});
    }, 30_000);
    return () => {
      window.clearInterval(timer);
      void useProducts
        .getState()
        .refresh(productId)
        .catch(() => {});
    };
  }, [agent, productId]);

  const open = useOpenSeries((s) => s[id]);
  // The canvas is drawn anew when it gets another function.
  const openSeries = useCallback(
    (seriesId: string | undefined) =>
      useOpenSeries.setState({ [id]: { seriesId } }),
    [id],
  );
  const ownSeries = detail.mockups.find(
    (mockup) => mockup.id === change.mockupId,
  )?.seriesId;
  const newestMockup = detail.mockups.at(-1);
  const prevNewestId = useRef(newestMockup?.id);
  useEffect(() => {
    if (newestMockup && newestMockup.id !== prevNewestId.current) {
      prevNewestId.current = newestMockup.id;
      useOpenSeries.setState({ [id]: { seriesId: newestMockup.seriesId } });
    }
  }, [id, newestMockup]);

  const sendToCodingAgent = useCallback(
    (words: string, drawing?: File) => {
      putInMessage(id, {
        text: words,
        files: drawing ? [drawing] : undefined,
      });
    },
    [id],
  );

  return (
    <Markable of="the design canvas">
      <DesignBoard
        detail={detail}
        seriesId={open ? open.seriesId : (ownSeries ?? newestMockup?.seriesId)}
        onOpenSeries={openSeries}
        onOpenChat={() => openProduct(detail.product.id, { tab: "chat" })}
        onSendToCodingAgent={takesWords ? sendToCodingAgent : undefined}
        isBeside
      />
    </Markable>
  );
}
