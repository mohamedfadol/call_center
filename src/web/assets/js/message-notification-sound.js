(() => {
  "use strict";
  if (window.BevatelMessageSound) return;
  const token = localStorage.getItem("bevatel_token");
  if (!token) return;
  let claims;
  try {
    claims = JSON.parse(
      atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
  } catch (_) {
    return;
  }
  const userId = claims.sub || claims.id || claims.userId;
  if (!userId || !claims.organizationId) return;
  const key = `rabit.sound.${claims.organizationId}.${userId}`;
  const valid = () => localStorage.getItem("bevatel_token") === token;
  const defaults = { enabled: true, volume: 70, sound: "soft" };
  const read = () => {
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(key) || "{}") };
    } catch (_) {
      return defaults;
    }
  };
  let parentManager;
  try {
    if (parent !== window) parentManager = parent.BevatelMessageSound;
  } catch (_) {}
  let context,
    socket,
    owned = false;
  const seen = new Set();
  const unlock = async () => {
    if (parentManager) return parentManager.unlock();
    if (!valid()) return false;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      context ||= new AC();
      await context.resume();
      return context.state === "running";
    } catch (_) {
      return false;
    }
  };
  function play(force = false) {
    const p = read();
    if (
      !valid() ||
      !context ||
      context.state !== "running" ||
      (!force && !p.enabled)
    )
      return false;
    const trigger = document.getElementById("bv-global-phone-trigger");
    if (["INCOMING", "OUTGOING", "IN_CALL"].includes(trigger?.dataset.call))
      return false;
    const patterns = {
      soft: [660, 880],
      classic: [880, 660],
      digital: [1046, 1318],
      double: [880, 880],
    };
    const volume = Math.max(0, Math.min(100, Number(p.volume) || 0)) / 100;
    if (!volume) return false;
    (patterns[p.sound] || patterns.soft).forEach((hz, i) => {
      const t = context.currentTime + i * 0.13;
      const o = context.createOscillator(),
        g = context.createGain();
      o.type = "sine";
      o.frequency.value = hz;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12 * volume, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g);
      g.connect(context.destination);
      o.start(t);
      o.stop(t + 0.13);
    });
    return true;
  }
  async function incoming(n) {
    if (
      !valid() ||
      n?.type !== "NEW_MESSAGE" ||
      n.userId !== userId ||
      n.organizationId !== claims.organizationId ||
      !n.id ||
      seen.has(n.id)
    )
      return;
    if (!read().enabled || context?.state !== "running") return;
    seen.add(n.id);
    if (seen.size > 500) seen.delete(seen.values().next().value);
    const run = () => {
      const k = key + ".recent";
      let recent = {};
      try {
        recent = JSON.parse(localStorage.getItem(k) || "{}");
      } catch (_) {}
      const now = Date.now();
      if (recent[n.id] && now - recent[n.id] < 300000) return;
      if (!play()) return;
      recent = Object.fromEntries(
        Object.entries(recent)
          .filter(([, t]) => now - t < 300000)
          .slice(-199),
      );
      recent[n.id] = now;
      localStorage.setItem(k, JSON.stringify(recent));
    };
    try {
      if (navigator.locks) await navigator.locks.request(key + ".play", run);
      else run();
    } catch (_) {}
  }
  const manager = {
    unlock,
    preview: async () =>
      parentManager ? parentManager.preview() : (await unlock()) && play(true),
  };
  window.BevatelMessageSound = manager;
  if (!parentManager) {
    const connect = () => {
      if (!valid() || typeof window.io !== "function") return;
      socket = window.bevatelSocket;
      if (!socket) {
        socket = window.io({
          auth: { token },
          transports: ["websocket", "polling"],
        });
        owned = true;
        window.bevatelSocket = socket;
      }
      socket.on("notification.created", incoming);
    };
    if (document.readyState === "loading")
      document.addEventListener("DOMContentLoaded", connect, { once: true });
    else connect();
    window.addEventListener("storage", () => {
      if (!valid() && owned) socket?.disconnect();
    });
    window.addEventListener("pagehide", () => {
      socket?.off("notification.created", incoming);
      if (owned) socket?.disconnect();
      context?.close();
    });
  }
  document.addEventListener(
    "pointerdown",
    () => {
      void unlock();
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    "keydown",
    () => {
      void unlock();
    },
    { capture: true },
  );
  function controls() {
    if (document.getElementById("bv-dashboard-frame")) return;
    const host = document.querySelector(
      '.inbox-sidebar-header, bevatel-header [slot="actions"], .app-page-header-actions, .header-actions',
    );
    if (!host || document.getElementById("rabit-message-sound")) return;
    const button = document.createElement("button");
    button.id = "rabit-message-sound";
    button.type = "button";
    button.className = "btn btn-sm btn-outline-secondary";
    const render = () => {
      const enabled = read().enabled;
      button.title = enabled
        ? "Mute message notifications"
        : "Enable message notifications";
      button.setAttribute("aria-label", button.title);
      button.setAttribute("aria-pressed", String(enabled));
      button.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/>${enabled ? '<path d="M15 9a4 4 0 0 1 0 6M18 5a9 9 0 0 1 0 14"/>' : '<path d="m16 9 6 6m0-6-6 6"/>'}</svg>`;
    };
    button.addEventListener("click", async () => {
      const p = read();
      p.enabled = !p.enabled;
      localStorage.setItem(key, JSON.stringify(p));
      render();
      if (p.enabled) await manager.preview();
    });
    host.append(button);
    render();
    window.addEventListener("storage", (e) => {
      if (e.key === key) render();
    });
    if (!location.pathname.endsWith("/profile")) return;
    const panel = document.createElement("section");
    panel.className = "card p-3 mt-3";
    panel.innerHTML =
      '<h3 class="h6">Message notification sound</h3><label>Sound <select class="form-select"><option value="soft">Soft notification</option><option value="classic">Classic message</option><option value="digital">Digital chime</option><option value="double">Double beep</option></select></label><label class="mt-2">Volume <input class="form-range" type="range" min="0" max="100"></label><button type="button" class="btn btn-outline-primary btn-sm">Test sound</button><small role="status"></small>';
    const select = panel.querySelector("select"),
      range = panel.querySelector("input");
    select.value = read().sound;
    range.value = read().volume;
    const save = () =>
      localStorage.setItem(
        key,
        JSON.stringify({
          ...read(),
          sound: select.value,
          volume: Number(range.value),
        }),
      );
    select.onchange = save;
    range.oninput = save;
    panel.querySelector("button").onclick = async () => {
      panel.querySelector("small").textContent = (await manager.preview())
        ? "Sound played"
        : "Sound unavailable or call active";
    };
    const content = document.querySelector(".profile-content");
    if (content) content.append(panel);
  }
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", controls, { once: true });
  else controls();
  const observer = new MutationObserver(controls);
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  window.addEventListener("pagehide", () => observer.disconnect(), {
    once: true,
  });
})();
