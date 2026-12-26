const EVENT_NAME = "berd:toggle-session-terminal";

export function requestSessionTerminalToggle(sessionId: string): void {
  if (!sessionId || typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<{ sessionId: string }>(EVENT_NAME, {
      detail: { sessionId },
    }),
  );
}

export function onSessionTerminalToggle(
  sessionId: string,
  onToggle: () => void,
): () => void {
  if (typeof window === "undefined") return () => {};
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<{ sessionId?: string }>).detail;
    if (detail?.sessionId === sessionId) onToggle();
  };
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}
