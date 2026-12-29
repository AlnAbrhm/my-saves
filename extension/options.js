const form = document.getElementById("form");
const status = document.getElementById("status");
const apiBaseUrl = document.getElementById("apiBaseUrl");
const apiKey = document.getElementById("apiKey");

const stored = await chrome.storage.local.get(["apiBaseUrl", "apiKey"]);
apiBaseUrl.value = stored.apiBaseUrl || "http://localhost:3000";
apiKey.value = stored.apiKey || "";

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  await chrome.storage.local.set({
    apiBaseUrl: apiBaseUrl.value.trim().replace(/\/$/, "") || "http://localhost:3000",
    apiKey: apiKey.value.trim(),
  });
  status.textContent = "Saved.";
});
