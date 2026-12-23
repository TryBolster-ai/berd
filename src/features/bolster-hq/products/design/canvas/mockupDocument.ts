/* A mock-up is HTML an AI wrote, so nothing in it is trusted. This page lets it load
   nothing and run nothing: only its own styles, and pictures and fonts that are written
   into it. The frame it is shown in closes it off from HQ as well. */
const POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";

const BASE = `html, body { margin: 0; }
body { background: var(--colour-page); color: var(--colour-text); font: var(--type-body, 14px) / 1.5 var(--type-font, sans-serif); }`;

/** The page a mock-up is shown in. The policy comes first, before anything it could be
    asked to allow, and the mock-up's own styles come last, so they win. */
export const mockupDocument = (html: string, css: string, more = "") =>
  `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><style>${css}\n${BASE}\n${more}</style></head><body>${html}</body></html>`;
