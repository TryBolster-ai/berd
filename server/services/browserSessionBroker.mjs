/**
 * Central Co-Browsing Session Broker.
 *
 * Manages active pageId <-> driver leases for HQ's shared `<PageView />` browser host.
 * Works identically whether initiated centrally (server workflow / routine / QA audit)
 * or by any individual agent session (`@qa`, `@sales`, `@coder`, `@bolton`).
 *
 * Security & UX invariants:
 * - Single driver lease per `pageId` at a time.
 * - Human priority: `takeover` immediately sets `control = "human"`, suspending agent
 *   DOM actions until `handback` is called.
 * - Never handles or injects Vault credentials into browser page context.
 */
export class BrowserSessionBroker {
  constructor({ broadcastEvent }) {
    this.broadcastEvent = broadcastEvent;
    /** @type {Map<string, object>} */
    this.sessions = new Map();
  }

  listSessions() {
    return [...this.sessions.values()];
  }

  getSession(pageId) {
    return this.sessions.get(String(pageId || "")) ?? null;
  }

  attach({
    pageId,
    actorId = "qa",
    actorLabel = "@qa",
    source = "agent",
    url = "",
    step = "Inspecting page",
  }) {
    const id = String(pageId || "").trim();
    if (!id) throw new Error("pageId is required");
    const now = new Date().toISOString();
    const session = {
      pageId: id,
      actorId: String(actorId),
      actorLabel: String(actorLabel),
      source: source === "central" ? "central" : "agent",
      control: "agent",
      paused: false,
      url: String(url || ""),
      step: String(step || "Inspecting page"),
      cursor: { xPct: 38, yPct: 44, label: `${actorLabel} · inspecting` },
      updatedAt: now,
    };
    this.sessions.set(id, session);
    this.broadcastEvent?.("browser_session_updated", { session });
    return session;
  }

  updateAction({ pageId, url, step, cursor }) {
    const session = this.getSession(pageId);
    if (!session) return null;
    if (session.control === "human" || session.paused) {
      return { blocked: true, reason: "human_or_paused", session };
    }
    if (url !== undefined) session.url = String(url);
    if (step !== undefined) session.step = String(step);
    if (cursor && typeof cursor === "object") {
      session.cursor = {
        xPct: Number(cursor.xPct ?? session.cursor.xPct),
        yPct: Number(cursor.yPct ?? session.cursor.yPct),
        label: String(cursor.label ?? session.cursor.label),
      };
    }
    session.updatedAt = new Date().toISOString();
    this.broadcastEvent?.("browser_session_updated", { session });
    return { blocked: false, session };
  }

  setPaused(pageId, paused) {
    const session = this.getSession(pageId);
    if (!session) return null;
    session.paused = Boolean(paused);
    session.updatedAt = new Date().toISOString();
    this.broadcastEvent?.("browser_session_updated", { session });
    return session;
  }

  takeover(pageId, userId = "human") {
    const session = this.getSession(pageId);
    if (!session) return null;
    session.control = "human";
    session.paused = true;
    session.takenOverBy = String(userId);
    session.updatedAt = new Date().toISOString();
    this.broadcastEvent?.("browser_session_updated", { session });
    return session;
  }

  handback(pageId) {
    const session = this.getSession(pageId);
    if (!session) return null;
    session.control = "agent";
    session.paused = false;
    session.takenOverBy = null;
    session.updatedAt = new Date().toISOString();
    this.broadcastEvent?.("browser_session_updated", { session });
    return session;
  }

  release(pageId) {
    const id = String(pageId || "");
    const existed = this.sessions.delete(id);
    if (existed) {
      this.broadcastEvent?.("browser_session_updated", {
        pageId: id,
        session: null,
      });
    }
    return existed;
  }
}
