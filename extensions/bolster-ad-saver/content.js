/**
 * Live feed & Ad Library DOM extractor for Meta Ad Library, Facebook/Instagram,
 * TikTok Creative Center, X Promoted Posts, and YouTube Ads.
 */
function detectPlatform(host) {
  const h = host.toLowerCase();
  if (h.includes("facebook") || h.includes("instagram") || h.includes("meta")) {
    return "meta";
  }
  if (h.includes("tiktok")) return "tiktok";
  if (h.includes("youtube") || h.includes("youtu.be")) return "youtube";
  if (h.includes("x.com") || h.includes("twitter")) return "x";
  if (h.includes("linkedin")) return "linkedin";
  return "google";
}

function extractCurrentAd() {
  const platform = detectPlatform(location.hostname);
  const meta = (prop) =>
    document.querySelector(`meta[property="${prop}"], meta[name="${prop}"]`)
      ?.content || "";

  let brand = "";
  let hookText = "";
  let thumbnail = "";
  let format = "Video";

  if (platform === "meta") {
    const heading = document.querySelector(
      '[role="article"] a[role="link"] span, h2, h3, strong',
    );
    brand = heading?.textContent?.trim() || "";
    const copy = document.querySelector(
      '[role="article"] [dir="auto"], [data-ad-preview="message"]',
    );
    hookText = copy?.textContent?.trim() || "";
    const video = document.querySelector('[role="article"] video, video');
    const img = document.querySelector(
      '[role="article"] img[src^="http"], img[src*="scontent"]',
    );
    thumbnail = video?.poster || img?.src || "";
    format = video ? "Video" : "Static";
  } else if (platform === "tiktok") {
    brand =
      document
        .querySelector('[data-e2e="video-author-uniqueid"], [class*="author"]')
        ?.textContent?.trim() || "";
    hookText =
      document
        .querySelector('[data-e2e="video-desc"], [class*="caption"]')
        ?.textContent?.trim() || "";
    thumbnail =
      document.querySelector("video")?.poster ||
      document.querySelector('img[src^="http"]')?.src ||
      "";
  } else if (platform === "x") {
    brand =
      document
        .querySelector('article [data-testid="User-Name"] span')
        ?.textContent?.trim() || "";
    hookText =
      document
        .querySelector('article [data-testid="tweetText"]')
        ?.textContent?.trim() || "";
    thumbnail =
      document.querySelector("article video")?.poster ||
      document.querySelector('article img[src*="twimg"]')?.src ||
      "";
  } else if (platform === "youtube") {
    brand =
      document
        .querySelector("#channel-name a, ytd-channel-name a")
        ?.textContent?.trim() || "";
    hookText =
      document
        .querySelector("h1.ytd-watch-metadata, h1 yt-formatted-string")
        ?.textContent?.trim() || "";
    thumbnail = meta("og:image");
  }

  const fallbackBrand = location.hostname
    .replace(/^(www|m|ads|business)\./i, "")
    .split(".")[0];

  return {
    platform,
    brand: (brand || fallbackBrand || "Competitor").slice(0, 60),
    hookText: (
      hookText ||
      meta("og:title") ||
      document.title ||
      "Saved live ad"
    ).slice(0, 220),
    angle: (meta("og:description") || `Saved from ${location.hostname}`).slice(
      0,
      140,
    ),
    format,
    url: location.href,
    thumbnail: thumbnail || meta("og:image") || "",
  };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "BOLSTER_EXTRACT_AD") {
    sendResponse({ ok: true, ad: extractCurrentAd() });
  }
});
