import { SCRIPT_PREFIX, siteFromUrl } from "./sites.js";

let creatingAudioDocument = null;
let audioQueue = Promise.resolve();

async function hasAudioDocument() {
  const url = chrome.runtime.getURL("audio.html");
  if (chrome.runtime.getContexts) {
    const contexts = await chrome.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"],
      documentUrls: [url],
    });
    return contexts.length > 0;
  }
  const clients = await self.clients.matchAll();
  return clients.some((client) => client.url === url);
}

async function ensureAudioDocument() {
  if (creatingAudioDocument) return creatingAudioDocument;
  creatingAudioDocument = (async () => {
    if (await hasAudioDocument()) return;
    await chrome.offscreen.createDocument({
      url: "audio.html",
      reasons: ["AUDIO_PLAYBACK"],
      justification: "Play bundled Nib animation audio for the user's enabled sound setting.",
    });
  })().finally(() => {
    creatingAudioDocument = null;
  });
  return creatingAudioDocument;
}

function sendAudioCommand(message) {
  audioQueue = audioQueue.then(async () => {
    if (message.type === "nib:playAudio") await ensureAudioDocument();
    await chrome.runtime.sendMessage({ target: "nib-offscreen", ...message });
  }).catch(() => {});
  return audioQueue;
}

async function enableSite(site) {
  const granted = await chrome.permissions.contains({ origins: [site.pattern] });
  if (!granted) throw new Error("Site access was not granted.");

  const id = SCRIPT_PREFIX + site.key;
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [id] });

  await chrome.scripting.registerContentScripts([
    {
      id,
      matches: [site.pattern],
      js: ["animations.js", "content.js"],
      runAt: "document_idle",
      persistAcrossSessions: true,
    },
  ]);

  const tabs = await chrome.tabs.query({ url: site.pattern });
  await Promise.all(
    tabs.map((t) =>
      chrome.scripting.executeScript({ target: { tabId: t.id }, files: ["animations.js", "content.js"] }).catch(() => {})
    )
  );
}

function enableOrigins(origins) {
  for (const origin of origins) {
    const site = siteFromUrl(origin.replace(/\*$/, ""));
    if (site && site.pattern === origin) enableSite(site).catch(() => {});
  }
}

// The permission prompt can close the popup, so register here rather than relying on it.
chrome.permissions.onAdded.addListener(({ origins = [] }) => enableOrigins(origins));

// Reloading or updating the extension clears registered scripts but keeps granted permissions.
async function reconcile() {
  const { origins = [] } = await chrome.permissions.getAll();
  enableOrigins(origins);
}
chrome.runtime.onInstalled.addListener(reconcile);
chrome.runtime.onStartup.addListener(reconcile);

async function disableSite(site) {
  const tabs = await chrome.tabs.query({ url: site.pattern });
  await Promise.all(
    tabs.map((t) => chrome.tabs.sendMessage(t.id, { type: "nib:remove" }).catch(() => {}))
  );

  const id = SCRIPT_PREFIX + site.key;
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [id] });

  await chrome.permissions.remove({ origins: [site.pattern] });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg?.target === "nib-offscreen") return;

  (async () => {
    // Content scripts may only disable their own site; popup may enable or disable.
    const fromContentScript = Boolean(
      sender.tab && sender.url && !sender.url.startsWith(chrome.runtime.getURL(""))
    );

    if (msg?.type === "nib:playAudio" || msg?.type === "nib:stopAudio") {
      if (!fromContentScript) throw new Error("Audio commands are accepted only from Nib on a web page.");
      if (msg.type === "nib:playAudio" &&
          (msg.audio?.mime !== "audio/mpeg" || typeof msg.audio.data !== "string" || !/^[A-Za-z0-9+/]+=*$/.test(msg.audio.data))) {
        throw new Error("Invalid bundled audio data.");
      }
      await sendAudioCommand(msg);
      return;
    }

    const site = siteFromUrl(fromContentScript ? sender.tab.url : msg?.url);
    if (!site) throw new Error("Unsupported page.");

    if (msg.type === "enableSite" && !fromContentScript) {
      await enableSite(site);
    } else if (msg.type === "disableSite") {
      await disableSite(site);
    } else {
      throw new Error("Unknown request.");
    }
  })().then(
    () => sendResponse({ ok: true }),
    (e) => sendResponse({ ok: false, error: String(e?.message || e) })
  );

  return true;
});
