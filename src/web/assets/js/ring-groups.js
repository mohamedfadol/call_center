(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const API_URL = "/api/pbx/ring-groups";
  let groups = [];
  let editingId = null;
  let saving = false;
  let modalBusy = false;
  let pendingAction = null;

  const modalElement = $("rg-confirm-modal");
  const confirmModal = bootstrap.Modal.getOrCreateInstance(modalElement);
  const confirmButton = $("rg-confirm-action");

  function askConfirmation({
    title,
    description,
    confirmLabel,
    danger = false,
    onConfirm,
  }) {
    if (modalBusy) return;
    pendingAction = onConfirm;
    $("rg-confirm-title-text").textContent = title;
    $("rg-confirm-description").textContent = description;
    $("rg-confirm-icon").className = danger
      ? "bi bi-exclamation-triangle-fill text-danger"
      : "bi bi-check-circle-fill text-success";
    confirmButton.textContent = confirmLabel;
    confirmButton.className = danger ? "btn btn-danger" : "btn btn-success";
    confirmButton.disabled = false;
    confirmModal.show();
  }

  modalElement.addEventListener("hidden.bs.modal", () => {
    if (!modalBusy) pendingAction = null;
  });

  confirmButton.addEventListener("click", async () => {
    if (modalBusy || typeof pendingAction !== "function") return;
    modalBusy = true;
    confirmButton.disabled = true;
    const action = pendingAction;
    pendingAction = null;
    try {
      await action();
      confirmModal.hide();
    } catch (error) {
      pendingAction = action;
      notifyLocalError(error);
      $("rg-confirm-description").textContent = getReadableError(
        error,
        "Action failed. Please retry.",
      );
    } finally {
      modalBusy = false;
      confirmButton.disabled = false;
    }
  });

  async function ringGroupRequest(path = "", options = {}) {
    if (typeof window.apiRequest !== "function") {
      throw new Error("Shared Tiara Group API client is not loaded.");
    }
    return window.apiRequest(API_URL + path, options);
  }

  function notifySuccess(message) {
    if (typeof window.BevatelToast?.success === "function") {
      window.BevatelToast.success(message);
    }
  }

  function getReadableError(
    error,
    fallback = "Unable to complete the operation.",
  ) {
    if (typeof window.BevatelError?.getMessage === "function") {
      return window.BevatelError.getMessage(error, fallback);
    }

    return error?.message || fallback;
  }

  function notifyLocalError(error) {
    if (error?.toastShown) return;
    const message = getReadableError(error);
    if (typeof window.BevatelToast?.error === "function") {
      window.BevatelToast.error(message);
    } else {
      console.error("[Ring Groups]", message, error);
    }
  }

  function parseMembers() {
    const lines = $("rg-members")
      .value.split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!lines.length) throw new Error("Add at least one group member.");
    const members = lines.map((line, index) => {
      const parts = line.split(",").map((s) => s.trim());
      if (parts.length !== 2 || !parts[0] || !/^[0-9]{2,10}$/.test(parts[1])) {
        throw new Error(
          `Invalid member on line ${index + 1}. Use userId,extension.`,
        );
      }
      return { userId: parts[0], extension: parts[1] };
    });
    if (
      new Set(members.map((m) => m.userId)).size !== members.length ||
      new Set(members.map((m) => m.extension)).size !== members.length
    ) {
      throw new Error("Duplicate users or extensions are not allowed.");
    }
    return members;
  }

  function getFormData() {
    const name = $("rg-name").value.trim();
    const extension = $("rg-extension").value.trim();
    const ringTimeout = Number($("rg-timeout").value);
    const members = parseMembers();
    if (name.length < 2)
      throw new Error("Group name must contain at least 2 characters.");
    if (!/^[0-9]{2,10}$/.test(extension))
      throw new Error("Enter a valid numeric group extension.");
    if (!Number.isInteger(ringTimeout) || ringTimeout < 5 || ringTimeout > 120)
      throw new Error("Ring timeout must be between 5 and 120 seconds.");
    if (members.some((m) => m.extension === extension))
      throw new Error("Group extension cannot match a member extension.");
    return {
      name,
      extension,
      ringTimeout,
      enabled: $("rg-enabled").checked,
      members,
    };
  }

  function resetForm() {
    editingId = null;

    $("ring-group-form").reset();
    $("rg-timeout").value = "30";
    $("rg-enabled").checked = true;

    $("form-title").textContent = "Create Ring Group";

    $("rg-submit").innerHTML = '<i class="bi bi-floppy me-1"></i> Save Group';
  }

  function updateStats() {
    $("rg-total").textContent = String(groups.length);
    $("rg-active").textContent = String(groups.filter((g) => g.enabled).length);
    $("rg-members-total").textContent = String(
      groups.reduce((sum, g) => sum + (g.members?.length || 0), 0),
    );
  }
  function cell(row, className = "") {
    const td = document.createElement("td");
    td.className = className;
    row.appendChild(td);
    return td;
  }
  function badge(parent, text, className) {
    const span = document.createElement("span");
    span.className = className;
    span.textContent = String(text);
    parent.appendChild(span);
  }
  function actionButton(parent, label, icon, className, handler) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-sm " + className;
    const i = document.createElement("i");
    i.className = "bi " + icon + " me-1";
    button.append(i, document.createTextNode(label));
    button.addEventListener("click", handler);
    parent.appendChild(button);
  }

  function renderGroups() {
    const tbody = $("rg-list");
    const query = $("rg-search").value.trim().toLowerCase();
    const filtered = groups.filter((group) =>
      [
        group.name,
        group.extension,
        ...(group.members || []).map((m) => m.extension),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query),
    );
    tbody.replaceChildren();
    if (!filtered.length) {
      const td = cell(
        document.createElement("tr"),
        "text-center text-secondary py-5",
      );
      td.colSpan = 6;
      td.textContent = query
        ? "No matching ring groups."
        : "No ring groups created yet.";
      tbody.appendChild(td.parentElement);
      return;
    }
    for (const group of filtered) {
      const row = document.createElement("tr");
      const nameCell = cell(row, "ps-4");
      const strong = document.createElement("strong");
      strong.className = "d-block";
      strong.textContent = group.name;
      const small = document.createElement("small");
      small.className = "text-secondary";
      small.textContent = "Ring All";
      nameCell.append(strong, small);
      badge(cell(row), group.extension, "rg-extension-badge");
      const membersCell = cell(row);
      for (const member of group.members || [])
        badge(membersCell, member.extension, "rg-member-badge");
      badge(
        cell(row),
        group.enabled ? "Enabled" : "Disabled",
        group.enabled ? "badge text-bg-success" : "badge text-bg-secondary",
      );
      badge(
        cell(row),
        group.pbxConfigured ? "Manually Confirmed" : "Pending Setup",
        group.pbxConfigured ? "badge text-bg-success" : "badge text-bg-warning",
      );
      const actions = document.createElement("div");
      actions.className = "rg-row-actions";
      actionButton(actions, "Edit", "bi-pencil", "btn-outline-primary", () =>
        editGroup(group.id),
      );
      if (!group.pbxConfigured)
        actionButton(
          actions,
          "Confirm",
          "bi-check-circle",
          "btn-outline-success",
          () => confirmPbx(group.id),
        );
      actionButton(actions, "Delete", "bi-trash", "btn-outline-danger", () =>
        deleteGroup(group.id),
      );
      cell(row, "pe-4").appendChild(actions);
      tbody.appendChild(row);
    }
  }

  async function loadGroups() {
    const response = await ringGroupRequest();
    groups = Array.isArray(response.data) ? response.data : [];
    updateStats();
    renderGroups();
  }

  function editGroup(id) {
    const group = groups.find((item) => item.id === id);
    if (!group) return;

    editingId = id;

    $("form-title").textContent = "Edit Ring Group";
    $("rg-name").value = group.name;
    $("rg-extension").value = group.extension;
    $("rg-timeout").value = group.ringTimeout;
    $("rg-enabled").checked = Boolean(group.enabled);

    $("rg-members").value = (group.members || [])
      .map((member) => `${member.userId},${member.extension}`)
      .join("\n");

    $("rg-submit").innerHTML = '<i class="bi bi-floppy me-1"></i> Update Group';

    $("rg-form-section").scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  function confirmPbx(id) {
    const group = groups.find((item) => item.id === id);
    if (!group) return;
    askConfirmation({
      title: "Confirm PBX Configuration",
      description: `Have you verified Ring Group “${group.name}” (${group.extension}) and all its members in Grandstream UCM6301?`,
      confirmLabel: "Confirm PBX",
      onConfirm: async () => {
        await ringGroupRequest(
          "/" + encodeURIComponent(id) + "/pbx-confirmed",
          { method: "PATCH" },
        );
        await loadGroups();
        notifySuccess("Grandstream configuration manually confirmed.");
      },
    });
  }

  function deleteGroup(id) {
    const group = groups.find((item) => item.id === id);
    if (!group) return;
    askConfirmation({
      title: "Delete Ring Group",
      description: `Delete “${group.name}” (${group.extension}) from Bevatel? You must also remove it from Grandstream separately.`,
      confirmLabel: "Delete Group",
      danger: true,
      onConfirm: async () => {
        await ringGroupRequest("/" + encodeURIComponent(id), {
          method: "DELETE",
        });
        resetForm();
        await loadGroups();
        notifySuccess("Ring Group deleted from Bevatel.");
      },
    });
  }

  async function saveGroup(event) {
    event.preventDefault();
    if (saving) return;
    const submitButton = $("rg-submit");
    const wasEditing = Boolean(editingId);
    try {
      const data = getFormData();
      saving = true;
      submitButton.disabled = true;
      const path = wasEditing ? "/" + encodeURIComponent(editingId) : "";
      await ringGroupRequest(path, {
        method: wasEditing ? "PUT" : "POST",
        body: JSON.stringify(data),
      });
      resetForm();
      notifySuccess(
        wasEditing
          ? "Ring Group updated successfully."
          : "Ring Group created successfully. Configure it in Grandstream.",
      );
      try {
        await loadGroups();
      } catch (refreshError) {
        console.error("[Ring Groups] Refresh failed:", refreshError);
        window.BevatelToast?.warning?.(
          "Group saved, but the list could not be refreshed. Click Refresh.",
        );
      }
    } catch (error) {
      notifyLocalError(error);
    } finally {
      saving = false;
      submitButton.disabled = false;
    }
  }

  $("ring-group-form").addEventListener("submit", saveGroup);
  $("rg-cancel").addEventListener("click", resetForm);
  $("rg-search").addEventListener("input", renderGroups);
  $("rg-refresh").addEventListener("click", () =>
    loadGroups().catch(notifyLocalError),
  );
  loadGroups().catch((error) => {
    notifyLocalError(error);
    console.error("[Ring Groups]", error);
  });
})();
