const DEFAULT_BASE = "http://localhost:3000";

async function settings() {
  const stored = await chrome.storage.local.get([
    "apiBaseUrl",
    "apiKey",
  ]);
  return {
    apiBaseUrl: (stored.apiBaseUrl || DEFAULT_BASE).replace(/\/$/, ""),
    apiKey: stored.apiKey || "",
  };
}

async function saveItem(payload) {
  const { apiBaseUrl, apiKey } = await settings();
  const headers = { "content-type": "application/json" };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const res = await fetch(`${apiBaseUrl}/api/items`, {
    method: "POST",
    headers,
    body: JSON.stringify({ ...payload, source: "extension" }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

function toast(tabId, message, ok = true) {
  if (tabId == null) return;
  chrome.scripting
    .executeScript({
      target: { tabId },
      func: (msg, success) => {
        const el = document.createElement("div");
        el.textContent = msg;
        el.style.cssText = `
          position:fixed;z-index:2147483647;left:50%;bottom:24px;transform:translateX(-50%);
          background:${success ? "#1a1f24" : "#7f1d1d"};color:#fff;padding:10px 16px;
          border-radius:10px;font:13px/1.3 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.25);
        `;
        document.documentElement.appendChild(el);
        setTimeout(() => el.remove(), 2200);
      },
      args: [message, ok],
    })
    .catch(() => undefined);
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "my-saves-image",
    title: "Save image to my-saves",
    contexts: ["image"],
  });
  chrome.contextMenus.create({
    id: "my-saves-selection",
    title: "Save selection to my-saves",
    contexts: ["selection"],
  });
});

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id || !tab.url || tab.url.startsWith("chrome://")) {
    return;
  }
  try {
    await saveItem({
      url: tab.url,
      title: tab.title || null,
      content_type: "link",
    });
    toast(tab.id, "Saved to my-saves");
  } catch (e) {
    toast(tab.id, e instanceof Error ? e.message : "Save failed", false);
  }
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const tabId = tab?.id;
  try {
    if (info.menuItemId === "my-saves-image" && info.srcUrl) {
      await saveItem({
        url: info.pageUrl || info.srcUrl,
        image_url: info.srcUrl,
        title: tab?.title || "Image",
        content_type: "image",
      });
      toast(tabId, "Image saved");
      return;
    }
    if (info.menuItemId === "my-saves-selection" && info.selectionText) {
      await saveItem({
        url: info.pageUrl || tab?.url || null,
        note: info.selectionText,
        title: (info.selectionText || "").slice(0, 80),
        content_type: "note",
      });
      toast(tabId, "Selection saved");
    }
  } catch (e) {
    toast(tabId, e instanceof Error ? e.message : "Save failed", false);
  }
});
