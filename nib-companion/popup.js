import { SCRIPT_PREFIX, siteFromUrl } from "./sites.js";

const globalBox = document.getElementById("global");
const soundBox = document.getElementById("sound");
const nagBox = document.getElementById("nag");
const nagStart = document.getElementById("nag-start");
const nagMinutes = document.getElementById("nag-minutes");
const nagSummary = document.getElementById("nag-summary");
const siteName = document.getElementById("site-name");
const siteToggle = document.getElementById("site-toggle");
const sitesList = document.getElementById("sites");
const sitesEmpty = document.getElementById("sites-empty");
const status = document.getElementById("status");

let tab = null;

function setStatus(text) {
  status.textContent = text;
}

async function send(message) {
  const res = await chrome.runtime.sendMessage(message);
  if (!res?.ok) throw new Error(res?.error || "Request failed.");
}

function formatTime(totalMinutes) {
  const m = ((totalMinutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

function renderNagSummary() {
  const [h, m] = (nagStart.value || "00:00").split(":").map(Number);
  const len = Number(nagMinutes.value) || 0;
  nagSummary.textContent = nagBox.checked
    ? `Nib shakes her head when a page opens outside ${nagStart.value}-${formatTime(h * 60 + m + len)}, then every 5 minutes while it stays open.`
    : "Off: Nib won't scold you.";
}

async function refresh() {
  const { enabled = true, sound = true } = await chrome.storage.local.get(["enabled", "sound"]);
  globalBox.checked = enabled !== false;
  soundBox.checked = sound !== false;

  const nagSettings = await chrome.storage.local.get({ nagEnabled: false, nagStart: "12:00", nagMinutes: 60 });
  nagBox.checked = nagSettings.nagEnabled === true;
  nagStart.value = nagSettings.nagStart;
  nagMinutes.value = nagSettings.nagMinutes;
  renderNagSummary();

  const scripts = (await chrome.scripting.getRegisteredContentScripts()).filter((s) =>
    s.id.startsWith(SCRIPT_PREFIX)
  );

  sitesList.replaceChildren();
  sitesEmpty.hidden = scripts.length > 0;
  for (const s of scripts) {
    const li = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = s.id.slice(SCRIPT_PREFIX.length);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = "Remove";
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        await send({ type: "disableSite", url: s.matches[0].replace(/\*$/, "") });
        setStatus("");
      } catch (e) {
        setStatus(e.message);
      }
      refresh();
    });
    li.append(label, btn);
    sitesList.append(li);
  }

  const site = tab?.url ? siteFromUrl(tab.url) : null;
  if (!site) {
    siteName.textContent = "Nib can't appear on this page.";
    siteToggle.hidden = true;
    return;
  }
  const active = scripts.some((s) => s.id === SCRIPT_PREFIX + site.key);
  siteName.textContent = new URL(tab.url).hostname;
  siteToggle.hidden = false;
  siteToggle.textContent = active ? "Turn off for this site" : "Show Nib on this site";
  siteToggle.dataset.active = String(active);
}

globalBox.addEventListener("change", async () => {
  await chrome.storage.local.set({ enabled: globalBox.checked });
});

soundBox.addEventListener("change", async () => {
  await chrome.storage.local.set({ sound: soundBox.checked });
});

nagBox.addEventListener("change", async () => {
  await chrome.storage.local.set({ nagEnabled: nagBox.checked });
  renderNagSummary();
});
nagStart.addEventListener("change", async () => {
  if (nagStart.validity.valid && nagStart.value) await chrome.storage.local.set({ nagStart: nagStart.value });
  renderNagSummary();
});
nagMinutes.addEventListener("change", async () => {
  const minutes = Math.min(1440, Math.max(1, Math.round(Number(nagMinutes.value) || 60)));
  nagMinutes.value = minutes;
  await chrome.storage.local.set({ nagMinutes: minutes });
  renderNagSummary();
});

siteToggle.addEventListener("click", async () => {
  const site = siteFromUrl(tab.url);
  const active = siteToggle.dataset.active === "true";
  siteToggle.disabled = true;
  setStatus("");
  try {
    if (active) {
      await send({ type: "disableSite", url: tab.url });
    } else {
      // Must be the first awaited call so the click's user gesture is still valid.
      const granted = await chrome.permissions.request({ origins: [site.pattern] });
      if (!granted) throw new Error("Site access was not granted.");
      await send({ type: "enableSite", url: tab.url });
    }
  } catch (e) {
    setStatus(e.message);
  }
  siteToggle.disabled = false;
  refresh();
});

[tab] = await chrome.tabs.query({ active: true, currentWindow: true });
refresh();
