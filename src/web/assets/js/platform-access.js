window.initializePlatformAccess = async function (api, permissions, user) {
  const $ = (id) => document.getElementById(id),
    el = PlatformUI.node,
    has = (p) => permissions.includes("platform." + p),
    section = $("accessContent").dataset.section;
  if (
    user.code !== "OWNER" ||
    !has(section === "users" ? "users.view" : "permissions.view")
  )
    throw Error("Access denied");
  const modal = new bootstrap.Modal($("accessModal"));
  let page = 1,
    total = 0,
    busy = false,
    save = null;
  const run = (fn) =>
    Promise.resolve()
      .then(fn)
      .catch((e) => {
        $("dashboardError").textContent = e.message;
        $("dashboardError").classList.remove("d-none");
      });
  function button(label, fn) {
    const b = el("button", label, "btn btn-sm btn-outline-secondary me-1");
    b.type = "button";
    b.onclick = () => run(fn);
    return b;
  }
  function open(title, fn) {
    $("accessTitle").textContent = title;
    $("accessFields").replaceChildren();
    $("accessError").classList.add("d-none");
    save = fn;
    $("accessSave").classList.toggle("d-none", !fn);
    modal.show();
  }
  function field(label, value = "", type = "text", options = []) {
    const l = el("label", label, "form-label d-block mb-3"),
      n = el(
        options.length ? "select" : "input",
        null,
        options.length ? "form-select" : "form-control",
      );
    if (options.length) {
      for (const v of options) {
        const o = el("option", v);
        o.value = v;
        n.append(o);
      }
    } else n.type = type;
    n.required = true;
    n.value = value;
    l.append(n);
    $("accessFields").append(l);
    return n;
  }
  function edit(u) {
    open(u ? "Edit user" : "Create user", async () => {
      const body = {
        name: name.value,
        email: email.value,
        role: u ? u.role : role.value,
        status: status.value,
      };
      if (!u) body.password = pw.value;
      await api("/access/users" + (u ? "/" + u.id : ""), {
        method: u ? "PATCH" : "POST",
        body,
      });
    });
    const name = field("Name", u?.name),
      email = field("Email", u?.email, "email"),
      role = field("Role", u?.role || "SUPPORT", "text", [
        "ADMIN",
        "SUPPORT",
        "BILLING",
      ]),
      status = field("Status", u?.status || "ACTIVE", "text", [
        "ACTIVE",
        "SUSPENDED",
      ]);
    if (u) role.disabled = true;
    const pw = u ? null : field("Initial password", "", "password");
    if (pw) {
      pw.minLength = 12;
      pw.autocomplete = "new-password";
    }
  }
  function reset(u) {
    open("Reset password for " + u.name, () =>
      api("/access/users/" + u.id + "/reset-password", {
        method: "POST",
        body: { password: pw.value },
      }),
    );
    const pw = field("New password", "", "password");
    pw.minLength = 12;
    pw.autocomplete = "new-password";
    $("accessFields").append(
      el("p", "Existing sessions will be revoked.", "text-secondary"),
    );
  }
  async function details(u) {
    const d = await api("/access/users/" + u.id);
    open("User details", null);
    for (const [k, v] of Object.entries(d))
      $("accessFields").append(el("p", k + ": " + (v ?? "—")));
  }
  function grants(r, all) {
    open("Permissions: " + r.code, () =>
      api("/access/roles/" + r.id + "/permissions", {
        method: "PUT",
        body: {
          permissionIds: checks.filter((c) => c.checked).map((c) => c.value),
        },
      }),
    );
    const checks = [];
    for (const p of all) {
      if (/^platform\.(users|permissions|settings)\./.test(p.code)) continue;
      const l = el("label", null, "form-check d-block mb-2"),
        c = el("input", null, "form-check-input");
      c.type = "checkbox";
      c.value = p.id;
      c.checked = r.permissionIds.includes(p.id);
      checks.push(c);
      l.append(c, el("span", p.code, "form-check-label"));
      $("accessFields").append(l);
    }
    $("accessFields").append(
      el(
        "p",
        "Saving replaces the role grants and revokes its existing sessions.",
        "text-secondary",
      ),
    );
  }
  function optional(label, value) {
    const n = field(label, value || "");
    n.required = false;
    return n;
  }
  function editRole(r) {
    open(r ? "Edit role" : "Create role", () =>
      api("/access/roles" + (r ? "/" + r.id : ""), {
        method: r ? "PATCH" : "POST",
        body: {
          ...(r ? {} : { code: code.value }),
          name: name.value,
          description: desc.value,
          active: active.value === "Active",
        },
      }),
    );
    const code = field("Code", r?.code || "");
    code.disabled = !!r;
    const name = field("Name", r?.name || ""),
      desc = optional("Description", r?.description),
      active = field("Status", r && !r.active ? "Inactive" : "Active", "text", [
        "Active",
        "Inactive",
      ]);
    if (r?.isSystem) active.disabled = true;
  }
  function editPermission(p) {
    open(p ? "Edit permission" : "Create permission", () =>
      api("/access/permissions" + (p ? "/" + p.id : ""), {
        method: p ? "PATCH" : "POST",
        body: {
          ...(p ? {} : { code: code.value }),
          name: name.value,
          description: desc.value,
        },
      }),
    );
    const code = field("Code", p?.code || "platform.custom.");
    code.disabled = !!p;
    const name = field("Name", p?.name || ""),
      desc = optional("Description", p?.description);
  }
  function remove(path, label) {
    open(label, () => api(path, { method: "DELETE" }));
    $("accessFields").append(
      el(
        "p",
        "Confirm this action. Assigned or protected items cannot be removed.",
      ),
    );
  }
  async function assign(u) {
    const [roles, current] = await Promise.all([
      api("/access/roles"),
      api("/access/users/" + u.id + "/roles"),
    ]);
    open("Assign roles: " + u.name, () =>
      api("/access/users/" + u.id + "/roles", {
        method: "PUT",
        body: { roleIds: checks.filter((c) => c.checked).map((c) => c.value) },
      }),
    );
    const checks = [];
    for (const r of roles.filter((r) => r.code !== "OWNER" && r.active)) {
      const l = el("label", null, "form-check d-block mb-2"),
        c = el("input", null, "form-check-input");
      c.type = "checkbox";
      c.value = r.id;
      c.checked = current.some((x) => x.roleId === r.id);
      checks.push(c);
      l.append(c, el("span", r.name, "form-check-label"));
      $("accessFields").append(l);
    }
  }
  function table(headers, rows) {
    const t = el("table", null, "table table-hover align-middle"),
      head = el("thead"),
      hr = el("tr");
    for (const h of headers) hr.append(el("th", h));
    head.append(hr);
    t.append(head);
    const body = el("tbody");
    for (const row of rows) {
      const tr = el("tr");
      for (const v of row) {
        const td = el("td");
        if (v instanceof Node) td.append(v);
        else td.textContent = String(v ?? "—");
        tr.append(td);
      }
      body.append(tr);
    }
    if (!rows.length) {
      const tr = el("tr"),
        td = el("td", "No results", "text-center text-secondary");
      td.colSpan = headers.length;
      tr.append(td);
      body.append(tr);
    }
    t.append(body);
    $("accessRows").replaceChildren(t);
  }
  async function load() {
    if (busy) return;
    busy = true;
    try {
      if (section === "users") {
        const d = await api(
          "/access/users?" +
            new URLSearchParams({
              page: String(page),
              search: $("accessSearch").value,
            }),
        );
        total = d.total;
        table(
          ["Name", "Email", "Role", "Status", "Actions"],
          d.items.map((u) => {
            const a = el("div");
            a.append(button("Details", () => details(u)));
            if (u.role !== "OWNER" && has("users.manage"))
              a.append(
                button("Edit", () => edit(u)),
                button("Reset password", () => reset(u)),
                button("Assign roles", () => assign(u)),
              );
            return [u.name, u.email, u.role, u.status, a];
          }),
        );
        $("accessPage").textContent =
          `Page ${page} / ${Math.max(1, Math.ceil(total / 20))} (${total} results)`;
        $("accessPrev").disabled = page <= 1;
        $("accessNext").disabled = page * 20 >= total;
      } else {
        const all = await api("/access/permissions");
        const search = $("accessSearch").value.toLowerCase();
        if (section === "permissions") {
          const rows = all.filter((p) =>
            (p.code + " " + p.name).toLowerCase().includes(search),
          );
          table(
            ["Code", "Name", "Description", "Actions"],
            rows.map((p) => {
              const a = el("div");
              if (has("permissions.manage")) {
                a.append(button("Edit", () => editPermission(p)));
                if (p.code.startsWith("platform.custom."))
                  a.append(
                    button("Delete", () =>
                      remove(
                        "/access/permissions/" + p.id,
                        "Delete permission",
                      ),
                    ),
                  );
              }
              return [p.code, p.name, p.description, a];
            }),
          );
        } else {
          const roles = await api("/access/roles");
          table(
            ["Code", "Name", "Status", "Users", "Permissions", "Actions"],
            roles
              .filter((r) =>
                (r.code + " " + r.name).toLowerCase().includes(search),
              )
              .map((r) => {
                const a = el("div");
                if (r.code !== "OWNER" && has("permissions.manage")) {
                  a.append(
                    button("Edit", () => editRole(r)),
                    button("Manage permissions", () => grants(r, all)),
                  );
                  if (!r.isSystem)
                    a.append(
                      button("Archive", () =>
                        remove("/access/roles/" + r.id, "Archive role"),
                      ),
                    );
                } else a.textContent = "Protected / read only";
                return [
                  r.code,
                  r.name,
                  r.active ? "Active" : "Inactive",
                  r._count.users,
                  r.permissionIds.length,
                  a,
                ];
              }),
          );
        }
      }
    } finally {
      busy = false;
    }
  }
  $("accessSearch").placeholder = "Search " + section;
  $("accessPaging").classList.toggle("d-none", section !== "users");
  $("accessCreate").textContent =
    section === "users"
      ? "Create user"
      : section === "roles"
        ? "Create role"
        : "Create permission";
  $("accessCreate").classList.toggle(
    "d-none",
    !has(section === "users" ? "users.manage" : "permissions.manage"),
  );
  $("accessCreate").onclick = () =>
    section === "users"
      ? edit(null)
      : section === "roles"
        ? editRole(null)
        : editPermission(null);
  $("accessFilter").onsubmit = (e) => {
    e.preventDefault();
    if (!busy) {
      page = 1;
      run(load);
    }
  };
  $("accessPrev").onclick = () => {
    if (!busy && page > 1) {
      page--;
      run(load);
    }
  };
  $("accessNext").onclick = () => {
    if (!busy && page * 20 < total) {
      page++;
      run(load);
    }
  };
  $("accessForm").onsubmit = async (e) => {
    e.preventDefault();
    if (!save || $("accessSave").disabled) return;
    $("accessSave").disabled = true;
    try {
      await save();
      $("accessFields").replaceChildren();
      modal.hide();
      await load();
    } catch (e) {
      $("accessError").textContent = e.message;
      $("accessError").classList.remove("d-none");
    } finally {
      $("accessSave").disabled = false;
    }
  };
  $("accessModal").addEventListener("hidden.bs.modal", () => {
    $("accessFields").replaceChildren();
    save = null;
  });
  await load();
};
