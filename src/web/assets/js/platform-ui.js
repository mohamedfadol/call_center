(() => {
  "use strict";
  const paths = {
    "layout-dashboard": "M3 3h7v9H3z M14 3h7v5h-7z M14 12h7v9h-7z M3 16h7v5H3z",
    "building-2": "M4 21V3h12v18 M16 9h4v12 M2 21h20 M8 7h4 M8 11h4 M8 15h4",
    package: "M3 7l9-4 9 4v10l-9 4-9-4z M3 7l9 5 9-5 M12 12v9",
    "credit-card": "M3 5h18v14H3z M3 10h18 M6 15h4",
    wallet: "M3 5h16v14H3z M15 10h7v5h-7z",
    globe:
      "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20 M2 12h20 M12 2c-6 6-6 14 0 20 M12 2c6 6 6 14 0 20",
    mail: "M3 5h18v14H3z M3 5l9 8 9-8",
    users:
      "M9 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8 M2 21v-3q0-5 7-5t7 5v3 M17 4q7 3 0 7 M18 14q4 1 4 7",
    "user-round": "M12 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8 M4 21v-3q0-5 8-5t8 5v3",
    "shield-check": "M12 2l9 4v6q0 6-9 10-9-4-9-10V6z M7 12l3 3 6-6",
    "shield-alert": "M12 2l9 4v6q0 6-9 10-9-4-9-10V6z M12 7v6 M12 16h.01",
    "scroll-text": "M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5",
    settings:
      "M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5 5l3 3 M16 16l3 3 M5 19l3-3 M16 8l3-3 M12 6a6 6 0 1 0 0 12a6 6 0 1 0 0-12",
    "circle-check": "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20 M7 12l3 3 7-7",
    "circle-x": "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20 M8 8l8 8 M16 8l-8 8",
    clock: "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20 M12 6v6l4 2",
    headset: "M3 14v-3a9 9 0 0 1 18 0v6q0 4-7 4 M3 11h4v7H3z M17 11h4v7h-4z",
    "log-out": "M10 3H3v18h7 M9 12h13 M17 7l5 5-5 5",
    menu: "M3 6h18 M3 12h18 M3 18h18",
    "clipboard-check": "M5 5h14v16H5z M9 3h6v4H9z M8 13l3 3 5-5",
    eye: "M2 12q10-16 20 0-10 16-20 0 M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6",
    plus: "M12 4v16 M4 12h16",
    search: "M10 3a7 7 0 1 0 0 14a7 7 0 1 0 0-14 M15 15l6 6",
    "chevron-left": "M15 5l-7 7 7 7",
    "chevron-right": "M9 5l7 7-7 7",
    edit: "M4 16l12-12 4 4-12 12H4z",
    check: "M4 12l5 5L20 6",
    "user-check":
      "M12 11a4 4 0 1 0 0-8a4 4 0 1 0 0 8 M4 21v-3q0-5 8-5t8 5v3 M17 12l2 2 4-4",
  };
  const ns = "http://www.w3.org/2000/svg";
  function refresh() {
    document.querySelectorAll("[data-lucide]").forEach((n) => {
      const key = n.dataset.lucide;
      if (!paths[key]) return;
      const s = document.createElementNS(ns, "svg");
      for (const [k, v] of Object.entries({
        viewBox: "0 0 24 24",
        width: "20",
        height: "20",
        fill: "none",
        stroke: "currentColor",
        "stroke-width": "1.7",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        "aria-hidden": "true",
        class: "platform-icon " + (n.className || ""),
      }))
        s.setAttribute(k, v);
      const p = document.createElementNS(ns, "path");
      p.setAttribute("d", paths[key]);
      s.append(p);
      n.replaceWith(s);
    });
  }
  function icon(n, key) {
    const i = document.createElement("i");
    i.dataset.lucide = key;
    n.prepend(i);
    return n;
  }
  function node(tag, text, cls) {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  }
  function summary(pairs) {
    const grid = node("div", null, "detail-grid");
    for (const [k, v] of pairs) {
      const c = node("div", null, "detail-field");
      c.append(node("small", k), node("strong", String(v ?? "Not set")));
      grid.append(c);
    }
    return grid;
  }
  function table(headers, rows) {
    const wrap = node("div", null, "table-responsive detail-table");
    const t = node("table", null, "table table-hover align-middle mb-0");
    const h = t.createTHead().insertRow();
    headers.forEach((x) => h.append(node("th", x)));
    const b = t.createTBody();
    for (const row of rows) {
      const r = b.insertRow();
      row.forEach((x) => r.append(node("td", String(x ?? "—"))));
    }
    if (!rows.length) {
      const c = b.insertRow().insertCell();
      c.colSpan = headers.length;
      c.textContent = "No records";
    }
    wrap.append(t);
    return wrap;
  }
  window.PlatformUI = { icon, summary, table, node };
  window.lucide = { createIcons: refresh };
  new MutationObserver(refresh).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  refresh();
})();
