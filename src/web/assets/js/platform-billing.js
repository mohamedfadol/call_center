window.initializeBilling = async function (api, permissions) {
  const $ = (id) => document.getElementById(id),
    has = (a) => permissions.includes("platform.billing." + a),
    el = PlatformUI.node;
  if (!has("view")) throw Error("Billing access denied");
  const modal = new bootstrap.Modal($("billModal"));
  let page = 1,
    total = 0,
    busy = false,
    saving = false,
    save = null;
  const error = (e) => {
    $("dashboardError").textContent = e.message;
    $("dashboardError").classList.remove("d-none");
  };
  const run = (fn) => Promise.resolve().then(fn).catch(error);
  const date = (v) => (v ? new Date(v).toLocaleDateString() : "—");
  function button(text, fn, icon = "eye") {
    const b = el("button", text, "btn btn-sm btn-outline-secondary me-1");
    b.type = "button";
    PlatformUI.icon(b, icon);
    b.onclick = () => run(fn);
    return b;
  }
  function open(title, fn) {
    $("billTitle").textContent = title;
    $("billForm").replaceChildren();
    $("billError").classList.add("d-none");
    save = fn;
    $("billSave").classList.toggle("d-none", !fn);
    $("billSave").disabled = false;
    modal.show();
  }
  function field(label, type = "text") {
    const l = el("label", label, "form-label d-block mb-3");
    const n = el(
      type === "select" ? "select" : "input",
      null,
      type === "select" ? "form-select" : "form-control",
    );
    if (type !== "select") n.type = type;
    n.required = true;
    l.append(n);
    $("billForm").append(l);
    return n;
  }
  $("billModal").addEventListener("hide.bs.modal", (e) => {
    if (saving) e.preventDefault();
  });
  $("billForm").onsubmit = async (e) => {
    e.preventDefault();
    if (!save || saving) return;
    saving = true;
    $("billSave").disabled = true;
    try {
      await save();
      saving = false;
      modal.hide();
      await load();
    } catch (e) {
      $("billError").textContent = e.message;
      $("billError").classList.remove("d-none");
    } finally {
      saving = false;
      $("billSave").disabled = false;
    }
  };
  async function details(i) {
    const d = await api("/billing/" + i.id);
    open(d.number, null);
    $("billForm").append(
      PlatformUI.summary([
        ["Organization", d.subscription.organization.name],
        ["Package", d.subscription.planName],
        ["Status", d.status],
        ["Purpose", d.purpose],
        ["Applied", date(d.appliedAt)],
        ["Period", date(d.periodStart) + " – " + date(d.periodEnd)],
        ["Subtotal", d.subtotal + " " + d.currency],
        ["Discount", d.discountAmount],
        [
          "Tax rate",
          d.taxRate == null ? "Legacy / not recorded" : d.taxRate + "%",
        ],
        ["Tax amount", d.taxAmount],
        ["Total", d.total + " " + d.currency],
        ["Due date", date(d.dueAt)],
      ]),
      el("h6", "Invoice items"),
      PlatformUI.table(
        ["Description", "Amount"],
        d.items.map((x) => [x.description, x.amount]),
      ),
      el("h6", "Recent payments (up to 100)"),
      PlatformUI.table(
        ["Provider", "Amount", "Status"],
        d.payments.map((x) => [x.provider, x.amount, x.status]),
      ),
    );
  }
  async function payments(i, page = 1) {
    const d = await api("/billing/" + i.id + "/payments?page=" + page);
    open("Payments · " + i.number, null);
    $("billForm").append(
      PlatformUI.summary([
        ["Invoice total", i.total + " " + i.currency],
        ["Confirmed", d.paid + " " + i.currency],
        ["Outstanding", d.remaining + " " + i.currency],
      ]),
    );
    if (i.status === "OPEN" && has("payments.create"))
      $("billForm").append(button("Record payment", () => record(i), "plus"));
    for (const p of d.items) {
      const c = el("div", null, "border rounded p-3 mb-2");
      c.append(
        PlatformUI.summary([
          ["Reference", p.externalReference],
          ["Provider", p.provider],
          ["Amount", p.amount + " " + p.currency],
          ["Status", p.status],
          ["Paid date", date(p.paidAt)],
        ]),
      );
      if (p.status === "PENDING")
        for (const a of ["confirm", "reject"])
          if (has("payments." + a))
            c.append(button(a, () => paymentAction(i, p, a), "check"));
      $("billForm").append(c);
    }
    if (page > 1)
      $("billForm").append(
        button("Previous", () => payments(i, page - 1), "chevron-left"),
      );
    if (page * 20 < d.total)
      $("billForm").append(
        button("Next", () => payments(i, page + 1), "chevron-right"),
      );
  }
  function record(i) {
    let amount, provider, reference, reason;
    open("Record payment", () =>
      api("/billing/" + i.id + "/payments", {
        method: "POST",
        body: {
          amount: amount.value,
          provider: provider.value,
          externalReference: reference.value,
          reason: reason.value,
        },
      }),
    );
    amount = field("Amount (" + i.currency + ")", "number");
    amount.min = ".01";
    amount.step = ".01";
    provider = field("Method", "select");
    for (const v of ["BANK_TRANSFER", "CASH", "MANUAL"]) {
      const o = el("option", v);
      o.value = v;
      provider.append(o);
    }
    reference = field("Payment reference");
    reference.minLength = 3;
    reference.maxLength = 191;
    reason = field("Reason");
    reason.minLength = 3;
    reason.maxLength = 500;
  }
  function paymentAction(i, p, a) {
    let reason;
    open(a + " payment", () =>
      api("/billing/" + i.id + "/payments/" + p.id + "/" + a, {
        method: "POST",
        body: { reason: reason.value },
      }),
    );
    $("billForm").append(
      PlatformUI.summary([
        ["Reference", p.externalReference],
        ["Amount", p.amount + " " + p.currency],
      ]),
    );
    reason = field("Reason");
    reason.minLength = 3;
    reason.maxLength = 500;
  }
  function action(i, a) {
    let reason;
    open(a + " invoice", () =>
      api("/billing/" + i.id + "/" + a, {
        method: "POST",
        body: { reason: reason.value },
      }),
    );
    $("billForm").append(
      el("p", i.number + " · " + i.total + " " + i.currency),
    );
    reason = field("Reason");
    reason.minLength = 3;
    reason.maxLength = 500;
  }
  async function settings() {
    const d = await api("/billing/settings");
    let rate, reason;
    open("Tax settings", () =>
      api("/billing/settings", {
        method: "PUT",
        body: { taxRate: rate.value, reason: reason.value },
      }),
    );
    rate = field("Tax rate (%)", "number");
    rate.min = 0;
    rate.max = 100;
    rate.step = ".01";
    rate.value = d?.taxRate ?? "";
    reason = field("Reason");
    reason.minLength = 3;
    reason.maxLength = 500;
  }
  async function create() {
    let sub, discount, reason, purpose;
    open("Create draft invoice", () =>
      api("/billing", {
        method: "POST",
        body: {
          subscriptionId: sub.value,
          purpose: purpose.value,
          discountAmount: discount.value,
          reason: reason.value,
        },
      }),
    );
    const search = field("Find organization");
    search.required = false;
    sub = field("Subscription", "select");
    purpose = field("Invoice purpose", "select");
    for (const v of ["MANUAL", "INITIAL", "RENEWAL"]) {
      const o = el("option", v);
      o.value = v;
      purpose.append(o);
    }
    discount = field("Discount amount", "number");
    discount.min = 0;
    discount.step = ".01";
    discount.value = "0";
    reason = field("Reason");
    reason.minLength = 3;
    reason.maxLength = 500;
    let p = 1;
    const prev = button(
        "Previous",
        async () => {
          p--;
          await options();
        },
        "chevron-left",
      ),
      next = button(
        "Next",
        async () => {
          p++;
          await options();
        },
        "chevron-right",
      );
    $("billForm").insertBefore(prev, discount.parentElement);
    $("billForm").insertBefore(next, discount.parentElement);
    async function options() {
      $("billSave").disabled = true;
      const d = await api(
        "/billing/options?" +
          new URLSearchParams({ search: search.value, page: p }),
      );
      sub.replaceChildren();
      const empty = el("option", "Select subscription");
      empty.value = "";
      sub.append(empty);
      for (const x of d.items) {
        const o = el(
          "option",
          x.organization.name +
            " · " +
            x.status +
            " · " +
            x.planName +
            " · " +
            x.amount +
            " " +
            x.currency,
        );
        o.value = x.id;
        sub.append(o);
      }
      prev.disabled = p <= 1;
      next.disabled = p * 20 >= d.total;
      $("billSave").disabled = false;
    }
    search.onchange = () =>
      run(async () => {
        p = 1;
        await options();
      });
    await options();
  }
  async function load() {
    if (busy) return;
    busy = true;
    try {
      const q = new URLSearchParams({ search: $("billSearch").value, page });
      if ($("billStatus").value) q.set("status", $("billStatus").value);
      const d = await api("/billing?" + q);
      total = d.total;
      $("billStats").replaceChildren();
      for (const g of d.groups) {
        const col = el("div", null, "col-6 col-lg-3");
        const c = el("div", null, "card card-body");
        const label = el(
          "span",
          g.status + " · " + g.currency,
          "small text-secondary",
        );
        PlatformUI.icon(label, "wallet");
        c.append(
          label,
          el("strong", String(g._sum.total ?? 0) + " " + g.currency, "fs-5"),
          el("small", g._count._all + " invoices"),
        );
        col.append(c);
        $("billStats").append(col);
      }
      $("billRows").replaceChildren();
      for (const i of d.items) {
        const r = el("tr");
        for (const v of [
          i.number,
          i.subscription.organization.name,
          i.total + " " + i.currency,
        ])
          r.append(el("td", v));
        const st = el("td");
        st.append(
          el(
            "span",
            i.status,
            "badge " +
              ({ OPEN: "text-bg-warning", PAID: "text-bg-success" }[i.status] ||
                "text-bg-secondary"),
          ),
        );
        r.append(st, el("td", date(i.dueAt)));
        const a = el("td");
        a.append(button("Details", () => details(i)));
        if (has("payments.view"))
          a.append(button("Payments", () => payments(i), "wallet"));
        if (i.status === "DRAFT")
          for (const x of ["issue", "void"])
            if (has(x)) a.append(button(x, () => action(i, x), "check"));
        r.append(a);
        $("billRows").append(r);
      }
      if (!d.items.length) {
        const r = el("tr");
        const c = el("td", "No invoices found", "text-center py-4");
        c.colSpan = 6;
        r.append(c);
        $("billRows").append(r);
      }
      $("billPage").textContent =
        "Page " +
        page +
        " / " +
        Math.max(1, Math.ceil(total / 20)) +
        " · " +
        total +
        " invoices";
      $("billPrev").disabled = page <= 1;
      $("billNext").disabled = page * 20 >= total;
    } finally {
      busy = false;
    }
  }
  $("billFilter").onsubmit = (e) => {
    e.preventDefault();
    if (!busy) {
      page = 1;
      run(load);
    }
  };
  $("billPrev").onclick = () => {
    if (!busy && page > 1) {
      page--;
      run(load);
    }
  };
  $("billNext").onclick = () => {
    if (!busy && page * 20 < total) {
      page++;
      run(load);
    }
  };
  for (const [key, permission, fn] of [
    ["billAdd", "create", create],
    ["billSettings", "settings", settings],
  ]) {
    $(key).classList.toggle("d-none", !has(permission));
    $(key).onclick = () => run(fn);
  }
  $("billingContent").classList.remove("d-none");
  await load();
};
