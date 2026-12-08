(() => {
  "use strict";
  const $ = (id) => document.getElementById(id),
    esc = (v) =>
      String(v ?? "").replace(
        /[&<>"']/g,
        (c) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[c],
      );
  const mode = location.pathname.split("/").filter(Boolean).pop(),
    usersMode = mode === "user-role-assignments",
    permissionsMode = mode === "permissions";
  const modal = bootstrap.Modal.getOrCreateInstance($("editor"));
  let roles = [],
    permissions = [],
    users = [],
    page = 1,
    total = 0,
    editing = null,
    busy = false,
    timer,
    seq = 0;
  const api = async (path, method = "GET", body) =>
    (
      await window.apiRequest("/api/v1/rbac" + path, {
        method,
        showErrors: false,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    ).data;
  const fail = (e) => {
    $("error").hidden = false;
    $("error").textContent = e.message || "Request failed";
    window.BevatelToast?.error?.($("error").textContent);
  };
  const platform = new Set([
    "organizations.manage",
    "subscriptions.manage",
    "pbx.routing.manage",
    "pbx.routing.apply",
  ]);
  const reserved = new Set([
    "ADMIN",
    "MANAGER",
    "SUPERVISOR",
    "AGENT",
    "SALES",
    "REPORT_VIEWER",
  ]);
  const keys = (r) => r.permissions.map((p) => p.permission.key);
  function render() {
    const q = $("search").value.trim().toLowerCase();
    let items = usersMode
      ? users
      : permissionsMode
        ? permissions.filter((p) =>
            `${p.key} ${p.description}`.toLowerCase().includes(q),
          )
        : roles.filter((r) =>
            `${r.name} ${r.description}`.toLowerCase().includes(q),
          );
    const n = usersMode ? total : items.length;
    if (!usersMode) items = items.slice((page - 1) * 20, page * 20);
    $("columns").innerHTML =
      "<tr>" +
      (usersMode
        ? ["User", "Legacy role", "Assigned roles", "Actions"]
        : permissionsMode
          ? ["Permission", "Description", "Scope"]
          : ["Role", "Description", "Permissions", "Users", "Actions"]
      )
        .map((x) => `<th>${x}</th>`)
        .join("") +
      "</tr>";
    $("rows").innerHTML =
      items
        .map((r) =>
          usersMode
            ? `<tr><td><div class="user-name">${esc(r.name)}</div><div class="user-email">${esc(r.email)}</div></td><td>${esc(r.role)}</td><td>${r.roleAssignments.map((a) => esc(roles.find((x) => x.id === a.roleId)?.name || "Unknown")).join(", ") || "None"}</td><td><button class="btn btn-outline-primary btn-sm" data-user="${esc(r.id)}" ${r.role === "SUPER_ADMIN" || r.status !== "ACTIVE" ? "disabled" : ""}>Manage roles</button></td></tr>`
            : permissionsMode
              ? `<tr><td>${esc(r.key)}</td><td>${esc(r.description)}</td><td>${platform.has(r.key) ? "Platform" : "Tenant"}</td></tr>`
              : `<tr><td><span class="user-role">${esc(r.name)}</span></td><td>${esc(r.description)}</td><td>${r.permissions.length}</td><td>${r._count.assignments}</td><td><div class="actions"><button class="btn btn-outline-primary btn-sm" data-edit="${esc(r.id)}" ${r.name === "ADMIN" ? "disabled" : ""}>Edit</button><button class="btn btn-outline-secondary btn-sm" data-copy="${esc(r.id)}">Duplicate</button><button class="btn btn-outline-danger btn-sm" data-delete="${esc(r.id)}" ${reserved.has(r.name) || r._count.assignments ? "disabled" : ""}>Delete</button></div></td></tr>`,
        )
        .join("") ||
      '<tr><td colspan="5" class="text-center py-5 text-secondary">No results</td></tr>';
    $("count").textContent = `Page ${page} · ${n} records`;
    $("prev").disabled = page === 1;
    $("next").disabled = page * 20 >= n;
  }
  async function load() {
    const current = ++seq;
    $("error").hidden = true;
    try {
      const [r, p] = await Promise.all([api("/roles"), api("/permissions")]);
      if (current !== seq) return;
      roles = r;
      permissions = p;
      if (usersMode) {
        const u = await api(
          "/users?page=" +
            page +
            "&search=" +
            encodeURIComponent($("search").value),
        );
        if (current !== seq) return;
        users = u.items;
        total = u.total;
      }
      $("roleCount").textContent = roles.length;
      $("permissionCount").textContent = permissions.length;
      $("assignmentCount").textContent = roles.reduce(
        (n, r) => n + r._count.assignments,
        0,
      );
      $("addRole").hidden = usersMode || permissionsMode;
      render();
    } catch (e) {
      if (current === seq) fail(e);
    }
  }
  function roleEditor(r, copy = false) {
    editing = { type: "role", id: copy ? null : r?.id };
    $("editTitle").textContent = editing.id ? "Edit role" : "Add role";
    const selected = new Set(r ? keys(r) : []);
    const groups = {};
    permissions
      .filter((p) => !platform.has(p.key))
      .forEach((p) => (groups[p.key.split(".")[0]] ??= []).push(p));
    $("editBody").innerHTML =
      `<label class="form-label">Role name</label><input id="roleName" class="form-control mb-3" required maxlength="100" pattern="[A-Z][A-Z0-9_]*" value="${esc(copy ? "" : r?.name)}"><label class="form-label">Description</label><input id="description" class="form-control mb-3" maxlength="255" value="${esc(r?.description)}"><input id="permissionSearch" class="form-control mb-3" placeholder="Search permissions">` +
      Object.entries(groups)
        .map(
          ([g, ps]) =>
            `<section class="border rounded-3 p-3 mb-2" data-permission-group><label class="fw-bold"><input type="checkbox" class="form-check-input me-2" data-group> ${esc(g)}</label>${ps.map((p) => `<label class="d-block small mt-2" data-permission><input class="form-check-input me-2" type="checkbox" name="permission" value="${esc(p.key)}" ${selected.has(p.key) ? "checked" : ""}>${esc(p.key)} · ${esc(p.description)}</label>`).join("")}</section>`,
        )
        .join("");
    $("editBody").insertAdjacentHTML(
      "beforeend",
      '<p id="permissionEmpty" class="text-secondary text-center py-3" hidden>No matching permissions.</p>',
    );
    $("permissionSearch").oninput = (e) => {
      const query = e.target.value.trim().toLowerCase();
      let count = 0;
      $("editBody")
        .querySelectorAll("[data-permission-group]")
        .forEach((group) => {
          const groupName = group
            .querySelector("[data-group]")
            .parentElement.textContent.toLowerCase();
          let visible = 0;
          group.querySelectorAll("[data-permission]").forEach((row) => {
            const match =
              groupName.includes(query) ||
              row.textContent.toLowerCase().includes(query);
            row.classList.toggle("d-none", !match);
            row.classList.toggle("d-block", match);
            if (match) visible++;
          });
          group.classList.toggle("d-none", visible === 0);
          count += visible;
        });
      $("permissionEmpty").hidden = count !== 0;
      syncGroups();
    };
    syncGroups();
    modal.show();
  }
  function userEditor(u) {
    editing = { type: "user", id: u.id };
    $("editTitle").textContent = "Manage roles: " + u.name;
    const selected = new Set(u.roleAssignments.map((a) => a.roleId));
    $("editBody").innerHTML =
      roles
        .map(
          (r) =>
            `<label class="d-block mb-2"><input class="form-check-input me-2" type="checkbox" name="role" value="${esc(r.id)}" ${selected.has(r.id) ? "checked" : ""}>${esc(r.name)}</label>`,
        )
        .join("") +
      '<hr><h6>Effective permissions (preview)</h6><div id="effective" class="small text-secondary"></div>';
    preview();
    modal.show();
  }
  function preview() {
    if (!$("effective")) return;
    const ids = [...document.querySelectorAll("[name=role]:checked")].map(
      (x) => x.value,
    );
    $("effective").textContent =
      [
        ...new Set(
          roles
            .filter((r) => ids.includes(r.id))
            .flatMap(keys)
            .filter((k) => !platform.has(k)),
        ),
      ]
        .sort()
        .join(", ") || "None";
  }
  function syncGroups() {
    $("editBody")
      .querySelectorAll("[data-permission-group]")
      .forEach((group) => {
        const master = group.querySelector("[data-group]");
        const boxes = [
          ...group.querySelectorAll(
            "[data-permission]:not(.d-none) [name=permission]",
          ),
        ];
        const checked = boxes.filter((x) => x.checked).length;
        master.checked = boxes.length > 0 && checked === boxes.length;
        master.indeterminate = checked > 0 && checked < boxes.length;
      });
  }
  $("editBody").addEventListener("change", (e) => {
    if (e.target.matches("[data-group]"))
      e.target
        .closest("section")
        .querySelectorAll("[data-permission]:not(.d-none) [name=permission]")
        .forEach((x) => (x.checked = e.target.checked));
    syncGroups();
    preview();
  });
  $("editForm").onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    $("save").disabled = true;
    try {
      if (editing.type === "role") {
        await api(
          "/roles" + (editing.id ? "/" + editing.id : ""),
          editing.id ? "PATCH" : "POST",
          {
            name: $("roleName").value,
            description: $("description").value,
            permissions: [
              ...document.querySelectorAll("[name=permission]:checked"),
            ].map((x) => x.value),
          },
        );
      } else
        await api("/users/" + editing.id + "/roles", "PUT", {
          roleIds: [...document.querySelectorAll("[name=role]:checked")].map(
            (x) => x.value,
          ),
        });
      modal.hide();
      window.BevatelToast?.success?.("Saved");
      await load();
    } catch (e) {
      fail(e);
      alert(e.message);
    } finally {
      busy = false;
      $("save").disabled = false;
    }
  };
  $("rows").onclick = async (e) => {
    const b = e.target.closest("button");
    if (!b || busy) return;
    const d = b.dataset;
    if (d.edit || d.copy)
      roleEditor(
        roles.find((r) => r.id === (d.edit || d.copy)),
        !!d.copy,
      );
    if (d.user) userEditor(users.find((u) => u.id === d.user));
    if (d.delete && confirm("Delete this role?")) {
      busy = true;
      try {
        await api("/roles/" + d.delete, "DELETE");
        await load();
      } catch (e) {
        fail(e);
      } finally {
        busy = false;
      }
    }
  };
  $("addRole").onclick = () => roleEditor();
  $("reload").onclick = load;
  $("search").oninput = () => {
    page = 1;
    clearTimeout(timer);
    timer = setTimeout(() => (usersMode ? load() : render()), 300);
  };
  $("prev").onclick = () => {
    page--;
    usersMode ? load() : render();
  };
  $("next").onclick = () => {
    page++;
    usersMode ? load() : render();
  };
  load();
})();
