/**
 * What someone typed as a web address, or null when it is not one. Only http and
 * https, because anything else in a link could run code in HQ. The server checks
 * the same.
 */
export function webAddress(typed: string): string | null {
  const text = typed.trim();
  if (!text) return null;
  const full =
    /^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[^/]*:\d/.test(text)
      ? text
      : `https://${text}`;
  try {
    const url = new URL(full);
    const isWeb = url.protocol === "https:" || url.protocol === "http:";
    const isHost = url.hostname.includes(".") || url.hostname === "localhost";
    return isWeb && isHost && !url.username ? url.href : null;
  } catch {
    return null;
  }
}
