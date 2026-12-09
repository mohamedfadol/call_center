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
  const conversationIcons = [
    ["#2563eb", "M4 4h16v12H4z M4 12h5l2 3h2l2-3h5"],
    ["#0891b2", "M4 4h16v13H9l-5 4z M12 7v7 M8.5 10.5h7"],
    ["#d97706", "M3 11a9 9 0 1 1 3 7 M3 4v7h7"],
    ["#16a34a", "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18 M8 12l3 3 5-6"],
    ["#64748b", "M3 4h18v5H3z M5 9v11h14V9 M10 13h4"],
    ["#9333ea", "M3 8h17l-4-4 M21 16H4l4 4"],
    ["#4f46e5", "M3 3l18 9-18 9 4-9z M7 12h14"],
  ];
  const phonePath =
    "M5 3h4l2 5-3 2a13 13 0 0 0 6 6l2-3 5 2v4c0 2-2 2-3 2C10 20 4 14 3 6c0-2 1-3 2-3";
  const callIcons = [
    ["#2563eb", phonePath + " M15 3h6v6 M21 3l-7 7"],
    ["#16a34a", phonePath + " M14 6l2 2 5-5"],
    ["#dc2626", phonePath + " M15 3l6 6 M21 3l-6 6"],
    ["#0891b2", "M12 6a8 8 0 1 0 0 16a8 8 0 1 0 0-16 M10 2h4 M12 10v5l3 2"],
    ["#4f46e5", phonePath + " M14 3v7h7 M14 10l7-7"],
    ["#ea580c", phonePath + " M3 3l18 18"],
    ["#9333ea", phonePath + " M14 5h7l-3-3 M21 5l-3 3"],
  ];
  const statusIcons = {
    online: [
      "Online",
      "#16a34a",
      "M3 9a14 14 0 0 1 18 0 M6 13a9 9 0 0 1 12 0 M9 17a4 4 0 0 1 6 0 M12 21h.01",
    ],
    available: [
      "Available",
      "#0d9488",
      "M10 3a4 4 0 1 0 0 8a4 4 0 1 0 0-8 M3 21v-3a5 5 0 0 1 5-5h4 M15 17l2 2 4-5",
    ],
    busy: ["Busy", "#dc2626", "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18 M8 12h8"],
    away: [
      "Away",
      "#d97706",
      "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18 M12 7v5l4 2",
    ],
    onCall: ["On call", "#2563eb", phonePath],
    offline: [
      "Offline",
      "#64748b",
      "M3 3l18 18 M3 9l2-1 M9 5a14 14 0 0 1 12 4 M6 13l3-2 M15 11l3 2 M9 17a4 4 0 0 1 6 0 M12 21h.01",
    ],
    total: [
      "Total agents",
      "#6366f1",
      "M9 3a4 4 0 1 0 0 8a4 4 0 1 0 0-8 M2 21v-3a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v3 M17 3a4 4 0 0 1 0 8 M18 13a5 5 0 0 1 4 5v3",
    ],
  };
  function metrics(id, items) {
    $(id).replaceChildren(
      ...items.map(([label, value], i) => {
        const c = el("div", undefined, "pd-card");
        const status = id === "pd-status-summary" ? statusIcons[label] : null;
        const icon =
          id === "pd-conversations"
            ? conversationIcons[i]
            : id === "pd-calls"
              ? callIcons[i]
              : status
                ? status.slice(1)
                : null;
        if (icon) {
          if (status) {
            if (label === "total") c.classList.add("pd-total-card");
            label = status[0];
          }
          const [color, path] = icon;
          c.classList.add("pd-icon-card");
          c.tabIndex = 0;
          c.setAttribute("aria-label", label + ": " + (value ?? "N/A"));
          const badge = el("span", undefined, "pd-metric-icon");
          badge.style.color = color;
          badge.style.backgroundColor = color + "12";
          const svg = document.createElementNS(
            "http://www.w3.org/2000/svg",
            "svg",
          );
          svg.setAttribute("viewBox", "0 0 24 24");
          svg.setAttribute("aria-hidden", "true");
          const shape = document.createElementNS(svg.namespaceURI, "path");
          for (const [k, v] of Object.entries({
            d: path,
            fill: "none",
            stroke: "currentColor",
            "stroke-width": "1.7",
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
          }))
            shape.setAttribute(k, v);
          svg.append(shape);
          badge.append(svg);
          c.append(
            badge,
            el("strong", String(value ?? "N/A")),
            el("span", label, "pd-metric-tooltip"),
          );
        } else
          c.append(el("small", label), el("strong", String(value ?? "N/A")));
        return c;
      }),
    );
  }
  function chart(series) {
    const root = $("pd-chart");
    root.replaceChildren();
    if (!series.length) {
      root.append(el("p", "No activity in this period", "text-secondary"));
      return;
    }
    const keys = ["outbound", "received", "resolved"],
      labels = ["Outbound calls", "Received assignments", "Resolved"],
      colors = ["#2563eb", "#0d9488", "#9333ea"];
    const legend = el("div", undefined, "pd-chart-legend");
    keys.forEach((k, j) => {
      const item = el("span");
      const dot = el("i");
      dot.style.backgroundColor = colors[j];
      item.append(
        dot,
        document.createTextNode(
          labels[j] +
            " · " +
            series.reduce((sum, r) => sum + (Number(r[k]) || 0), 0),
        ),
      );
      legend.append(item);
    });
    root.append(legend);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 760 260");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Daily personal activity");
    const add = (tag, a, t) => {
      const n = document.createElementNS(svg.namespaceURI, tag);
      Object.entries(a).forEach(([k, v]) => n.setAttribute(k, v));
      if (t !== undefined) n.textContent = t;
      svg.append(n);
      return n;
    };
    const max = Math.max(
        1,
        ...series.flatMap((r) => keys.map((k) => Number(r[k]) || 0)),
      ),
      step = Math.max(1, Math.ceil(max / 4)),
      top = step * Math.ceil(max / step),
      x = (i) => 44 + ((i + 0.5) * 696) / series.length,
      y = (v) => 218 - (v / top) * 192;
    for (let v = 0; v <= top; v += step) {
      add("line", { x1: 44, x2: 740, y1: y(v), y2: y(v), stroke: "#e2e8f0" });
      add(
        "text",
        {
          x: 34,
          y: y(v) + 4,
          "text-anchor": "end",
          "font-size": 11,
          fill: "#64748b",
        },
        v,
      );
    }
    const width = Math.min(16, 696 / series.length / 4);
    series.forEach((r, i) =>
      keys.forEach((k, j) => {
        const v = Number(r[k]) || 0;
        if (!v) return;
        const bar = add("rect", {
          x: x(i) + (j - 1.5) * width,
          y: y(v),
          width: Math.max(1, width - 1),
          height: 218 - y(v),
          rx: 1,
          fill: colors[j],
        });
        const title = document.createElementNS(svg.namespaceURI, "title");
        title.textContent = r.day + " · " + labels[j] + ": " + v;
        bar.append(title);
      }),
    );
    const ticks = Math.min(7, series.length);
    for (let j = 0; j < ticks; j++) {
      const i =
        ticks === 1 ? 0 : Math.round((j * (series.length - 1)) / (ticks - 1));
      add(
        "text",
        {
          x: x(i),
          y: 242,
          "font-size": 11,
          "text-anchor":
            i === 0 ? "start" : i === series.length - 1 ? "end" : "middle",
          fill: "#64748b",
        },
        series[i].day.slice(5),
      );
    }
    root.append(svg);
    if (!series.some((r) => keys.some((k) => Number(r[k]) > 0)))
      root.append(
        el(
          "p",
          "No recorded activity for these three metrics.",
          "pd-chart-empty",
        ),
      );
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
