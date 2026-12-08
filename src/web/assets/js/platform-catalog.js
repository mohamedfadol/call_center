window.initializePlatformCatalog = async (api, permissions) => {
  const $ = (id) => document.getElementById(id),
    has = (p) => permissions.includes("platform." + p);
  let mode = "plans",
    page = 1,
    total = 0,
    busy = false;
  const modalNode = $("catDialog");
  if (!window.bootstrap?.Modal)
    throw new Error("Bootstrap Modal failed to load");
  const modal = bootstrap.Modal.getOrCreateInstance(modalNode, {
    backdrop: "static",
    keyboard: false,
  });
  const error = (e) => {
    const target = modalNode.classList.contains("show")
      ? $("catModalError")
      : $("dashboardError");
    target.textContent = e.message;
    target.classList.remove("d-none");
  };
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const run = async (fn) => {
    if (busy) return;
    busy = true;
    $("catModalSave").disabled = true;
    try {
      $("dashboardError").classList.add("d-none");
      $("catModalError").classList.add("d-none");
      await fn();
    } catch (e) {
      error(e);
    } finally {
      busy = false;
      $("catModalSave").disabled = !$("catModalForm")?.onsubmit;
    }
  };
  const button = (text, fn) => {
    const b = el("button", text, "btn btn-sm btn-outline-primary me-1 mb-1");
    PlatformUI.icon(
      b,
      {
        Details: "eye",
        Edit: "edit",
        Features: "clipboard-check",
        Prices: "credit-card",
        "Add price": "plus",
        Publish: "check",
      }[text] || "package",
    );
    b.type = "button";
    b.onclick = () => run(fn);
    return b;
  };
  const close = () => modal.hide();
  modalNode.addEventListener("hide.bs.modal", (e) => {
    if (busy && !allowClose) e.preventDefault();
  });
  let allowClose = false;
  modalNode.addEventListener("hidden.bs.modal", () => {
    $("catEditor").replaceChildren();
    $("catModalError").classList.add("d-none");
  });
  function editor(title) {
    const box = $("catEditor");
    box.replaceChildren();
    $("catModalTitle").textContent = title;
    $("catModalError").classList.add("d-none");
    $("catModalSave").textContent = "Save";
    $("catModalSave").className = "btn btn-primary";
    $("catModalSave").classList.remove("d-none");
    $("catModalSave").disabled = true;
    const form = el("form");
    form.id = "catModalForm";
    box.append(form);
    modal.show();
    return form;
  }
  function field(form, label, value = "", type = "text", choices) {
    const l = el("label", label, "form-label d-block mb-2");
    const input = el(
      choices ? "select" : "input",
      undefined,
      choices ? "form-select" : "form-control",
    );
    if (choices)
      for (const c of choices) {
        const o = el("option", c);
        o.value = c;
        input.append(o);
      }
    else input.type = type;
    input.value = value ?? "";
    l.append(input);
    form.append(l);
    return input;
  }
  function save(form, fn, label = "Save", danger = false) {
    const b = $("catModalSave");
    b.textContent = label;
    b.className = danger ? "btn btn-danger" : "btn btn-primary";
    form.onsubmit = (e) => {
      e.preventDefault();
      run(async () => {
        await fn();
        allowClose = true;
        try {
          close();
        } finally {
          allowClose = false;
        }
        await load();
      });
    };
  }
  function confirmAction(item, a) {
    const label = a[0].toUpperCase() + a.slice(1);
    const f = editor(label + " package");
    f.append(el("p", label + " " + item.name + "?"));
    f.append(
      el(
        "p",
        a === "publish"
          ? "This makes the package available for future subscriptions."
          : "This removes the package from new subscription offerings.",
        "text-secondary small",
      ),
    );
    save(
      f,
      () => api("/plans/" + item.id + "/" + a, { method: "POST" }),
      label,
      a === "archive",
    );
  }
  function edit(item) {
    const f = editor(
      item ? "Edit " + item.name : "Create " + mode.slice(0, -1),
    );
    const name = field(f, "Name", item?.name);
    name.required = true;
    name.maxLength = 150;
    const desc = field(f, "Description", item?.description);
    desc.maxLength = 500;
    const code = !item ? field(f, "Code (lowercase, underscores)") : null;
    if (code) code.required = true;
    const sort =
      mode === "plans"
        ? field(f, "Sort order", item?.sortOrder ?? 0, "number")
        : null;
    const type =
      mode === "features" && !item
        ? field(f, "Type", "BOOLEAN", "text", ["BOOLEAN", "LIMIT"])
        : null;
    save(f, async () => {
      const body = { name: name.value, description: desc.value || null };
      if (code) body.code = code.value;
      if (sort) body.sortOrder = Number(sort.value);
      if (type) body.valueType = type.value;
      await api("/" + mode + (item ? "/" + item.id : ""), {
        method: item ? "PATCH" : "POST",
        body,
      });
    });
  }
  async function mappings(item) {
    const f = editor("Features: " + item.name);
    let all = [],
      p = 1;
    while (true) {
      const d = await api("/features?status=ACTIVE&perPage=100&page=" + p++);
      all.push(...d.items);
      if (all.length >= d.total || !d.items.length) break;
    }
    const rows = all.map((feature) => {
      const old = item.features.find((x) => x.featureId === feature.id);
      const line = el("div", undefined, "border-bottom py-2");
      const enabled = el("input");
      enabled.type = "checkbox";
      enabled.checked = !!old?.enabled;
      const label = el("label", undefined, "d-flex gap-2");
      label.append(enabled, document.createTextNode(feature.name));
      line.append(label);
      const limit =
        feature.valueType === "LIMIT"
          ? field(line, "Limit", old?.limitValue ?? 1, "number")
          : null;
      if (limit) {
        limit.min = "1";
        limit.step = "1";
      }
      f.append(line);
      return { feature, enabled, limit };
    });
    save(f, () =>
      api("/plans/" + item.id + "/features", {
        method: "PUT",
        body: rows.map((r) => ({
          featureId: r.feature.id,
          enabled: r.enabled.checked,
          limitValue:
            r.enabled.checked && r.limit ? Number(r.limit.value) : null,
        })),
      }),
    );
  }
  function pricing(item) {
    const f = editor("Prices: " + item.name);
    const rows = [];
    const add = (old = {}) => {
      const row = el("div", undefined, "border rounded p-2 mb-2");
      const interval = field(
        row,
        "Interval",
        old.billingInterval ?? "MONTHLY",
        "text",
        ["MONTHLY", "ANNUAL"],
      );
      const currency = field(row, "Currency", old.currency ?? "SAR");
      const amount = field(row, "Amount", old.amount ?? "");
      amount.required = true;
      const record = { row, interval, currency, amount };
      rows.push(record);
      row.append(
        button("Remove", async () => {
          rows.splice(rows.indexOf(record), 1);
          row.remove();
        }),
      );
      f.prepend(row);
    };
    item.prices.forEach(add);
    f.append(button("Add price", async () => add()));
    save(f, () =>
      api("/plans/" + item.id + "/prices", {
        method: "PUT",
        body: rows.map((r) => ({
          billingInterval: r.interval.value,
          currency: r.currency.value,
          amount: r.amount.value,
        })),
      }),
    );
  }
  async function load() {
    const q = new URLSearchParams({
      page: String(page),
      perPage: "20",
      search: $("catSearch").value,
    });
    if ($("catStatus").value) q.set("status", $("catStatus").value);
    const d = await api("/" + mode + "?" + q);
    total = d.total;
    $("catAdd").textContent = mode === "plans" ? "Add package" : "Add feature";
    PlatformUI.icon($("catAdd"), "plus");
    for (const m of ["plans", "features"]) {
      const tab = $(m === "plans" ? "catPlans" : "catFeatures");
      tab.classList.toggle("active", mode === m);
      tab.setAttribute("aria-pressed", String(mode === m));
    }
    $("catRows").replaceChildren();
    $("catAdd").classList.toggle("d-none", !has(mode + ".create"));
    for (const item of d.items) {
      const col = el("div", undefined, "catalog-cell");
      const card = el("article", undefined, "catalog-card h-100");
      const top = el("div", undefined, "catalog-card-top");
      const mark = el("span", undefined, "catalog-mark");
      PlatformUI.icon(mark, mode === "plans" ? "package" : "clipboard-check");
      const status = el(
        "span",
        item.status,
        "catalog-status status-" + item.status.toLowerCase(),
      );
      top.append(mark, status);
      card.append(
        top,
        el("h2", item.name),
        el("div", item.code, "catalog-code"),
        el("p", item.description || "", "catalog-description"),
      );
      if (mode === "plans") {
        const prices = el("div", undefined, "catalog-prices");
        if (!item.prices.length)
          prices.append(el("p", "No pricing configured", "text-secondary"));
        for (const p of [...item.prices].sort(
          (a, b) =>
            Number(a.billingInterval === "ANNUAL") -
            Number(b.billingInterval === "ANNUAL"),
        )) {
          const line = el("div", undefined, "catalog-price");
          line.append(
            el(
              "strong",
              Number(p.amount).toLocaleString("en-US", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              }),
            ),
            el(
              "span",
              p.currency +
                " / " +
                (p.billingInterval === "MONTHLY" ? "month" : "year"),
            ),
          );
          prices.append(line);
        }
        card.append(prices);
        const features = el("div", undefined, "catalog-features");
        features.append(el("h3", "Included features"));
        for (const m of item.features.filter((x) => x.enabled)) {
          const line = el("div", undefined, "catalog-feature");
          line.append(
            el("span", "✓", "catalog-check"),
            el("span", m.feature.name),
          );
          if (m.limitValue !== null)
            line.append(el("strong", String(m.limitValue)));
          features.append(line);
        }
        if (!item.features.some((x) => x.enabled))
          features.append(el("p", "No features configured", "text-secondary"));
        card.append(features);
      } else card.append(el("p", item.valueType, "catalog-type"));
      const actions = el("div", undefined, "catalog-actions");
      if (mode === "plans")
        actions.append(
          button("Price history", async () => {
            const f = editor("Price history: " + item.name);
            $("catModalSave").classList.add("d-none");
            let pg = 1;
            const draw = async () => {
              const d = await api(
                "/plans/" +
                  item.id +
                  "/price-history?page=" +
                  pg +
                  "&perPage=20",
              );
              f.replaceChildren(
                PlatformUI.table(
                  ["Version", "Interval", "Amount", "Currency", "Status"],
                  d.items.map((p) => [
                    p.version,
                    p.billingInterval,
                    p.amount,
                    p.currency,
                    p.status,
                  ]),
                ),
              );
              const prev = button("Previous", async () => {
                pg--;
                await draw();
              });
              const next = button("Next", async () => {
                pg++;
                await draw();
              });
              prev.disabled = pg <= 1;
              next.disabled = pg * 20 >= d.total;
              f.append(
                prev,
                el(
                  "span",
                  " Page " +
                    pg +
                    " / " +
                    Math.max(1, Math.ceil(d.total / 20)) +
                    " ",
                ),
                next,
              );
            };
            await draw();
          }),
        );
      actions.append(
        button("Details", async () => {
          const f = editor(item.name);
          $("catModalSave").classList.add("d-none");
          f.append(
            PlatformUI.summary([
              ["Name", item.name],
              ["Code", item.code],
              ["Status", item.status],
              ["Description", item.description],
              ...(mode === "features" ? [["Type", item.valueType]] : []),
            ]),
          );
          if (mode === "plans") {
            f.append(
              el("h6", "Pricing"),
              PlatformUI.table(
                ["Interval", "Amount", "Currency", "Status"],
                item.prices.map((p) => [
                  p.billingInterval,
                  p.amount,
                  p.currency,
                  p.status,
                ]),
              ),
              el("h6", "Features"),
              PlatformUI.table(
                ["Feature", "Enabled", "Limit"],
                item.features.map((m) => [
                  m.feature.name,
                  m.enabled ? "Yes" : "No",
                  m.limitValue,
                ]),
              ),
            );
          }
        }),
      );
      if (
        has(mode + ".update") &&
        (mode === "features" || item.status === "DRAFT")
      ) {
        actions.append(button("Edit", async () => edit(item)));
        if (mode === "plans") {
          if (has("features.view"))
            actions.append(button("Features", () => mappings(item)));
          actions.append(button("Prices", async () => pricing(item)));
        }
      }
      if (mode === "plans")
        for (const a of item.status === "DRAFT"
          ? ["publish", "archive"]
          : item.status === "ACTIVE"
            ? ["unpublish", "archive"]
            : []) {
          if (has("plans." + a))
            actions.append(
              button(a[0].toUpperCase() + a.slice(1), async () =>
                confirmAction(item, a),
              ),
            );
        }
      card.append(actions);
      col.append(card);
      $("catRows").append(col);
    }
    if (!d.items.length)
      $("catRows").append(
        el(
          "div",
          "No matching results. Try another search or status.",
          "catalog-empty",
        ),
      );
    $("catPage").textContent =
      `Page ${page} / ${Math.max(1, Math.ceil(total / 20))} (${total})`;
    $("catPrev").disabled = page <= 1;
    $("catNext").disabled = page * 20 >= total;
  }
  for (const m of ["plans", "features"]) {
    const b = $(m === "plans" ? "catPlans" : "catFeatures");
    b.classList.toggle("d-none", !has(m + ".view"));
    b.onclick = () =>
      run(async () => {
        mode = m;
        page = 1;
        $("catStatus").value = "";
        $("catSearch").value = "";
        close();
        await load();
      });
  }
  if (!has("plans.view")) {
    if (!has("features.view")) throw new Error("Permission denied");
    mode = "features";
  }
  $("catAdd").onclick = () => run(async () => edit(null));
  $("catFilter").onsubmit = (e) => {
    e.preventDefault();
    run(async () => {
      page = 1;
      await load();
    });
  };
  $("catPrev").onclick = () =>
    run(async () => {
      if (page > 1) {
        page--;
        await load();
      }
    });
  $("catNext").onclick = () =>
    run(async () => {
      if (page * 20 < total) {
        page++;
        await load();
      }
    });
  $("catalogContent").classList.remove("d-none");
  await load();
};
