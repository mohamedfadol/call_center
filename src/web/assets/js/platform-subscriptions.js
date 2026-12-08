window.initializeSubscriptions = async function (api, permissions) {
  const $ = (id) => document.getElementById(id),
    has = (a) => permissions.includes("platform.subscriptions." + a),
    root = $("subscriptionContent");
  if (!has("view")) throw Error("Subscription access denied");
  const modal = new bootstrap.Modal($("subModal"));
  let page = 1,
    total = 0,
    busy = false,
    save = null,
    saving = false;
  const el = (tag, text, cls) => {
    const n = document.createElement(tag);
    if (text !== undefined) n.textContent = text;
    if (cls) n.className = cls;
    return n;
  };
  const error = (e) => {
    $("dashboardError").textContent = e.message;
    $("dashboardError").classList.remove("d-none");
  };
  const run = (fn) => Promise.resolve().then(fn).catch(error);
  const button = (text, fn, cls = "btn-outline-secondary") => {
    const b = el("button", text, "btn btn-sm " + cls + " me-1 mb-1");
    PlatformUI.icon(
      b,
      {
        Details: "eye",
        activate: "check",
        renew: "clock",
        suspend: "shield-alert",
        cancel: "circle-x",
        expire: "clock",
        resume: "circle-check",
        trial: "clock",
      }[text] || "chevron-right",
    );
    b.type = "button";
    b.addEventListener("click", () => run(fn));
    return b;
  };
  const field = (label, type = "text") => {
    const l = el("label", label, "form-label");
    const input = el(
      type === "select" ? "select" : type === "textarea" ? "textarea" : "input",
      undefined,
      type === "select" ? "form-select" : "form-control",
    );
    if (type !== "select" && type !== "textarea") input.type = type;
    l.append(input);
    l.classList.add("d-block");
    $("subForm").append(l);
    return input;
  };
  const option = (select, value, text) => {
    const o = el("option", text);
    o.value = value;
    select.append(o);
  };
  function open(title, fn) {
    $("subTitle").textContent = title;
    $("subForm").replaceChildren();
    $("subError").classList.add("d-none");
    save = fn;
    $("subSave").classList.toggle("d-none", !fn);
    $("subSave").disabled = false;
    modal.show();
  }
  $("subModal").addEventListener("hide.bs.modal", (e) => {
    if (saving) e.preventDefault();
  });
  $("subForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!save || saving) return;
    saving = true;
    $("subSave").disabled = true;
    $("subError").classList.add("d-none");
    try {
      await save();
      saving = false;
      modal.hide();
      await load();
    } catch (e) {
      $("subError").textContent = e.message;
      $("subError").classList.remove("d-none");
    } finally {
      saving = false;
      $("subSave").disabled = false;
    }
  });
  const date = (v) => (v ? new Date(v).toLocaleString() : "—");
  async function details(s) {
    const d = await api("/subscriptions/" + s.id);
    open(d.organization.name + " · " + d.planName, null);
    const f = $("subForm");
    f.append(
      PlatformUI.summary([
        ["Status", d.status],
        ["Price", d.amount + " " + d.currency],
        ["Billing interval", d.billingInterval],
        ["Period start", date(d.periodStart)],
        ["Period end", date(d.periodEnd)],
        ["Trial ends", date(d.trialEndsAt)],
        ["Cancel at period end", d.cancelAtPeriodEnd ? "Yes" : "No"],
      ]),
      el("h6", "Entitlements"),
      PlatformUI.table(
        ["Feature", "Allowance", "Usage"],
        d.entitlements.map((x) => [
          x.featureName,
          x.enabled ? (x.limitValue ?? "Enabled") : "Disabled",
          d.usage?.[x.featureCode] ?? "Unavailable",
        ]),
      ),
      el("h6", "Recent events (up to 100)"),
      PlatformUI.table(
        ["Date", "Action", "From", "To", "Reason"],
        d.events.map((x) => [
          date(x.createdAt),
          x.action,
          x.fromStatus,
          x.toStatus,
          x.metadata?.reason,
        ]),
      ),
    );
  }

  function action(s, a) {
    let reason, days, at;
    open(
      a.charAt(0).toUpperCase() + a.slice(1) + " · " + s.organization.name,
      () =>
        api("/subscriptions/" + s.id + "/" + a, {
          method: "POST",
          body: {
            reason: reason.value,
            expectedUpdatedAt: s.updatedAt,
            ...(days ? { trialDays: Number(days.value) } : {}),
            ...(at ? { atPeriodEnd: at.checked } : {}),
          },
        }),
    );
    $("subForm").append(el("p", "Current status: " + s.status));
    if (["activate", "renew"].includes(a))
      $("subForm").append(
        el(
          "div",
          "Manual service grant only. This does not collect payment or issue an invoice.",
          "alert alert-warning",
        ),
      );
    if (a === "trial") {
      days = field("Trial days", "number");
      days.min = 1;
      days.max = 90;
      days.value = 14;
      days.required = true;
    }
    if (a === "cancel" && s.periodEnd) {
      at = field("Cancel at period end", "checkbox");
      at.className = "form-check-input ms-2";
    }
    reason = field("Reason", "textarea");
    reason.required = true;
    reason.minLength = 3;
    reason.maxLength = 500;
  }
  async function create() {
    let org, price, reason;
    open("New subscription", () =>
      api("/subscriptions", {
        method: "POST",
        body: {
          organizationId: org.value,
          priceId: price.value,
          reason: reason.value,
        },
      }),
    );
    $("subSave").disabled = true;
    const search = field("Find organization");
    org = field("Organization", "select");
    org.required = true;
    price = field("Published price", "select");
    price.required = true;
    reason = field("Reason", "textarea");
    reason.required = true;
    reason.minLength = 3;
    reason.maxLength = 500;
    let op = 1;
    const info = el("p", "", "small text-secondary");
    const controls = el("div");
    const prev = button("Previous organizations", async () => {
        if (op > 1) {
          op--;
          await options();
        }
      }),
      next = button("Next organizations", async () => {
        op++;
        await options();
      });
    controls.append(prev, next, info);
    $("subForm").insertBefore(controls, price.parentElement);
    async function options() {
      const d = await api(
        "/subscriptions/options?" +
          new URLSearchParams({ search: search.value, page: op }),
      );
      org.replaceChildren();
      price.replaceChildren();
      option(org, "", "Select organization");
      option(price, "", "Select price");
      for (const x of d.organizations) option(org, x.id, x.name);
      for (const x of d.prices)
        option(
          price,
          x.id,
          x.plan.name +
            " · " +
            x.amount +
            " " +
            x.currency +
            " / " +
            x.billingInterval,
        );
      prev.disabled = op <= 1;
      next.disabled = op * 50 >= d.total;
      info.textContent = d.total + " eligible organizations";
      $("subSave").disabled = false;
    }
    search.addEventListener("change", () =>
      run(async () => {
        op = 1;
        await options();
      }),
    );
    await options();
  }
  async function load() {
    if (busy) return;
    busy = true;
    try {
      const q = new URLSearchParams({
        search: $("subSearch").value,
        page,
        perPage: 20,
      });
      if ($("subStatus").value) q.set("status", $("subStatus").value);
      const d = await api("/subscriptions?" + q);
      total = d.total;
      $("subRows").replaceChildren();
      $("subStats").replaceChildren();
      for (const status of ["TOTAL", "ACTIVE", "TRIALING", "PENDING"]) {
        const col = el("div", undefined, "col-6 col-lg-3");
        const c = el("div", undefined, "card card-body");
        const label = el("span", status, "small text-secondary");
        PlatformUI.icon(
          label,
          {
            TOTAL: "package",
            ACTIVE: "circle-check",
            TRIALING: "clock",
            PENDING: "clock",
          }[status],
        );
        c.append(
          label,
          el(
            "strong",
            String(
              status === "TOTAL"
                ? d.groups.reduce((a, g) => a + g._count._all, 0)
                : (d.groups.find((g) => g.status === status)?._count._all ?? 0),
            ),
            "fs-4",
          ),
        );
        col.append(c);
        $("subStats").append(col);
      }
      for (const s of d.items) {
        const r = el("tr");
        for (const v of [s.organization.name, s.planName])
          r.append(el("td", v));
        const st = el("td");
        st.append(
          el(
            "span",
            s.status,
            "badge " +
              ({
                ACTIVE: "text-bg-success",
                TRIALING: "text-bg-info",
                PENDING: "text-bg-warning",
              }[s.status] ?? "text-bg-secondary"),
          ),
        );
        r.append(
          st,
          el("td", s.amount + " " + s.currency + " / " + s.billingInterval),
          el("td", date(s.periodEnd)),
        );
        const a = el("td");
        a.append(button("Details", () => details(s)));
        const actions =
          {
            PENDING: ["trial", "activate", "cancel"],
            TRIALING: ["activate", "suspend", "cancel", "expire"],
            ACTIVE: ["renew", "suspend", "cancel", "expire"],
            PAST_DUE: ["renew", "cancel", "expire"],
            SUSPENDED: ["resume", "cancel", "expire"],
          }[s.status] ?? [];
        for (const x of actions)
          if (has(x)) a.append(button(x, () => action(s, x)));
        r.append(a);
        $("subRows").append(r);
      }
      if (!d.items.length) {
        const r = el("tr");
        const c = el(
          "td",
          "No subscriptions found",
          "text-center text-secondary py-4",
        );
        c.colSpan = 6;
        r.append(c);
        $("subRows").append(r);
      }
      $("subPage").textContent =
        "Page " +
        page +
        " of " +
        Math.max(1, Math.ceil(total / 20)) +
        " · " +
        total +
        " results";
      $("subPrev").disabled = page <= 1;
      $("subNext").disabled = page * 20 >= total;
    } finally {
      busy = false;
    }
  }
  $("subFilter").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!busy) {
      page = 1;
      run(load);
    }
  });
  $("subPrev").onclick = () => {
    if (!busy && page > 1) {
      page--;
      run(load);
    }
  };
  $("subNext").onclick = () => {
    if (!busy && page * 20 < total) {
      page++;
      run(load);
    }
  };
  $("subAdd").classList.toggle("d-none", !has("create"));
  $("subAdd").onclick = () => run(create);
  root.classList.remove("d-none");
  await load();
};
