(() => {
  "use strict";

  const player = new Audio();
  player.preload = "auto";

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || message?.target !== "nib-offscreen") return;

    if (message.type === "nib:stopAudio") {
      player.pause();
      player.removeAttribute("src");
      player.load();
      sendResponse({ ok: true });
      return;
    }

    if (message.type !== "nib:playAudio" || message.audio?.mime !== "audio/mpeg" || typeof message.audio.data !== "string") {
      sendResponse({ ok: false });
      return;
    }

    player.pause();
    player.src = `data:audio/mpeg;base64,${message.audio.data}`;
    player.currentTime = 0;
    player.play().catch(() => {});
    sendResponse({ ok: true });
  });
})();
