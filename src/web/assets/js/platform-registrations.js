window.initializeRegistrations = async function (api, permissions) {
  const $ = (id) => document.getElementById(id),
    el = PlatformUI.node,
    has = (a) => permissions.includes("platform.registrations." + a);
  if (!has("view")) throw Error("Registration access denied");
  const modal = new bootstrap.Modal($("regModal"));
  let page = 1,
    total = 0,
    busy = false,
    save = null;
  const error = (e) => {
    $("dashboardError").textContent = e.message;
    $("dashboardError").classList.remove("d-none");
  };
  const run = (fn) => Promise.resolve().then(fn).catch(error);
  function button(label, fn) {
    const b = el("button", label, "btn btn-sm btn-outline-secondary me-1 mb-1");
    b.type = "button";
    b.onclick = () => run(fn);
    return b;
  }
  function open(title, fn) {
    $("regTitle").textContent = title;
    $("regFields").replaceChildren();
    $("regError").classList.add("d-none");
    save = fn;
    $("regSave").classList.toggle("d-none", !fn);
    modal.show();
  }
  function field(label, value = "", type = "text") {
    const l = el("label", label, "form-label d-block mb-3"),
      n = el(
        type === "select" ? "select" : "input",
        null,
        type === "select" ? "form-select" : "form-control",
      );
    if (type !== "select") n.type = type;
    n.required = true;
    n.value = value;
    l.append(n);
    $("regFields").append(l);
    return n;
  }
  async function edit(item) {
    const prices = await api("/registrations/options");
    open(item ? "Edit registration" : "Create registration", async () => {
      await api("/registrations" + (item ? "/" + item.id : ""), {
        method: item ? "PATCH" : "POST",
        body: {
          organizationName: name.value,
          slug: slug.value,
          adminName: admin.value,
          email: email.value,
          priceId: price.value,
        },
      });
    });
    const name = field("Organization name", item?.organizationName),
      slug = field("Slug", item?.slug),
      admin = field("Administrator name", item?.adminName),
      email = field("Email", item?.email, "email"),
      price = field("Package", "", "select");
    for (const p of prices) {
      const opt = el(
        "option",
        `${p.plan.name} / ${p.billingInterval} / ${p.amount} ${p.currency}`,
      );
      opt.value = p.id;
      price.append(opt);
    }
    if (item) price.value = item.priceId;
  }
  async function detail(item) {
    const r = await api("/registrations/" + item.id);
    open("Registration details", null);
    for (const [k, v] of Object.entries({
      Organization: r.organizationName,
      Slug: r.slug,
      Administrator: r.adminName,
      Email: r.email,
      Package: r.price.plan.name,
      Price: r.price.amount + " " + r.price.currency,
      Status: r.status,
      Verified: r.emailVerifiedAt || "Not verified",
      Created: r.createdAt,
    }))
      $("regFields").append(el("p", k + ": " + v));
    if (has("history")) {
      const h = await api("/registrations/" + r.id + "/history");
      $("regFields").append(
        PlatformUI.table(
          ["Action", "Actor", "Date", "Reason"],
          h.map((x) => [
            x.action,
            x.platformUser?.name,
            x.createdAt,
            x.metadata?.reason,
          ]),
        ),
      );
    }
  }
  function transition(item, action) {
    open(action + " registration", async () => {
      await api(
        "/registrations/" +
          item.id +
          (action === "archive" ? "" : "/" + action),
        {
          method: action === "archive" ? "DELETE" : "POST",
          body: { reason: reason.value },
        },
      );
    });
    const reason = field("Reason");
    reason.minLength = 3;
    reason.maxLength = 500;
  }
  async function load() {
    if (busy) return;
    busy = true;
    try {
      const q = new URLSearchParams({
        page: String(page),
        search: $("regSearch").value,
      });
      if ($("regStatus").value) q.set("status", $("regStatus").value);
      const d = await api("/registrations?" + q);
      total = d.total;
      if (page > 1 && total <= (page - 1) * 20) {
        page = Math.max(1, Math.ceil(total / 20));
        busy = false;
        return load();
      }
      $("regStats").replaceChildren();
      for (const s of [
        "PENDING_EMAIL_VERIFICATION",
        "PENDING_APPROVAL",
        "APPROVED",
        "REJECTED",
        "ARCHIVED",
      ]) {
        const c = el("div", null, "col-6 col-lg"),
          card = el("div", null, "platform-card h-100");
        card.append(
          el(
            "div",
            String(d.groups.find((x) => x.status === s)?._count._all || 0),
            "stat-value",
          ),
          el("div", s.replaceAll("_", " "), "stat-label"),
        );
        c.append(card);
        $("regStats").append(c);
      }
      $("regRows").replaceChildren();
      for (const r of d.items) {
        const tr = el("tr");
        for (const v of [
          r.organizationName,
          r.email,
          r.price.plan.name,
          r.status,
        ])
          tr.append(el("td", v));
        const td = el("td");
        td.append(button("Details", () => detail(r)));
        const pending = [
          "PENDING_EMAIL_VERIFICATION",
          "PENDING_APPROVAL",
        ].includes(r.status);
        if (pending && has("update")) td.append(button("Edit", () => edit(r)));
        if (
          r.status === "PENDING_APPROVAL" &&
          r.emailVerifiedAt &&
          has("approve")
        )
          td.append(button("Approve", () => transition(r, "approve")));
        if (pending && has("reject"))
          td.append(button("Reject", () => transition(r, "reject")));
        if ((pending || r.status === "REJECTED") && has("delete"))
          td.append(button("Archive", () => transition(r, "archive")));
        tr.append(td);
        $("regRows").append(tr);
      }
      if (!d.items.length) {
        const tr = el("tr"),
          td = el("td", "No registrations found", "text-center text-secondary");
        td.colSpan = 5;
        tr.append(td);
        $("regRows").append(tr);
      }
      $("regPage").textContent =
        `Page ${page} / ${Math.max(1, Math.ceil(total / 20))} (${total} results)`;
      $("regPrev").disabled = page === 1;
      $("regNext").disabled = page * 20 >= total;
    } finally {
      busy = false;
    }
  }
  $("regCreate").classList.toggle("d-none", !has("create"));
  $("regCreate").onclick = () => run(() => edit(null));
  $("regFilter").onsubmit = (e) => {
    e.preventDefault();
    if (!busy) {
      page = 1;
      run(load);
    }
  };
  $("regPrev").onclick = () => {
    if (!busy && page > 1) {
      page--;
      run(load);
    }
  };
  $("regNext").onclick = () => {
    if (!busy && page * 20 < total) {
      page++;
      run(load);
    }
  };
  $("regForm").onsubmit = async (e) => {
    e.preventDefault();
    if (!save || $("regSave").disabled) return;
    $("regSave").disabled = true;
    try {
      await save();
      modal.hide();
      await load();
    } catch (e) {
      $("regError").textContent = e.message;
      $("regError").classList.remove("d-none");
    } finally {
      $("regSave").disabled = false;
    }
  };
  await load();
};
