(() => {
  "use strict";
  const $ = (id) => document.getElementById(id),
    el = (tag, text, cls) => {
      const n = document.createElement(tag);
      if (text !== undefined) n.textContent = text;
      if (cls) n.className = cls;
      return n;
    };
  const token = localStorage.getItem("bevatel_token");
  let reportSeq = 0,
    presenceSeq = 0,
    page = 1,
    size = 10,
    presenceBusy = false,
    stopped = false;
  const today = () =>
      new Date(Date.now() + 10800000).toISOString().slice(0, 10),
    ms = (v) => Date.parse(v + "T00:00:00Z");
  function login() {
    if (localStorage.getItem("bevatel_token") !== token) return;
    stopped = true;
    for (const k of [
      "bevatel_token",
      "bevatel_email",
      "bevatel_user",
      "bevatel_user_id",
      "user",
      "auth_user",
    ])
      localStorage.removeItem(k);
    let host = window;
    try {
      if (parent !== window && parent.__bevatelPersistentShell) host = parent;
      if (host.__bvSidebarPermissionStore)
        Object.assign(host.__bvSidebarPermissionStore, {
          token: null,
          data: null,
          until: 0,
          pending: null,
        });
    } catch (_) {}
    host.location.replace("/login");
  }
  async function api(url, options = {}) {
    const r = await fetch(url, {
      ...options,
      headers: {
        ...(options.headers || {}),
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
    if (r.status === 401) {
      login();
      throw Error("Session expired");
    }
    const j = await r.json();
    if (!r.ok || !j.success)
      throw Error(j.message || "Unable to load dashboard");
    if (stopped || localStorage.getItem("bevatel_token") !== token)
      throw Error("Session changed");
    return j.data;
  }
  function preset(d) {
    $("pd-to").value = today();
    $("pd-from").value = new Date(ms(today()) - (d - 1) * 86400000)
      .toISOString()
      .slice(0, 10);
  }
  function metrics(id, items) {
    $(id).replaceChildren(
      ...items.map(([label, value]) => {
        const c = el("div", undefined, "pd-card");
        c.append(el("small", label), el("strong", String(value ?? "N/A")));
        return c;
      }),
    );
  }
  function chart(series) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 600 230");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Daily personal activity");
    const add = (tag, a, t) => {
      const n = document.createElementNS(svg.namespaceURI, tag);
      Object.entries(a).forEach(([k, v]) => n.setAttribute(k, v));
      if (t !== undefined) n.textContent = t;
      svg.append(n);
    };
    const keys = ["outbound", "received", "resolved"],
      max = Math.max(1, ...series.flatMap((r) => keys.map((k) => r[k]))),
      x = (i) =>
        series.length === 1 ? 300 : 40 + (i * 540) / (series.length - 1),
      y = (v) => 195 - (v / max) * 175;
    for (let i = 0; i <= 4; i++) {
      const v = (max * i) / 4;
      add("line", { x1: 40, x2: 580, y1: y(v), y2: y(v), stroke: "#e2e8f0" });
      add(
        "text",
        { x: 34, y: y(v) + 4, "text-anchor": "end", "font-size": 11 },
        Math.round(v),
      );
    }
    keys.forEach((k, j) => {
      const color = ["#2563eb", "#0d9488", "#9333ea"][j];
      add("polyline", {
        points: series.map((r, i) => `${x(i)},${y(r[k])}`).join(" "),
        fill: "none",
        stroke: color,
        "stroke-width": 2,
      });
      if (series.length <= 30)
        series.forEach((r, i) =>
          add("circle", { cx: x(i), cy: y(r[k]), r: 3, fill: color }),
        );
    });
    [
      ...new Set([0, Math.floor((series.length - 1) / 2), series.length - 1]),
    ].forEach((i) =>
      add(
        "text",
        {
          x: x(i),
          y: 216,
          "font-size": 10,
          "text-anchor":
            i === 0 ? "start" : i === series.length - 1 ? "end" : "middle",
        },
        series[i].day.slice(5),
      ),
    );
    $("pd-chart").replaceChildren(svg);
  }
  async function report() {
    const from = $("pd-from").value,
      to = $("pd-to").value,
      days = (ms(to) - ms(from)) / 86400000 + 1;
    if (!Number.isInteger(days) || days < 1 || days > 90 || to > today()) {
      $("pd-filter-error").textContent =
        "Select 1–90 days ending today or earlier.";
      return;
    }
    $("pd-filter-error").textContent = "";
    const seq = ++reportSeq;
    $("pd-report").setAttribute("aria-busy", "true");
    $("pd-skeleton").hidden = false;
    $("pd-data").hidden = true;
    $("pd-error").textContent = "";
    try {
      const d = await api(
        `/api/dashboard/overview?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      );
      if (seq !== reportSeq) return;
      const t = d.totals;
      metrics("pd-conversations", [
        ["Assignments received", t.received],
        ["Created", t.created],
        ["Reopened", t.reopened],
        ["Resolved", t.resolved],
        ["Closed", t.closed],
        ["Transfers performed", t.transferred],
        ["Message sent events", t.messages],
      ]);
      metrics("pd-calls", [
        ["Tracked outbound", t.outbound],
        ["Answered outbound", t.answered],
        ["Outbound no answer", t.noAnswer],
        [
          "Average talk time",
          d.averageTalkSeconds == null
            ? "N/A"
            : `${Math.floor(d.averageTalkSeconds / 60)}m ${d.averageTalkSeconds % 60}s`,
        ],
        ["Incoming", null],
        ["Missed incoming", null],
        ["Call transfers", null],
      ]);
      metrics(
        "pd-current",
        d.current.map((r) => [r.status, r.count]),
      );
      if (!d.current.length)
        $("pd-current").textContent = "No assigned conversations";
      chart(d.series);
      $("pd-data").hidden = false;
    } catch (e) {
      if (seq === reportSeq) $("pd-error").textContent = e.message;
    } finally {
      if (seq === reportSeq) {
        $("pd-skeleton").hidden = true;
        $("pd-report").setAttribute("aria-busy", "false");
      }
    }
  }
  function pagination(d) {
    const nav = $("pd-pages");
    nav.replaceChildren();
    const add = (label, p, disabled, active = false) => {
      const li = el("span", undefined, "page-item" + (active ? " active" : ""));
      const b = el("button", label, "page-link");
      b.type = "button";
      b.disabled = disabled;
      if (active) b.setAttribute("aria-current", "page");
      b.onclick = () => {
        page = p;
        loadPresence();
      };
      li.append(b);
      nav.append(li);
    };
    add("«", 1, page === 1);
    add("‹", page - 1, page === 1);
    const first = Math.max(1, Math.min(page - 2, d.totalPages - 4));
    for (let p = first; p <= Math.min(d.totalPages, first + 4); p++)
      add(String(p), p, p === page, p === page);
    add("›", page + 1, page >= d.totalPages);
    add("»", d.totalPages, page >= d.totalPages);
    $("pd-results").textContent = d.total
      ? `${(page - 1) * size + 1}–${Math.min(page * size, d.total)} of ${d.total}`
      : "0 results";
  }
  async function loadPresence(quiet = false) {
    if (stopped || (presenceBusy && quiet)) return;
    const seq = ++presenceSeq;
    presenceBusy = true;
    const list = $("pd-presence-list");
    list.setAttribute("aria-busy", "true");
    if (!quiet) {
      list.replaceChildren(
        ...Array.from({ length: 4 }, () =>
          el("div", undefined, "pd-sk pd-sk-line"),
        ),
      );
      $("pd-pages").replaceChildren();
      $("pd-results").textContent = "";
    }
    $("pd-presence-error").textContent = "";
    try {
      const d = await api(
        `/api/dashboard/presence?page=${page}&perPage=${size}&teamId=${encodeURIComponent($("pd-team").value)}&status=${encodeURIComponent($("pd-status").value)}`,
      );
      if (seq !== presenceSeq) return;
      if (page > d.totalPages) {
        page = d.totalPages;
        presenceBusy = false;
        return loadPresence();
      }
      $("pd-online").textContent = d.summary.online;
      metrics("pd-status-summary", Object.entries(d.summary));
      const team = $("pd-team"),
        selected = team.value;
      team.replaceChildren(
        new Option("All teams", ""),
        ...d.teams.map((t) => new Option(t.name, t.id)),
      );
      team.value = selected;
      list.replaceChildren(
        ...d.items.map((u) => {
          const row = el("div", undefined, "pd-person");
          const info = el("div");
          info.append(
            el("strong", u.name),
            el("small", u.teams.map((t) => t.name).join(", ") || "No team"),
          );
          const state = el("span", u.status.replaceAll("_", " "));
          state.dataset.status = u.status;
          row.append(info, state);
          return row;
        }),
      );
      if (!d.items.length) list.textContent = "No matching agents";
      pagination(d);
    } catch (e) {
      if (seq === presenceSeq) {
        $("pd-presence-error").textContent = e.message;
        list.replaceChildren();
        $("pd-online").textContent = "—";
        $("pd-pages").replaceChildren();
        $("pd-results").textContent = "";
      }
    } finally {
      if (seq === presenceSeq) {
        presenceBusy = false;
        list.setAttribute("aria-busy", "false");
      }
    }
  }
  let myBusy = false;
  async function myPresence() {
    if (myBusy || stopped) return;
    myBusy = true;
    try {
      const d = await api("/api/agent-presence/me");
      renderMine(d);
      $("pd-my-error").textContent = "";
    } catch (e) {
      $("pd-my-error").textContent = e.message;
      $("pd-availability").disabled = true;
    } finally {
      myBusy = false;
    }
  }
  function renderMine(d) {
    $("pd-availability").value = d.availability;
    $("pd-availability").dataset.saved = d.availability;
    $("pd-availability").disabled = false;
    $("pd-effective").textContent = d.effectiveStatus;
    $("pd-connection").textContent = d.connected ? "Connected" : "Disconnected";
  }
  if (!token) {
    login();
    return;
  }
  $("pd-availability").onchange = async () => {
    const select = $("pd-availability");
    if (myBusy) return;
    myBusy = true;
    select.disabled = true;
    try {
      renderMine(
        await api("/api/agent-presence/me", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ availability: select.value }),
        }),
      );
      $("pd-my-error").textContent = "";
      loadPresence(true);
    } catch (e) {
      select.value = select.dataset.saved;
      $("pd-my-error").textContent = e.message;
      select.disabled = false;
    } finally {
      myBusy = false;
    }
  };
  for (const id of ["pd-team", "pd-status"])
    $(id).onchange = () => {
      page = 1;
      loadPresence();
    };
  myPresence();
  $("pd-from").max = $("pd-to").max = today();
  preset(7);
  $("pd-filter").onsubmit = (e) => {
    e.preventDefault();
    report();
  };
  document.querySelectorAll("[data-days]").forEach(
    (b) =>
      (b.onclick = () => {
        preset(Number(b.dataset.days));
        report();
      }),
  );
  $("pd-size").onchange = () => {
    size = Number($("pd-size").value);
    page = 1;
    loadPresence();
  };
  $("pd-refresh").onclick = () => loadPresence();
  report();
  loadPresence();
  const timer = setInterval(() => {
    loadPresence(true);
    myPresence();
  }, 30000);
  let socket, heartbeat;
  if (typeof window.io === "function") {
    socket = window.io({ auth: { token } });
    let refresh;
    const schedule = () => {
      if (refresh) return;
      refresh = setTimeout(() => {
        refresh = null;
        loadPresence(true);
        myPresence();
      }, 5000);
    };
    socket.on("agent.presence", schedule);
    socket.on("agent.presence.updated", schedule);
    socket.on("disconnect", () => {
      $("pd-connection").textContent = "Disconnected";
      clearInterval(heartbeat);
    });
    socket.on("connect", () => {
      myPresence();
      schedule();
      socket.emit("agent.presence.heartbeat");
      clearInterval(heartbeat);
      heartbeat = setInterval(() => {
        if (socket.connected) socket.emit("agent.presence.heartbeat");
      }, 30000);
    });
  }
  window.addEventListener(
    "pagehide",
    () => {
      stopped = true;
      clearInterval(timer);
      clearInterval(heartbeat);
      socket?.disconnect();
    },
    { once: true },
  );
})();
