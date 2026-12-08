(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const roles = ["SUPER_ADMIN", "ADMIN", "SUPERVISOR", "AGENT"];
  const toast = (type, message) =>
    window.BevatelToast?.[type]?.(message) ??
    console[type === "error" ? "error" : "log"](message);
  const escape = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[char],
    );
  const modal = bootstrap.Modal.getOrCreateInstance($("userModal"));
  const deleteModal = bootstrap.Modal.getOrCreateInstance($("deleteModal"));
  let users = [],
    editingId = null,
    deletingId = null,
    busy = false;
  const selfId = localStorage.getItem("bevatel_user_id");
  const roleText = (role) =>
    ({
      SUPER_ADMIN: "Super Admin",
      ADMIN: "Admin",
      SUPERVISOR: "Supervisor",
      AGENT: "Agent",
    })[role] || role;
  const isActive = (user) => user.status === "ACTIVE";
  const request = async (path, options = {}) => {
    if (typeof window.apiRequest !== "function")
      throw new Error("apiRequest helper is unavailable");
    return window.apiRequest("/api/admin/users" + path, {
      showErrors: false,
      ...options,
    });
  };
  const handleError = (error) =>
    toast("error", error?.message || "Request failed");

  const assignModal = bootstrap.Modal.getOrCreateInstance($("assignModal"));
  let catalog = [],
    rbacAvailable = false,
    target = null;
  const rbac = (path, options = {}) =>
    window.apiRequest("/api/v1/rbac" + path, { showErrors: false, ...options });
  async function loadCatalog() {
    try {
      const result = await rbac("/roles");
      catalog = result.data;
      rbacAvailable = Array.isArray(catalog);
    } catch (error) {
      rbacAvailable = false;
      catalog = [];
      if (error?.status !== 403)
        console.warn("RBAC catalog unavailable", error);
    }
  }
  function selected(id) {
    return [...$(id).querySelectorAll("input:checked")].map((x) => x.value);
  }
  function roleList(id, ids) {
    $(id).innerHTML =
      catalog
        .map(
          (r) =>
            `<label class="d-block mb-2"><input type="checkbox" class="form-check-input me-2" value="${escape(r.id)}" ${ids.includes(r.id) ? "checked" : ""}>${escape(r.name)}</label>`,
        )
        .join("") || "No roles available";
  }
  function filterRoles(id, q) {
    $(id)
      .querySelectorAll("label")
      .forEach((row) => {
        const match = row.textContent
          .toLowerCase()
          .includes(q.toLowerCase().trim());
        row.classList.toggle("d-none", !match);
        row.classList.toggle("d-block", match);
      });
  }
  function preview() {
    const ids = selected("assignList");
    $("assignPreview").textContent =
      [
        ...new Set(
          catalog
            .filter((r) => ids.includes(r.id))
            .flatMap((r) => r.permissions.map((p) => p.permission.key)),
        ),
      ]
        .sort()
        .join(", ") || "None";
  }
  async function openAssign(user) {
    if (busy) return;
    busy = true;
    try {
      await loadCatalog();
      if (!rbacAvailable) throw new Error("RBAC management unavailable");
      const result = await request("");
      const fresh = result.data.find((u) => u.id === user.id);
      if (!fresh) throw new Error("User not found");
      target = fresh;
      $("assignTitle").textContent = "Assign roles: " + fresh.name;
      $("assignSearch").value = "";
      roleList(
        "assignList",
        fresh.roleAssignments.map((a) => a.roleId),
      );
      preview();
      assignModal.show();
    } catch (e) {
      handleError(e);
    } finally {
      busy = false;
    }
  }
  $("assignSearch").oninput = (e) => filterRoles("assignList", e.target.value);
  $("createRoleSearch").oninput = (e) =>
    filterRoles("createRoleList", e.target.value);
  $("assignList").onchange = preview;
  $("assignForm").onsubmit = async (e) => {
    e.preventDefault();
    if (busy || !target) return;
    busy = true;
    $("assignSave").disabled = true;
    try {
      await rbac("/users/" + encodeURIComponent(target.id) + "/roles", {
        method: "PUT",
        body: JSON.stringify({ roleIds: selected("assignList") }),
      });
      assignModal.hide();
      toast("success", "Roles updated");
      await loadUsers();
    } catch (e) {
      handleError(e);
    } finally {
      busy = false;
      $("assignSave").disabled = false;
    }
  };
  function render() {
    const query = $("userSearch").value.trim().toLowerCase();
    const role = $("roleFilter").value;
    const status = $("statusFilter").value;
    const filtered = users.filter(
      (user) =>
        (!query ||
          `${user.name} ${user.email}`.toLowerCase().includes(query)) &&
        (!role || user.role === role) &&
        (!status || user.status === status),
    );
    $("totalUsers").textContent = users.length;
    $("activeUsers").textContent = users.filter(isActive).length;
    $("inactiveUsers").textContent = users.filter(
      (user) => !isActive(user),
    ).length;
    $("usersCount").textContent = `${filtered.length} of ${users.length} users`;
    $("usersRows").innerHTML = filtered.length
      ? filtered
          .map((user) => {
            const initials = (user.name || user.email || "?")
              .split(/\s+/)
              .slice(0, 2)
              .map((s) => s[0])
              .join("")
              .toUpperCase();
            const active = isActive(user),
              self = String(user.id) === String(selfId);
            return `<tr data-id="${escape(user.id)}"><td><div class="d-flex align-items-center gap-3"><div class="user-avatar">
      ${escape(initials)}</div><div><div class="user-name">
      ${escape(user.name || "Unnamed")}
      ${self ? ' <small class="text-secondary">(You)</small>' : ""}
      </div><div class="user-email">
      ${escape(user.email)}
      </div>
      </div>
      </div>
      </td>
      <td>
      <span class="user-role">${escape(roleText(user.role))}</span><div class="small text-secondary">${(user.roleAssignments || []).map((a) => escape(a.role.name)).join(", ") || "No assigned roles"}</div>
      </td>
      <td>
      <span class="user-status ${active ? "active" : "inactive"}">
        ● ${active ? "Active" : user.status === "SUSPENDED" ? "Inactive" : escape(user.status)}
      </span>
      </td>
      <td class="text-secondary small">${user.createdAt ? escape(new Date(user.createdAt).toLocaleDateString()) : "-"}</td>
      <td><div class="actions">
      <button class="btn btn-outline-primary" data-action="edit">Edit</button>
     ${rbacAvailable && active && !self && user.role !== "SUPER_ADMIN" ? '<button class="btn btn-outline-primary" data-action="assign">Assign roles</button>' : ""}
      <button class="btn btn-outline-secondary" data-action="toggle" ${self ? 'disabled title="Cannot deactivate yourself"' : ""}>${active ? "Deactivate" : "Activate"}</button><button class="btn btn-outline-danger" data-action="delete" ${self ? 'disabled title="Cannot delete yourself"' : ""}>Delete</button></div></td></tr>`;
          })
          .join("")
      : '<tr><td colspan="5" class="text-center py-5 text-secondary">No users found</td></tr>';
  }

  async function loadUsers(showSuccess = false) {
    $("reloadUsers").disabled = true;
    try {
      const result = await request("");
      users = Array.isArray(result.data) ? result.data : [];
      render();
      if (showSuccess) {
        toast("success", "Users refreshed successfully");
      }
    } catch (error) {
      handleError(error);

      $("usersRows").innerHTML = `
        <tr>
          <td colspan="5"
              class="text-center py-5 text-danger">
            Unable to load users
          </td>
        </tr>
      `;
    } finally {
      $("reloadUsers").disabled = false;
    }
  }

  function openForm(user = null) {
    $("createRoles").hidden = Boolean(user) || !rbacAvailable;
    $("createRoleSearch").value = "";
    roleList(
      "createRoleList",
      catalog.filter((r) => r.name === "AGENT").map((r) => r.id),
    );
    editingId = user?.id || null;
    $("userModalTitle").textContent = user ? "Edit user" : "Add user";
    $("userName").value = user?.name || "";
    $("userEmail").value = user?.email || "";
    $("userRole").value = user?.role || "AGENT";
    $("userPassword").value = "";
    $("userPassword").required = !user;
    $("passwordGroup").hidden = Boolean(user);
    $("userActive").checked = user ? isActive(user) : true;
    modal.show();
  }
  async function saveUser(event) {
    event.preventDefault();
    if (busy) return;
    const payload = {
      name: $("userName").value.trim(),
      email: $("userEmail").value.trim(),
      role: $("userRole").value,
      status: $("userActive").checked ? "ACTIVE" : "SUSPENDED",
    };
    if (!roles.includes(payload.role)) return toast("error", "Invalid role");
    if (!editingId) payload.password = $("userPassword").value;
    busy = true;
    $("saveUser").disabled = true;
    $("saveUser").textContent = "Saving...";
    try {
      if (!editingId && rbacAvailable && payload.role !== "SUPER_ADMIN") {
        payload.roleIds = selected("createRoleList");
        if (!payload.roleIds.length)
          throw new Error("Select at least one assigned role");
        await rbac("/users", { method: "POST", body: JSON.stringify(payload) });
      } else
        await request(editingId ? `/${encodeURIComponent(editingId)}` : "", {
          method: editingId ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        });
      modal.hide();
      toast(
        "success",
        editingId ? "User updated successfully" : "User created successfully",
      );
      await loadUsers();
    } catch (error) {
      handleError(error);
    } finally {
      busy = false;
      $("saveUser").disabled = false;
      $("saveUser").textContent = "Save user";
    }
  }

  async function toggleUser(user) {
    if (busy) return;
    if (String(user.id) === String(selfId)) {
      return toast("error", "You cannot change your own account status");
    }
    const currentlyActive = isActive(user);
    const nextStatus = currentlyActive ? "SUSPENDED" : "ACTIVE";
    busy = true;
    try {
      await request(`/${encodeURIComponent(user.id)}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      toast(
        "success",
        currentlyActive
          ? "User deactivated successfully"
          : "User activated successfully",
      );
      await loadUsers();
    } catch (error) {
      handleError(error);
    } finally {
      busy = false;
    }
  }

  async function deleteUser() {
    if (!deletingId || busy) return;
    busy = true;
    $("confirmDelete").disabled = true;
    try {
      await request(`/${encodeURIComponent(deletingId)}`, { method: "DELETE" });
      deleteModal.hide();
      toast("success", "User deleted successfully");
      await loadUsers();
    } catch (error) {
      handleError(error);
    } finally {
      busy = false;
      deletingId = null;
      $("confirmDelete").disabled = false;
    }
  }
  $("usersRows").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-action]");
    if (!button || busy) return;
    const user = users.find(
      (item) => String(item.id) === String(button.closest("tr")?.dataset.id),
    );
    if (!user) return;
    if (button.dataset.action === "edit") openForm(user);
    if (button.dataset.action === "assign") void openAssign(user);
    if (button.dataset.action === "toggle") void toggleUser(user);
    if (button.dataset.action === "delete") {
      deletingId = user.id;
      $("deleteDescription").textContent =
        `Delete ${user.name || user.email}? This may affect historical assignments.`;
      deleteModal.show();
    }
  });

  $("newUser").addEventListener("click", () => openForm());

  $("reloadUsers").addEventListener("click", () => {
    loadUsers(true);
  });

  $("userForm").addEventListener("submit", saveUser);
  $("confirmDelete").addEventListener("click", deleteUser);
  ["userSearch", "roleFilter", "statusFilter"].forEach((id) =>
    $(id).addEventListener(id === "userSearch" ? "input" : "change", render),
  );
  void loadCatalog().then(() => loadUsers());
})();
