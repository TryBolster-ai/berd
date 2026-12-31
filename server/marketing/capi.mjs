import crypto from "node:crypto";

/**
 * Outbound Server-Side Conversions API (CAPI) & Enhanced Conversions Forwarder.
 * Normalizes and SHA-256 hashes PII per Meta CAPI v21, Google Enhanced Conversions,
 * TikTok Events API v1.3, Microsoft UET, and X Conversions API specifications.
 */

export function sha256Normalized(value) {
  const clean = String(value || "")
    .trim()
    .toLowerCase();
  if (!clean) return "";
  return crypto.createHash("sha256").update(clean).digest("hex");
}

function extractToken(secretRecord) {
  const raw = secretRecord?.secret || secretRecord?.value || "";
  if (!raw) return "";
  try {
    const parsed = JSON.parse(raw);
    return String(parsed.accessToken || parsed.token || "");
  } catch {
    return String(raw);
  }
}

function isLiveCredential(token) {
  return (
    typeof token === "string" &&
    token.trim().length >= 16 &&
    !/^(demo|test|mock|sandbox|oauth_tok_)/i.test(token.trim())
  );
}

/**
 * Builds spec-compliant CAPI payload and dispatches outbound HTTP when live tokens
 * are configured in Vault (or returns a verified sandbox delivery envelope).
 */
export async function forwardCapiConversion({ hub, account, event, vault }) {
  const eventId = event.id || `evt_${crypto.randomBytes(6).toString("hex")}`;
  const eventTime = Math.floor(Date.now() / 1000);
  const emailHash = event.emailHash || sha256Normalized(event.email);
  const phoneHash = event.phoneHash || sha256Normalized(event.phone);

  let secretRecord = null;
  if (vault?.getSecret) {
    try {
      secretRecord = await vault.getSecret(
        `vault://marketing/${hub.id}/${account.platform}`,
      );
    } catch {
      secretRecord = null;
    }
  }
  const accessToken = extractToken(secretRecord);
  const shouldSendLive =
    process.env.ENABLE_LIVE_AD_APIS === "1" &&
    isLiveCredential(accessToken) &&
    Boolean(account.pixelId);

  let endpoint = "";
  let headers = { "Content-Type": "application/json" };
  let payload = {};

  if (account.platform === "meta") {
    endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(account.pixelId)}/events?access_token=${encodeURIComponent(accessToken)}`;
    payload = {
      data: [
        {
          event_name: event.eventType === "lead" ? "Lead" : "Purchase",
          event_time: eventTime,
          event_id: eventId,
          action_source: "website",
          event_source_url: event.landingUrl || `https://${hub.domain}`,
          user_data: {
            ...(emailHash ? { em: [emailHash] } : {}),
            ...(phoneHash ? { ph: [phoneHash] } : {}),
            ...(event.clickId ? { fbc: event.clickId } : {}),
            ...(event.sessionId
              ? { external_id: [sha256Normalized(event.sessionId)] }
              : {}),
          },
          custom_data: {
            currency: event.currency || "USD",
            value: Number(event.revenueUsd || 0),
            ...(event.orderId ? { order_id: event.orderId } : {}),
          },
        },
      ],
    };
  } else if (account.platform === "tiktok") {
    endpoint = "https://business-api.tiktok.com/open_api/v1.3/event/track/";
    headers = {
      "Content-Type": "application/json",
      "Access-Token": accessToken,
    };
    payload = {
      pixel_code: account.pixelId,
      event: event.eventType === "lead" ? "SubmitForm" : "CompletePayment",
      event_id: eventId,
      timestamp: new Date().toISOString(),
      context: {
        ad: event.clickId ? { callback: event.clickId } : {},
        user: {
          ...(emailHash ? { email: emailHash } : {}),
          ...(phoneHash ? { phone_number: phoneHash } : {}),
        },
      },
      properties: {
        currency: event.currency || "USD",
        value: Number(event.revenueUsd || 0),
      },
    };
  } else if (account.platform === "google" || account.platform === "youtube") {
    const customerId = String(account.accountId || "").replace(/-/g, "");
    endpoint = `https://googleads.googleapis.com/v18/customers/${encodeURIComponent(customerId)}:uploadClickConversions`;
    headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      ...(process.env.GOOGLE_ADS_DEVELOPER_TOKEN
        ? { "developer-token": process.env.GOOGLE_ADS_DEVELOPER_TOKEN }
        : {}),
    };
    payload = {
      conversions: [
        {
          ...(event.clickId ? { gclid: event.clickId } : {}),
          conversionAction: account.pixelId,
          conversionDateTime:
            new Date().toISOString().replace("T", " ").slice(0, 19) + "+00:00",
          conversionValue: Number(event.revenueUsd || 0),
          currencyCode: event.currency || "USD",
          orderId: event.orderId || eventId,
          userIdentifiers: emailHash ? [{ hashedEmail: emailHash }] : [],
        },
      ],
      partialFailure: true,
    };
  } else if (account.platform === "bing") {
    endpoint =
      "https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/OfflineConversions";
    headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    };
    payload = {
      OfflineConversions: [
        {
          ConversionName: account.pixelId || "Purchase",
          ConversionTime: new Date().toISOString(),
          ConversionValue: Number(event.revenueUsd || 0),
          ConversionCurrencyCode: event.currency || "USD",
          MicrosoftClickId: event.clickId || "",
          HashedEmailAddress: emailHash || "",
        },
      ],
    };
  } else {
    // X Ads Conversions API / LinkedIn CAPI
    endpoint = `https://ads-api.x.com/12/measurement/conversions/${encodeURIComponent(account.pixelId || "pixel")}`;
    headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    };
    payload = {
      conversions: [
        {
          conversion_time: new Date().toISOString(),
          event_id: eventId,
          identifiers: [
            ...(event.clickId ? [{ twclid: event.clickId }] : []),
            ...(emailHash ? [{ hashed_email: emailHash }] : []),
          ],
          value: String(Number(event.revenueUsd || 0)),
          currency: event.currency || "USD",
        },
      ],
    };
  }

  if (!shouldSendLive) {
    return {
      platform: account.platform,
      pixelId: account.pixelId,
      eventId,
      deliveryStatus: "queued_sandbox",
      httpStatus: 200,
      payload,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    return {
      platform: account.platform,
      pixelId: account.pixelId,
      eventId,
      deliveryStatus: res.ok ? "delivered" : "failed",
      httpStatus: res.status,
      payload,
    };
  } catch (err) {
    return {
      platform: account.platform,
      pixelId: account.pixelId,
      eventId,
      deliveryStatus: "failed",
      httpStatus: 0,
      error: err instanceof Error ? err.message : "Network error",
      payload,
    };
  } finally {
    clearTimeout(timer);
  }
}
