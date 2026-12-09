(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const form = $("perf-filter");
  if (!form) return;
  const from = $("perf-from"),
    to = $("perf-to");
  const dayMs = 86400000;
  const today = () =>
    new Date(Date.now() + 10800000).toISOString().slice(0, 10);
  const dateMs = (v) => Date.parse(v + "T00:00:00Z");
  function preset(days) {
    const end = today();
    to.value = end;
    from.value = new Date(dateMs(end) - (days - 1) * dayMs)
      .toISOString()
      .slice(0, 10);
  }
  function markPreset() {
    form.querySelectorAll("[data-days]").forEach((b) => {
      const active =
        to.value === today() &&
        (dateMs(to.value) - dateMs(from.value)) / dayMs + 1 ===
          Number(b.dataset.days);
      b.setAttribute("aria-pressed", String(active));
    });
  }
  let sequence = 0;
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  function render(data) {
    const t = data.totals;
    const cards = [
      ["Outbound calls (tracked)", t.outbound],
      ["Answered outbound", t.answered],
      ["Outbound no answer", t.noAnswer],
      [
        "Average talk time",
        data.averageTalkSeconds === null
          ? "N/A"
          : `${Math.floor(data.averageTalkSeconds / 60)}m ${data.averageTalkSeconds % 60}s`,
      ],
      ["Incoming calls", "N/A"],
      ["Missed incoming", "N/A"],
      ["Call transfers", "N/A"],
      ["Assignments received", t.received],
      ["Created conversations", t.created],
      ["Reopened", t.reopened],
      ["Resolved", t.resolved],
      ["Closed", t.closed],
      ["Transfers performed", t.transferred],
      ["Message sent events", t.messages],
    ];
    const groups = [
      ["Telephony", "Recorded call activity", cards.slice(0, 7)],
      ["Conversations", "Your recorded inbox actions", cards.slice(7)],
    ];
    $("perf-cards").replaceChildren(
      ...groups.map(([title, subtitle, items]) => {
        const section = el("section", undefined, "perf-group");
        const heading = el("div", undefined, "perf-group-heading");
        heading.append(el("h3", title), el("p", subtitle));
        const grid = el("div", undefined, "perf-cards");
        items.forEach(([label, value], i) => {
          const n = el("article", undefined, "perf-metric");
          n.dataset.tone =
            value === "N/A" ? "muted" : title === "Telephony" ? "blue" : "teal";
          const icon = el(
            "span",
            title === "Telephony" ? "☎" : "▤",
            "perf-icon",
          );
          icon.setAttribute("aria-hidden", "true");
          n.append(
            icon,
            el("span", label, "perf-label"),
            el("strong", String(value)),
            el(
              "small",
              value === "N/A" ? "Tracking unavailable" : "Selected period",
            ),
          );
          grid.append(n);
        });
        section.append(heading, grid);
        return section;
      }),
    );
    const series = data.series,
      keys = ["outbound", "received", "resolved"],
      colors = ["#1674b8", "#0d9488", "#7c3aed"];
    const max = Math.max(1, ...series.flatMap((r) => keys.map((k) => r[k])));
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 480 200");
    svg.setAttribute("role", "img");
    svg.setAttribute(
      "aria-label",
      "Daily outbound calls, received assignments and resolved conversations",
    );
    const add = (tag, attrs, text) => {
      const n = document.createElementNS(svg.namespaceURI, tag);
      Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
      if (text !== undefined) n.textContent = text;
      svg.append(n);
    };
    for (let i = 0; i <= 4; i++) {
      const y = 170 - i * 36;
      add("line", { x1: 38, x2: 465, y1: y, y2: y, stroke: "#cbd5e1" });
      add(
        "text",
        {
          x: 32,
          y: y + 4,
          "text-anchor": "end",
          "font-size": 10,
          fill: "currentColor",
        },
        String(Math.round((max * i) / 4)),
      );
    }
    const x = (i) =>
        series.length === 1 ? 251 : 38 + (i * 427) / (series.length - 1),
      y = (v) => 170 - (v / max) * 144;
    keys.forEach((k, j) => {
      add("polyline", {
        points: series.map((r, i) => `${x(i)},${y(r[k])}`).join(" "),
        fill: "none",
        stroke: colors[j],
        "stroke-width": 2,
      });
      series.forEach((r, i) => {
        if (series.length <= 30)
          add("circle", { cx: x(i), cy: y(r[k]), r: 3, fill: colors[j] });
      });
    });
    [0, Math.floor((series.length - 1) / 2), series.length - 1]
      .filter((v, i, a) => a.indexOf(v) === i)
      .forEach((i) =>
        add(
          "text",
          {
            x: x(i),
            y: 190,
            "text-anchor":
              i === 0 ? "start" : i === series.length - 1 ? "end" : "middle",
            "font-size": 10,
            fill: "currentColor",
          },
          series[i].day.slice(5),
        ),
      );
    $("perf-trend").replaceChildren(
      svg,
      el(
        "p",
        "Blue: outbound · Teal: received · Purple: resolved",
        "perf-legend",
      ),
    );
    const total = data.current.reduce((a, r) => a + r.count, 0);
    const nodes = [];
    for (const r of data.current) {
      const row = el("div", undefined, "perf-status-row");
      row.append(el("span", r.status), el("strong", String(r.count)));
      const bar = el("div", undefined, "perf-bar"),
        fill = el("i");
      fill.style.width = `${total ? (r.count / total) * 100 : 0}%`;
      bar.append(fill);
      nodes.push(row, bar);
    }
    $("perf-status").replaceChildren(
      ...(nodes.length
        ? nodes
        : [el("p", "No currently assigned conversations.")]),
    );
  }
  async function load() {
    const request = ++sequence;
    const state = $("perf-state"),
      body = $("perf-body"),
      skeleton = $("perf-skeleton");
    body.hidden = true;
    skeleton.hidden = false;
    state.hidden = false;
    state.classList.add("perf-visually-hidden");
    state.textContent = "Loading performance…";
    $("perf-title").closest("section").setAttribute("aria-busy", "true");
    try {
      const result = await profileApiRequest(
        `/api/profile/performance?from=${encodeURIComponent(from.value)}&to=${encodeURIComponent(to.value)}`,
      );
      if (request !== sequence) return;
      render(result.data);
      body.hidden = false;
      state.textContent = "Performance loaded.";
    } catch (e) {
      if (request === sequence) {
        state.classList.remove("perf-visually-hidden");
        state.textContent =
          e.message ||
          "Unable to load performance. Apply the date range to retry.";
      }
    } finally {
      if (request === sequence) {
        skeleton.hidden = true;
        $("perf-title").closest("section").setAttribute("aria-busy", "false");
      }
    }
  }
  function apply() {
    const days = (dateMs(to.value) - dateMs(from.value)) / dayMs + 1;
    if (
      !Number.isInteger(days) ||
      days < 1 ||
      days > 90 ||
      to.value > today()
    ) {
      $("perf-filter-error").textContent =
        "Choose a valid range of 1–90 days, ending today or earlier.";
      return;
    }
    $("perf-filter-error").textContent = "";
    markPreset();
    load();
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    apply();
  });
  form.querySelectorAll("[data-days]").forEach((b) =>
    b.addEventListener("click", () => {
      preset(Number(b.dataset.days));
      apply();
    }),
  );
  [from, to].forEach((input) => {
    input.max = today();
    input.addEventListener("change", markPreset);
  });
  preset(7);
  apply();
})();
