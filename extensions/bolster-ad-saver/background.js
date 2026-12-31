chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "bolster-save-ad",
    title: "Save ad to Bolster HQ Swipe File",
    contexts: ["page", "video", "image", "link"],
  });
});

async function sendToBolster(ad) {
  const cfg = await chrome.storage.sync.get({
    serverUrl: "http://127.0.0.1:4152",
    extensionToken: "",
  });
  if (!cfg.extensionToken) {
    throw new Error("Open extension popup and paste your Hub Extension Token");
  }
  const res = await fetch(
    `${cfg.serverUrl.replace(/\/$/, "")}/api/v1/marketing/extension/save`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Bolster-Extension-Token": cfg.extensionToken,
      },
      body: JSON.stringify(ad),
    },
  );
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "bolster-save-ad" || !tab?.id) return;
  try {
    const extracted = await chrome.tabs
      .sendMessage(tab.id, { type: "BOLSTER_EXTRACT_AD" })
      .catch(() => null);
    const ad = extracted?.ad || {
      brand: new URL(tab.url || "https://example.com").hostname,
      hookText: tab.title || "Saved ad",
      url: info.linkUrl || tab.url || "",
      thumbnail: info.srcUrl || "",
    };
    await sendToBolster(ad);
  } catch (err) {
    console.error("[bolster-ad-saver] save failed:", err);
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "BOLSTER_SAVE_AD") {
    sendToBolster(msg.ad)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});
