import crypto from "node:crypto";
import fs from "node:fs";
import { forwardCapiConversion } from "./capi.mjs";
import { createMediaStorage } from "./mediaStorage.mjs";
import {
  esc,
  renderCreatorPortalHtml,
  renderPartnerPortalHtml,
  renderPixelJs,
} from "./portals.mjs";
import {
  parseStripeAttributionEvent,
  verifyStripeWebhookSignature,
} from "./stripe.mjs";

export { createMediaStorage };

/** Reads raw request text safely for HMAC signature verification (supports mock test reqs). */
async function readRawRequestText(req, readBody) {
  if (typeof req.rawBody === "string") return req.rawBody;
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody.toString("utf8");
  if (req.body && typeof req.body === "object") return JSON.stringify(req.body);
  if (typeof req.on === "function") {
    return await new Promise((resolve, reject) => {
      const chunks = [];
      req.on("data", (c) =>
        chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)),
      );
      req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
      req.on("error", reject);
    });
  }
  const parsed = await readBody(req).catch(() => ({}));
  return JSON.stringify(parsed);
}

/** Loads hub-specific S3/R2 Vault override when configured. */
export async function resolveHubS3Override(hub, vault) {
  const meta = hub?.commissionConfig?.storageConfig;
  if (!meta?.bucket) return null;
  let accessKeyId = "";
  let secretAccessKey = "";
  if (vault?.getSecret) {
    try {
      const rec = await vault.getSecret(`vault://marketing/${hub.id}/s3`);
      const parsed = JSON.parse(rec?.secret || rec?.value || "{}");
      accessKeyId = parsed.accessKeyId || "";
      secretAccessKey = parsed.secretAccessKey || "";
    } catch {
      // ignore
    }
  }
  return { ...meta, accessKeyId, secretAccessKey };
}

/**
 * Attributes a live click/conversion/Stripe event onto the hub's campaigns,
 * creatives, and referral partners, and dispatches real outbound CAPI events.
 */
export async function processMarketingConversion({
  store,
  hub,
  body,
  vault,
  broadcast,
}) {
  const revenueUsd = Math.max(
    0,
    Number(body.revenueUsd ?? body.value ?? body.amount ?? 0),
  );
  const utmSource = String(
    body.utmSource || body.utm_source || "",
  ).toLowerCase();
  const utmCampaign = String(body.utmCampaign || body.utm_campaign || "");
  const utmContent = String(body.utmContent || body.utm_content || "");
  const refCode = String(body.refCode || body.ref || "")
    .trim()
    .toLowerCase();
  const clickId = String(body.clickId || body.fbclid || body.gclid || "");
  const clickSource = String(
    body.clickSource ||
      (body.fbclid ? "meta" : body.gclid ? "google" : utmSource || ""),
  ).toLowerCase();

  let emq = 6.2;
  if (clickId) emq += 1.6;
  if (body.sessionId || body.emailHash) emq += 0.8;
  if (utmContent || refCode) emq += 0.5;
  if (revenueUsd > 0) emq += 0.5;
  emq = Number(Math.min(9.8, emq).toFixed(1));

  const recorded = await store.recordEvent(hub.id, {
    eventType: String(body.eventType || "purchase"),
    sessionId: body.sessionId || "",
    clickId,
    clickSource,
    utmSource,
    utmCampaign,
    utmContent,
    refCode,
    revenueUsd,
    currency: body.currency || "USD",
    emqScore: emq,
    payload: {
      orderId: body.orderId || null,
      emailHash: body.emailHash || null,
      stripeEventId: body.stripeEventId || null,
      recurring: Boolean(body.recurring),
    },
  });

  let partners = hub.partners || [];
  let campaigns = hub.campaigns || [];
  let creatives = hub.creatives || [];
  let mutated = false;

  if (refCode) {
    partners = partners.map((p) => {
      if (String(p.code || "").toLowerCase() !== refCode) return p;
      mutated = true;
      const pct = Number(
        p.commissionPct ?? hub.commissionConfig?.affiliatePct ?? 20,
      );
      const commission = Math.round((revenueUsd * pct) / 100);
      return {
        ...p,
        conversions: (p.conversions || 0) + 1,
        revenueUsd: Math.round((p.revenueUsd || 0) + revenueUsd),
        unpaidCommissionUsd: Math.round(
          (p.unpaidCommissionUsd || 0) + commission,
        ),
      };
    });
  }

  const platformHint = clickSource || utmSource;
  if (platformHint) {
    let creditedCampaign = false;
    campaigns = campaigns.map((cmp) => {
      if (creditedCampaign) return cmp;
      const matchesPlatform = cmp.platform === platformHint;
      const matchesName =
        utmCampaign &&
        cmp.name.toLowerCase().includes(utmCampaign.toLowerCase());
      if (matchesName || (matchesPlatform && cmp.status === "active")) {
        creditedCampaign = true;
        mutated = true;
        const nextRev = Math.round((cmp.revenueUsd || 0) + revenueUsd);
        const nextConv = (cmp.conversions || 0) + 1;
        const nextRoas =
          cmp.spendUsd > 0
            ? Number((nextRev / cmp.spendUsd).toFixed(2))
            : cmp.attributedRoas;
        return {
          ...cmp,
          conversions: nextConv,
          revenueUsd: nextRev,
          attributedRoas: nextRoas,
          cpaUsd:
            nextConv > 0
              ? Number((cmp.spendUsd / nextConv).toFixed(2))
              : cmp.cpaUsd,
        };
      }
      return cmp;
    });
  }

  if (utmContent) {
    const codeNeedle = utmContent.split("_")[0].toLowerCase();
    creatives = creatives.map((c) => {
      if (String(c.code || "").toLowerCase() !== codeNeedle) return c;
      mutated = true;
      const nextRev = Math.round((c.metrics?.revenueUsd || 0) + revenueUsd);
      const nextConv = (c.metrics?.conversions || 0) + 1;
      const spend = Number(c.metrics?.spendUsd || 0);
      return {
        ...c,
        metrics: {
          ...c.metrics,
          conversions: nextConv,
          revenueUsd: nextRev,
          roas:
            spend > 0
              ? Number((nextRev / spend).toFixed(2))
              : c.metrics?.roas || 0,
        },
      };
    });
  }

  // Real Outbound CAPI / Enhanced Conversions dispatch to matching CAPI-enabled account(s)
  const capiTargets = (hub.accounts || []).filter(
    (a) =>
      a.status === "connected" &&
      a.capiEnabled &&
      (!platformHint || a.platform === platformHint),
  );
  const capiDeliveries = [];
  for (const acc of capiTargets.slice(0, 2)) {
    const delivery = await forwardCapiConversion({
      hub,
      account: acc,
      event: {
        ...body,
        id: recorded.id,
        revenueUsd,
        clickId,
      },
      vault,
    });
    capiDeliveries.push(delivery);
    await store.recordEvent(hub.id, {
      eventType: "capi_forward",
      sessionId: body.sessionId || "",
      clickId,
      clickSource: acc.platform,
      utmSource: acc.platform,
      utmCampaign,
      utmContent,
      refCode,
      revenueUsd,
      emqScore: emq,
      payload: {
        pixelId: acc.pixelId,
        eventId: delivery.eventId,
        deliveryStatus: delivery.deliveryStatus,
        httpStatus: delivery.httpStatus,
      },
    });
  }

  let updatedHub = hub;
  if (mutated) {
    updatedHub = await store.save(hub.id, { partners, campaigns, creatives });
    broadcast?.("marketing_changed", { hubId: hub.id });
  }

  return { event: recorded, hub: updatedHub, emqScore: emq, capiDeliveries };
}

function sendCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, X-Bolster-Extension-Token, Stripe-Signature",
  );
}

function sendJsonPublic(res, status, payload) {
  sendCorsHeaders(res);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

export function createMarketingPublicRoutes({
  store,
  vault,
  oauth,
  readBody,
  mediaStorage,
  broadcast,
  signedOnly = false,
}) {
  return async function handlePublicRoute({
    req,
    res,
    pathname,
    url,
    requestOrigin,
  }) {
    if (!pathname.startsWith("/api/v1/marketing/")) return false;

    const isPublic =
      pathname === "/api/v1/marketing/pixel.js" ||
      pathname === "/api/v1/marketing/collect" ||
      pathname === "/api/v1/marketing/conversions" ||
      pathname === "/api/v1/marketing/oauth/callback" ||
      pathname === "/api/v1/marketing/webhooks/stripe" ||
      pathname === "/api/v1/marketing/extension/save" ||
      pathname.startsWith("/api/v1/marketing/media/") ||
      pathname.startsWith("/api/v1/marketing/public/");

    if (!isPublic) return false;

    if (req.method === "OPTIONS") {
      sendCorsHeaders(res);
      res.writeHead(204);
      res.end();
      return true;
    }

    // 1. Live first-party JS pixel
    if (req.method === "GET" && pathname === "/api/v1/marketing/pixel.js") {
      const hubId = url.searchParams.get("hub") || "";
      const js = renderPixelJs(hubId, requestOrigin || "http://127.0.0.1:4152");
      sendCorsHeaders(res);
      res.writeHead(200, {
        "Content-Type": "application/javascript; charset=utf-8",
        "Cache-Control": "public, max-age=300",
      });
      res.end(js);
      return true;
    }

    // 2. OAuth 2.0 Callback (Meta, Google, Bing, TikTok, X, LinkedIn)
    if (
      req.method === "GET" &&
      pathname === "/api/v1/marketing/oauth/callback"
    ) {
      const state = url.searchParams.get("state") || "";
      const code =
        url.searchParams.get("code") || url.searchParams.get("auth_code") || "";
      const errParam = url.searchParams.get("error") || "";
      if (errParam) {
        res.writeHead(400, { "Content-Type": "text/html; charset=utf-8" });
        // It comes from the address, so anyone can write a link with a script in it.
        res.end(`<p>OAuth denied: ${esc(errParam)}</p>`);
        return true;
      }
      const completed = await oauth.completeOAuth({
        state,
        code,
        vault,
        store,
        broadcast,
      });
      if (!completed.ok) {
        sendJsonPublic(res, 400, { error: completed.error });
        return true;
      }
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(`<!doctype html><html><body style="font:14px system-ui;background:#141213;color:#f4f3f4;padding:32px">
        <p>Connected <strong>${completed.platform}</strong> to Bolster HQ Vault.</p>
        <script>if(window.opener){window.opener.postMessage({type:"bolster_oauth_done",platform:${JSON.stringify(completed.platform)}},"*");window.close();}</script>
      </body></html>`);
      return true;
    }

    // 3. Live Stripe `invoice.paid` & `checkout.session.completed` Webhook Attribution
    if (
      req.method === "POST" &&
      pathname === "/api/v1/marketing/webhooks/stripe"
    ) {
      const rawText = await readRawRequestText(req, readBody);
      let stripeEvent;
      try {
        stripeEvent = JSON.parse(rawText || "{}");
      } catch {
        sendJsonPublic(res, 400, { error: "Invalid JSON payload" });
        return true;
      }

      const parsed = parseStripeAttributionEvent(stripeEvent);
      if (!parsed) {
        sendJsonPublic(res, 200, { ok: true, ignored: true });
        return true;
      }

      let hub = parsed.hubId ? await store.get(parsed.hubId) : null;
      if (!hub) {
        const all = await store.listFor("sarah");
        hub = all[0] || null;
      }
      if (!hub) {
        sendJsonPublic(res, 404, { error: "No marketing hub found" });
        return true;
      }

      // Look up Stripe webhook signing secret (hub Vault first, then env)
      let webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || "").trim();
      if (!webhookSecret && vault?.getSecret) {
        try {
          const rec = await vault.getSecret(
            `vault://marketing/${hub.id}/stripe_webhook`,
          );
          webhookSecret = String(rec?.secret || rec?.value || "").trim();
        } catch {
          webhookSecret = "";
        }
      }

      const sigCheck = verifyStripeWebhookSignature({
        rawBody: rawText,
        signatureHeader: req.headers?.["stripe-signature"] || "",
        secret: webhookSecret,
        signedOnly,
      });
      if (!sigCheck.ok) {
        sendJsonPublic(res, 400, { error: sigCheck.error });
        return true;
      }

      // Deduplicate webhook retries by Stripe event.id
      if (await store.hasProcessedStripeEvent(hub.id, parsed.stripeEventId)) {
        sendJsonPublic(res, 200, { ok: true, duplicate: true });
        return true;
      }

      const out = await processMarketingConversion({
        store,
        hub,
        body: parsed,
        vault,
        broadcast,
      });
      sendJsonPublic(res, 201, {
        ok: true,
        attributed: true,
        signatureMode: sigCheck.mode,
        event: out.event,
        emqScore: out.emqScore,
        capiDeliveries: out.capiDeliveries.length,
      });
      return true;
    }

    // 4. Chrome Extension 1-Click Ad Saver Endpoint
    if (
      req.method === "POST" &&
      pathname === "/api/v1/marketing/extension/save"
    ) {
      const token = String(
        req.headers?.["x-bolster-extension-token"] ||
          url.searchParams.get("token") ||
          "",
      ).trim();
      const hub = await store.findByExtensionToken(token);
      if (!hub) {
        sendJsonPublic(res, 401, { error: "Invalid hub extension token" });
        return true;
      }
      const body = await readBody(req);
      const swipe = {
        id: `sw-${crypto.randomBytes(4).toString("hex")}`,
        brand: String(body.brand || "Competitor").slice(0, 80),
        platform: String(body.platform || "meta").toLowerCase(),
        format: String(body.format || "Video"),
        hookText: String(body.hookText || "Saved live ad").slice(0, 260),
        angle: String(body.angle || "Saved via Chrome extension").slice(0, 160),
        daysRunning: Number(body.daysRunning) || 14,
        url: String(body.url || ""),
        thumbnail: body.thumbnail ? String(body.thumbnail) : null,
        notes: String(body.notes || "Captured 1-click via Bolster Ad Saver"),
        tags: [String(body.platform || "meta"), "extension"],
        savedAt: new Date().toISOString(),
      };
      await store.save(hub.id, { swipes: [swipe, ...(hub.swipes || [])] });
      broadcast?.("marketing_changed", { hubId: hub.id });
      sendJsonPublic(res, 201, { ok: true, hubId: hub.id, swipe });
      return true;
    }

    // 5. First-party click / pageview collector
    if (req.method === "POST" && pathname === "/api/v1/marketing/collect") {
      const body = await readBody(req);
      const hub = body.hubId ? await store.get(body.hubId) : null;
      if (!hub) {
        sendJsonPublic(res, 404, { error: "Marketing hub not found" });
        return true;
      }
      const refCode = String(body.refCode || body.ref || "")
        .trim()
        .toLowerCase();
      const evt = await store.recordEvent(hub.id, {
        eventType: String(body.eventType || "pageview"),
        sessionId: body.sessionId || "",
        clickId: body.clickId || "",
        clickSource: body.clickSource || "",
        utmSource: body.utmSource || "",
        utmCampaign: body.utmCampaign || "",
        utmContent: body.utmContent || "",
        refCode,
        revenueUsd: 0,
        emqScore: body.clickId ? 8.8 : 7.4,
        payload: { pageUrl: body.pageUrl || "" },
      });
      if (refCode) {
        let hit = false;
        const partners = (hub.partners || []).map((p) => {
          if (String(p.code || "").toLowerCase() !== refCode) return p;
          hit = true;
          return { ...p, clicks: (p.clicks || 0) + 1 };
        });
        if (hit) {
          await store.save(hub.id, { partners });
          broadcast?.("marketing_changed", { hubId: hub.id });
        }
      }
      sendJsonPublic(res, 201, { ok: true, event: evt });
      return true;
    }

    // 6. First-party conversion endpoint
    if (req.method === "POST" && pathname === "/api/v1/marketing/conversions") {
      const body = await readBody(req);
      const hub = body.hubId ? await store.get(body.hubId) : null;
      if (!hub) {
        sendJsonPublic(res, 404, { error: "Marketing hub not found" });
        return true;
      }
      const out = await processMarketingConversion({
        store,
        hub,
        body,
        vault,
        broadcast,
      });
      sendJsonPublic(res, 201, {
        ok: true,
        event: out.event,
        emqScore: out.emqScore,
        capiDeliveries: out.capiDeliveries.length,
      });
      return true;
    }

    // 7. Media streaming with HTTP Range (206) for smooth video scrubbing
    if (
      req.method === "GET" &&
      pathname.startsWith("/api/v1/marketing/media/")
    ) {
      const name = decodeURIComponent(
        pathname.slice("/api/v1/marketing/media/".length),
      );
      const file = mediaStorage.resolveMediaFile(name);
      if (!file) {
        sendJsonPublic(res, 404, { error: "Media file not found" });
        return true;
      }
      sendCorsHeaders(res);
      /* People outside the company upload these, and a drawing (SVG) can hold a script.
         Opened on its own it would run as HQ. Shown in a page it never does. */
      res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
      res.setHeader("X-Content-Type-Options", "nosniff");
      const range = req.headers.range;
      if (range && range.startsWith("bytes=")) {
        const [startStr, endStr] = range.slice(6).split("-");
        const start = Math.max(0, Number.parseInt(startStr, 10) || 0);
        const end = Math.min(
          file.size - 1,
          endStr ? Number.parseInt(endStr, 10) : file.size - 1,
        );
        if (start > end || start >= file.size) {
          res.writeHead(416, { "Content-Range": `bytes */${file.size}` });
          res.end();
          return true;
        }
        res.writeHead(206, {
          "Content-Range": `bytes ${start}-${end}/${file.size}`,
          "Accept-Ranges": "bytes",
          "Content-Length": end - start + 1,
          "Content-Type": file.mimeType,
          "Cache-Control": "public, max-age=86400",
        });
        fs.createReadStream(file.full, { start, end }).pipe(res);
        return true;
      }
      res.writeHead(200, {
        "Content-Type": file.mimeType,
        "Content-Length": file.size,
        "Accept-Ranges": "bytes",
        "Cache-Control": "public, max-age=86400",
      });
      fs.createReadStream(file.full).pipe(res);
      return true;
    }

    // 8. External UGC Creator Brief + Multi-File Batch Drop Portal
    const creatorMatch = pathname.match(
      /^\/api\/v1\/marketing\/public\/creative\/([^/]+)(?:\/(upload))?$/,
    );
    if (creatorMatch) {
      const token = decodeURIComponent(creatorMatch[1]);
      const action = creatorMatch[2] || "";
      const hit = await store.findCreativeByShareToken(token);
      if (!hit) {
        sendJsonPublic(res, 404, { error: "Creator link not found" });
        return true;
      }
      if (req.method === "GET" && !action) {
        const html = renderCreatorPortalHtml(
          hit.hub,
          hit.creative,
          requestOrigin || "http://127.0.0.1:4152",
        );
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
        return true;
      }
      if (req.method === "POST" && action === "upload") {
        try {
          const body = await readBody(req);
          const s3Override = await resolveHubS3Override(hit.hub, vault);
          const items =
            Array.isArray(body.files) && body.files.length > 0
              ? body.files
              : [body];
          const uploaded = [];
          for (const item of items.slice(0, 12)) {
            uploaded.push(await mediaStorage.saveMediaAsync(item, s3Override));
          }
          const now = new Date().toISOString();
          const creatives = hit.hub.creatives.map((c) =>
            c.id === hit.creative.id
              ? {
                  ...c,
                  media: uploaded[0],
                  assets: [...uploaded, ...(c.assets || [])].slice(0, 30),
                  stage: c.stage === "produce" ? "edit" : c.stage,
                  updatedAt: now,
                }
              : c,
          );
          await store.save(hit.hub.id, { creatives });
          broadcast?.("marketing_changed", { hubId: hit.hub.id });
          sendJsonPublic(res, 201, {
            ok: true,
            media: uploaded[0],
            assets: uploaded,
          });
        } catch (err) {
          sendJsonPublic(res, 400, {
            error: err instanceof Error ? err.message : "Upload failed",
          });
        }
        return true;
      }
    }

    // 9. External Affiliate / Partner Dashboard Portal
    const partnerMatch = pathname.match(
      /^\/api\/v1\/marketing\/public\/partner\/([^/]+)$/,
    );
    if (partnerMatch && req.method === "GET") {
      const token = decodeURIComponent(partnerMatch[1]);
      const hit = await store.findPartnerByPortalToken(token);
      if (!hit) {
        sendJsonPublic(res, 404, { error: "Partner portal link not found" });
        return true;
      }
      const html = renderPartnerPortalHtml(hit.hub, hit.partner);
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(html);
      return true;
    }

    return false;
  };
}
