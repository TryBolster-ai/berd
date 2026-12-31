const $ = (id) => document.getElementById(id);
let currentAd = { url: "", thumbnail: "", platform: "meta", format: "Video" };

async function init() {
  const cfg = await chrome.storage.sync.get({
    serverUrl: "http://127.0.0.1:4152",
    extensionToken: "",
  });
  $("serverUrl").value = cfg.serverUrl;
  $("token").value = cfg.extensionToken;
  if (!cfg.extensionToken) $("cfg-box").open = true;

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) {
    const res = await chrome.tabs
      .sendMessage(tab.id, { type: "BOLSTER_EXTRACT_AD" })
      .catch(() => null);
    if (res?.ad) {
      currentAd = res.ad;
    } else if (tab.url) {
      currentAd = {
        platform: "meta",
        brand: new URL(tab.url).hostname.replace(/^www\./, ""),
        hookText: tab.title || "Saved ad",
        angle: "Saved via Chrome extension",
        format: "Video",
        url: tab.url,
        thumbnail: "",
      };
    }
  }
  $("platform").textContent = (currentAd.platform || "meta").toUpperCase();
  $("brand").value = currentAd.brand || "";
  $("hook").value = currentAd.hookText || "";
  $("notes").value = currentAd.angle || "";
}

$("serverUrl").addEventListener("change", () => {
  chrome.storage.sync.set({ serverUrl: $("serverUrl").value.trim() });
});
$("token").addEventListener("change", () => {
  chrome.storage.sync.set({ extensionToken: $("token").value.trim() });
});

$("save").addEventListener("click", async () => {
  const btn = $("save");
  const st = $("status");
  await chrome.storage.sync.set({
    serverUrl: $("serverUrl").value.trim() || "http://127.0.0.1:4152",
    extensionToken: $("token").value.trim(),
  });
  btn.disabled = true;
  st.className = "status";
  st.textContent = "Saving to Bolster HQ…";
  const payload = {
    ...currentAd,
    brand: $("brand").value.trim() || "Competitor",
    hookText: $("hook").value.trim() || "Saved ad",
    angle: $("notes").value.trim() || "Saved via Chrome extension",
  };
  chrome.runtime.sendMessage(
    { type: "BOLSTER_SAVE_AD", ad: payload },
    (res) => {
      btn.disabled = false;
      if (res?.ok) {
        st.className = "status ok";
        st.textContent = "Saved to Bolster HQ Swipe File.";
      } else {
        st.className = "status err";
        st.textContent = res?.error || "Could not save ad";
      }
    },
  );
});

void init();
