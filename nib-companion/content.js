// Draws the companion only. It never reads or listens to page content.
(() => {
  "use strict";

  if (globalThis.__nib) {
    globalThis.__nib.show();
    return;
  }

  const SVG_NS = "http://www.w3.org/2000/svg";

  const TIPS = [
    "Hi, I'm Nib! Click me any time.",
    "Tip: stand up and stretch for a moment.",
    "Tip: breathe in for four, out for six.",
    "Tip: look at something far away for 20 seconds to rest your eyes.",
    "Tip: sip some water.",
    "I can't see this page. I just keep you company.",
    "Use the toolbar icon to manage the sites I appear on.",
  ];

  const CSS = `
    :host { all: initial; }
    .wrap {
      display: flex; flex-direction: column; align-items: flex-end;
      font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
      color: #1d2b3a;
    }
    .bubble {
      position: relative; box-sizing: border-box; max-width: 250px;
      margin: 0 6px 12px 0; padding: 12px 14px;
      background: #fff; border: 2px solid #2bb5a0; border-radius: 14px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, .25);
    }
    .bubble[hidden] { display: none; }
    .bubble::after {
      content: ""; position: absolute; right: 22px; bottom: -9px;
      width: 14px; height: 14px; background: #fff;
      border-right: 2px solid #2bb5a0; border-bottom: 2px solid #2bb5a0;
      transform: rotate(45deg);
    }
    .msg { margin: 0 18px 10px 0; }
    .row { display: flex; flex-wrap: wrap; gap: 6px; }
    .btn {
      font: inherit; font-size: 12px; padding: 4px 8px; cursor: pointer;
      color: #1d2b3a; background: #e8f8f5; border: 1px solid #2bb5a0; border-radius: 8px;
    }
    .btn:hover { background: #d0f1ec; }
    .btn:focus-visible, .mascot:focus-visible { outline: 3px solid #ffb84d; outline-offset: 2px; }
    .close {
      position: absolute; top: 4px; right: 4px; width: 22px; height: 22px; padding: 0;
      font: inherit; font-size: 16px; line-height: 1; cursor: pointer;
      color: #1d2b3a; background: transparent; border: 0; border-radius: 6px;
    }
    .close:hover { background: #e8f8f5; }
    .mascot {
      display: block; padding: 0; margin: 0;
      background: transparent; border: 0; cursor: pointer;
      transition: scale 550ms ease;
    }
    .mascot.scolding { scale: 2; }
    .mascot svg { width: 64px; height: 64px; overflow: visible; animation: bob 3s ease-in-out infinite; }
    .mascot canvas {
      display: block; transform-origin: 50% 100%;
      animation: bob 3s ease-in-out infinite, sway 4s ease-in-out infinite;
    }
    .mascot:hover svg, .mascot:hover canvas { scale: 1.06; }
    .mascot canvas.anim { animation: none; }
    .stage { display: flex; align-items: flex-end; justify-content: center; }
    .antenna { transform-origin: 32px 17px; animation: wiggle 2.4s ease-in-out infinite; }
    .eyes { transform-box: fill-box; transform-origin: center; animation: blink 5s infinite; }
    @keyframes bob { 0%, 100% { translate: 0 0; } 50% { translate: 0 -3px; } }
    @keyframes sway { 0%, 100% { rotate: -1.5deg; } 50% { rotate: 1.5deg; } }
    @keyframes wiggle { 0%, 100% { rotate: -7deg; } 50% { rotate: 7deg; } }
    @keyframes blink { 0%, 92%, 100% { scale: 1 1; } 95% { scale: 1 0.1; } }
    @media (prefers-reduced-motion: reduce) {
      .mascot svg, .mascot canvas, .antenna, .eyes { animation: none; }
      .mascot { transition: none; }
    }
  `;

  function make(ns, tag, attrs = {}, ...kids) {
    const node = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    for (const kid of kids) node.append(kid);
    return node;
  }
  const html = (tag, attrs, ...kids) => make(null, tag, attrs, ...kids);
  const svg = (tag, attrs, ...kids) => make(SVG_NS, tag, attrs, ...kids);

  // animations.js holds WebP sprite sheets; drawing them on a canvas avoids page image CSP rules.
  const DISPLAY_SCALE = 2;
  const ANIMS = globalThis.__nibAnimations || {};

  const decodeBase64 = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const sheetCache = {};
  const getSheet = (name) =>
    (sheetCache[name] ??= createImageBitmap(new Blob([decodeBase64(ANIMS[name].data)], { type: ANIMS[name].mime })));

  const sizeCanvas = (canvas, d) => {
    canvas.style.width = `${d.width / DISPLAY_SCALE}px`;
    canvas.style.height = `${d.height / DISPLAY_SCALE}px`;
  };

  // The resting figure is the first frame of the idle animation.
  function buildRestCanvas() {
    const name = ANIMS.idle ? "idle" : Object.keys(ANIMS)[0];
    if (!name) return null;
    const d = ANIMS[name];
    const canvas = html("canvas", { width: d.width, height: d.height, "aria-hidden": "true" });
    sizeCanvas(canvas, d);
    getSheet(name)
      .then((bmp) => canvas.getContext("2d").drawImage(bmp, 0, 0, d.width, d.height, 0, 0, d.width, d.height))
      .catch(() => {});
    return canvas;
  }

  // "idle" loops (paused while the tab is hidden). Other clips play once, then idle resumes; their audio plays if sound is on.
  const NOOP_PLAYER = { play: () => false, finish: () => false, silence() {}, stop() {} };

  function createPlayer(stage, still) {
    const defs = ANIMS;
    const names = Object.keys(defs);
    if (!names.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return NOOP_PLAYER;

    const canvases = {};
    const sheets = {};
    for (const name of names) {
      const d = defs[name];
      const canvas = html("canvas", { class: "anim", width: d.width, height: d.height, "aria-hidden": "true" });
      sizeCanvas(canvas, d);
      canvas.style.display = "none";
      canvases[name] = canvas;
      stage.append(canvas);
      getSheet(name)
        .then((bmp) => {
          sheets[name] = bmp;
          if (name === "idle" && !current) rest();
        })
        .catch(() => {});
    }

    let frameTimer = 0;
    let current = null;
    let stopped = false;
    function silence() {
      chrome.runtime.sendMessage({ type: "nib:stopAudio" }).catch(() => {});
    }

    function playSound(name) {
      const a = defs[name].audio;
      if (!a || !soundEnabled) return;
      chrome.runtime.sendMessage({ type: "nib:playAudio", audio: a }).catch(() => {});
    }

    function run(name, loop, onDone) {
      const d = defs[name];
      const sheet = sheets[name];
      if (!d || !sheet) return;
      clearTimeout(frameTimer);
      silence();
      for (const c of Object.values(canvases)) c.style.display = "none";
      still.style.display = "none";
      const canvas = canvases[name];
      const ctx = canvas.getContext("2d");
      canvas.style.display = "block";
      current = { name, loop, onDone };
      playSound(name);

      let i = 0;
      const step = () => {
        if (i >= d.frames) {
          if (loop) i = 0;
          else {
            const cb = current?.onDone;
            rest();
            cb?.();
            return;
          }
        }
        ctx.clearRect(0, 0, d.width, d.height);
        ctx.drawImage(
          sheet, (i % d.cols) * d.width, Math.floor(i / d.cols) * d.height, d.width, d.height,
          0, 0, d.width, d.height
        );
        i++;
        frameTimer = setTimeout(step, 1000 / d.fps);
      };
      step();
    }

    function rest() {
      current = null;
      clearTimeout(frameTimer);
      silence();
      for (const c of Object.values(canvases)) c.style.display = "none";
      if (sheets.idle) run("idle", true);
      else still.style.display = "";
    }

    const onVisibility = () => {
      if (document.hidden) {
        clearTimeout(frameTimer);
        silence();
      } else if (current) run(current.name, current.loop, current.onDone);
      else rest();
    };
    document.addEventListener("visibilitychange", onVisibility);

    return {
      // Returns false if nothing started, so callers can run their follow-up action themselves.
      play(name, onDone) {
        if (stopped || name === "idle" || document.hidden || !sheets[name]) return false;
        if (current?.name === name && !current.loop) {
          current.onDone = onDone ?? current.onDone;
          return true;
        }
        run(name, false, onDone);
        return true;
      },
      // Ends a clip early, but only one that has a follow-up action waiting.
      finish() {
        if (!current || current.loop || !current.onDone) return false;
        const cb = current.onDone;
        rest();
        cb();
        return true;
      },
      silence,
      stop() {
        stopped = true;
        clearTimeout(frameTimer);
        silence();
        document.removeEventListener("visibilitychange", onVisibility);
      },
    };
  }

  function buildMascot() {
    const ellipse = (cx, cy, rx, ry, fill, extra = {}) =>
      svg("ellipse", { cx, cy, rx, ry, fill, ...extra });
    const circle = (cx, cy, r, fill) => svg("circle", { cx, cy, r, fill });

    return svg(
      "svg",
      { viewBox: "0 0 64 64", "aria-hidden": "true", focusable: "false" },
      ellipse(32, 60, 14, 2.5, "rgba(0,0,0,.15)"),
      ellipse(24, 56, 5, 3, "#1f8f7f"),
      ellipse(40, 56, 5, 3, "#1f8f7f"),
      svg(
        "g",
        { class: "antenna" },
        svg("line", {
          x1: 32, y1: 17, x2: 32, y2: 8,
          stroke: "#1f8f7f", "stroke-width": 2.5, "stroke-linecap": "round",
        }),
        circle(32, 7, 4, "#ffb84d")
      ),
      ellipse(32, 36, 22, 20, "#2bb5a0", { stroke: "#1f8f7f", "stroke-width": 2 }),
      ellipse(32, 42, 12, 9, "#7fe0d0", { opacity: 0.6 }),
      svg(
        "g",
        { class: "eyes" },
        circle(24, 34, 5, "#fff"),
        circle(40, 34, 5, "#fff"),
        circle(25, 35, 2.4, "#1d2b3a"),
        circle(39, 35, 2.4, "#1d2b3a")
      ),
      ellipse(17, 41, 3, 2, "#ff8fa3", { opacity: 0.6 }),
      ellipse(47, 41, 3, 2, "#ff8fa3", { opacity: 0.6 }),
      svg("path", {
        d: "M28 43 Q32 47 36 43",
        fill: "none", stroke: "#1d2b3a", "stroke-width": 2, "stroke-linecap": "round",
      })
    );
  }

  let host = null;
  let globallyEnabled = true;
  let hiddenForPage = false;
  let removed = false;
  let soundEnabled = true;
  let activePlayer = null;
  let nagTimer = 0;
  // Outside the allowed window, Nib scolds when the page opens and then every NAG_INTERVAL_MS while it stays visible.
  const nag = { enabled: false, start: "12:00", minutes: 60 };
  const NAG_KEYS = { nagEnabled: "enabled", nagStart: "start", nagMinutes: "minutes" };
  const NAG_INTERVAL_MS = 5 * 60 * 1000;
  const NAG_CHECK_MS = 5000;

  function inAllowedWindow({ start, minutes }, now = new Date()) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(start);
    if (!m) return true;
    const elapsed = (now.getHours() * 60 + now.getMinutes() - (Number(m[1]) * 60 + Number(m[2])) + 1440) % 1440;
    return elapsed < (Number(minutes) || 0);
  }
  const HOVER_DWELL_MS = 1000;
  const HOVER_COOLDOWN_MS = 60000;

  function mount() {
    if (host || !globallyEnabled || hiddenForPage || removed) return;

    host = document.createElement("div");
    const pos = {
      position: "fixed", right: "16px", bottom: "16px",
      "z-index": "2147483647", margin: "0", padding: "0",
    };
    for (const [k, v] of Object.entries(pos)) host.style.setProperty(k, v, "important");

    const shadow = host.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    shadow.adoptedStyleSheets = [sheet];

    let tipIndex = 0;
    const message = html("p", { class: "msg" });
    message.textContent = TIPS[0];

    const nextBtn = html("button", { class: "btn", type: "button" });
    nextBtn.textContent = "Next tip";
    const hideBtn = html("button", { class: "btn", type: "button" });
    hideBtn.textContent = "Hide on this page";
    const offBtn = html("button", { class: "btn", type: "button" });
    offBtn.textContent = "Turn off for this site";
    const closeBtn = html("button", { class: "close", type: "button", "aria-label": "Close message" });
    closeBtn.textContent = "\u00d7";

    const bubble = html(
      "div",
      { class: "bubble", role: "dialog", "aria-label": "Message from Nib" },
      closeBtn,
      message,
      html("div", { class: "row" }, nextBtn, hideBtn, offBtn)
    );
    bubble.hidden = true;

    const mascot = html("button", {
      class: "mascot", type: "button",
      "aria-label": "Nib companion: open message", "aria-expanded": "false",
    });
    const still = buildRestCanvas() ?? buildMascot();
    const stage = html("div", { class: "stage" }, still);
    const player = createPlayer(stage, still);
    activePlayer = player;
    mascot.append(stage);

    const setOpen = (open) => {
      bubble.hidden = !open;
      mascot.setAttribute("aria-expanded", String(open));
    };

    const centerScold = () => {
      setOpen(false);
      const rect = host.getBoundingClientRect();
      const x = window.innerWidth / 2 - (rect.left + rect.width / 2);
      const y = window.innerHeight / 2 - (rect.top + rect.height / 2);
      mascot.classList.add("scolding");
      host.style.setProperty("transition", "transform 550ms ease", "important");
      void host.offsetWidth;
      host.style.setProperty("transform", `translate3d(${x}px, ${y}px, 0)`, "important");
      const returnToCorner = () => {
        mascot.classList.remove("scolding");
        host?.style.setProperty("transform", "translate3d(0, 0, 0)", "important");
      };
      const played = player.play("no_no_no", returnToCorner);
      if (!played) returnToCorner();
      return played;
    };

    // Nib shakes her head (no_no_no) before the action runs; clicking her skips the wait.
    const withNoNoNo = (action) => {
      setOpen(false);
      if (!player.play("no_no_no", action)) action();
    };

    mascot.addEventListener("click", () => {
      if (player.finish()) return;
      const open = bubble.hidden;
      setOpen(open);
      if (open) player.play("click");
    });

    let hoverTimer = 0;
    let lastHoverPlay = 0;
    mascot.addEventListener("mouseenter", () => {
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => {
        if (!bubble.hidden || Date.now() - lastHoverPlay < HOVER_COOLDOWN_MS) return;
        if (player.play("no_no_no")) lastHoverPlay = Date.now();
      }, HOVER_DWELL_MS);
    });
    mascot.addEventListener("mouseleave", () => clearTimeout(hoverTimer));

    let lastNag = 0;
    nagTimer = setInterval(() => {
      if (!nag.enabled || document.hidden || inAllowedWindow(nag) || Date.now() - lastNag < NAG_INTERVAL_MS) return;
      if (centerScold()) lastNag = Date.now();
    }, NAG_CHECK_MS);
    closeBtn.addEventListener("click", () => {
      setOpen(false);
      mascot.focus();
    });
    nextBtn.addEventListener("click", () => {
      tipIndex = (tipIndex + 1) % TIPS.length;
      message.textContent = TIPS[tipIndex];
    });
    hideBtn.addEventListener("click", () => {
      withNoNoNo(() => {
        hiddenForPage = true;
        unmount();
      });
    });
    offBtn.addEventListener("click", () => {
      offBtn.disabled = true;
      withNoNoNo(() => {
        chrome.runtime.sendMessage({ type: "disableSite" }).catch(() => {
          offBtn.disabled = false;
        });
      });
    });
    // Only fires while focus is inside the companion.
    shadow.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !bubble.hidden) {
        setOpen(false);
        mascot.focus();
      }
    });
    shadow.append(html("div", { class: "wrap" }, bubble, mascot));
    document.documentElement.append(host);
  }

  function unmount() {
    clearInterval(nagTimer);
    activePlayer?.stop();
    activePlayer = null;
    host?.remove();
    host = null;
  }

  chrome.runtime.onMessage.addListener((msg, sender) => {
    if (sender.id !== chrome.runtime.id) return;
    if (msg?.type === "nib:remove") {
      removed = true;
      unmount();
    }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.sound) {
      soundEnabled = changes.sound.newValue !== false;
      if (!soundEnabled) activePlayer?.silence();
    }
    for (const [key, field] of Object.entries(NAG_KEYS)) {
      if (changes[key]) nag[field] = changes[key].newValue;
    }
    if (!changes.enabled) return;
    globallyEnabled = changes.enabled.newValue !== false;
    if (globallyEnabled) mount();
    else unmount();
  });

  globalThis.__nib = {
    show() {
      removed = false;
      hiddenForPage = false;
      mount();
    },
  };

  chrome.storage.local
    .get({ enabled: true, sound: true, nagEnabled: false, nagStart: nag.start, nagMinutes: nag.minutes })
    .then(({ enabled, sound, nagEnabled, nagStart, nagMinutes }) => {
      globallyEnabled = enabled !== false;
      soundEnabled = sound !== false;
      Object.assign(nag, { enabled: nagEnabled === true, start: nagStart, minutes: nagMinutes });
      mount();
    });
})();
