(() => {
  "use strict";
  const API = "/api";
  const $ = (id) => document.getElementById(id);
  const escape = (value) =>
    String(value ?? "").replace(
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
  let teams = [],
    selectedId = null,
    editingId = null,
    members = [],
    availableAgents = [];
  let detailVersion = 0,
    busy = false,
    pendingAction = null;
  const teamModal = bootstrap.Modal.getOrCreateInstance($("teamDialog"));
  const agentModal = bootstrap.Modal.getOrCreateInstance($("agentDialog"));
  const confirmModal = bootstrap.Modal.getOrCreateInstance($("confirmDialog"));

  async function api(path, options = {}) {
    if (typeof window.apiRequest !== "function") {
      throw new Error("Tiara Group API service is not loaded.");
    }

    const response = await window.apiRequest(`/api${path}`, {
      auth: true,
      showErrors: true,
      redirectOnUnauthorized: false,
      ...options,
    });

    if (response?.success === false) {
      const error = new Error(response.message || "Request failed.");

      error.toastShown = true;
      throw error;
    }

    return response?.data ?? response;
  }

  function errorMessage(error) {
    return error instanceof Error
      ? error.message
      : String(error || "Something went wrong.");
  }
  function handleError(error) {
    console.error("[Tiara Group Teams]", error);
    if (error?.toastShown) return;
    const message =
      error?.message ||
      (typeof error === "string" ? error : "Something went wrong.");
    if (typeof window.BevatelToast?.error === "function") {
      window.BevatelToast.error(message);
    } else {
      showNotice(message, "error");
    }
  }

  function success(message) {
    if (typeof window.BevatelToast?.success === "function") {
      window.BevatelToast.success(message);
    } else {
      showNotice(message, "success");
    }
  }

  function showNotice(message, kind) {
    $("notice").innerHTML =
      `<div class="notice-banner ${kind}" role="alert">${escape(message)}</div>`;
  }

  function items(value, keys = []) {
    if (Array.isArray(value)) return value;
    for (const key of keys) if (Array.isArray(value?.[key])) return value[key];
    return [];
  }

  function initials(name) {
    return String(name || "?")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((x) => x[0] || "")
      .join("")
      .toUpperCase();
  }

  function statusBadge(active) {
    return `<span class="status-pill ${active ? "active" : ""}"><i class="bi bi-circle-fill"></i>${active ? "Active" : "Inactive"}</span>`;
  }

  function setBusy(button, state, label) {
    if (!button) return;
    if (state) {
      button.dataset.originalHtml = button.innerHTML;
      button.disabled = true;
      button.innerHTML = `<span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>${escape(label)}`;
    } else {
      button.innerHTML = button.dataset.originalHtml || button.innerHTML;
      button.disabled = false;
    }
  }

  async function load() {
    const list = $("teamsList");
    list.innerHTML = `
      <div class="loading-state">
        <span class="spinner-border spinner-border-sm me-2"></span>
        Loading teams...
      </div>
    `;

    try {
      const result = await api("/teams");
      teams = items(result, ["teams", "items"]);
      if (
        selectedId &&
        !teams.some((team) => String(team.id) === String(selectedId))
      ) {
        selectedId = null;
      }

      $("totalTeams").textContent = teams.length;
      $("activeTeams").textContent = teams.filter(
        (team) => team.isActive,
      ).length;
      $("inactiveTeams").textContent = teams.filter(
        (team) => !team.isActive,
      ).length;
      $("teamsCount").textContent = teams.length;
      renderList();
      await renderDetail();
    } catch (error) {
      console.error("[Tiara Group Teams] Failed to load teams:", error);
      teams = [];
      $("totalTeams").textContent = "—";
      $("activeTeams").textContent = "—";
      $("inactiveTeams").textContent = "—";
      $("teamsCount").textContent = "—";

      list.innerHTML = `
        <div class="empty-state compact">
          <div class="empty-icon text-danger">
            <i class="bi bi-database-exclamation"></i>
          </div>
          <h3>Unable to load teams</h3>
          <p>The server could not retrieve your support teams. Please try again. </p>
          <button type="button" class="btn btn-outline-primary mt-2" id="retryLoadTeams"><i class="bi bi-arrow-clockwise me-2"></i> Try again</button>
        </div>
      `;

      $("retryLoadTeams")?.addEventListener("click", () => {
        void load();
      });

      handleError(error);
    }
  }

  function renderList() {
    const query = $("teamSearch").value.trim().toLowerCase();
    const filtered = teams.filter((t) =>
      `${t.name || ""} ${t.description || ""}`.toLowerCase().includes(query),
    );
    $("teamsList").innerHTML = filtered.length
      ? filtered
          .map(
            (t) => `
      <button type="button" class="team-row ${t.id === selectedId ? "selected" : ""}" data-team="${escape(t.id)}" aria-pressed="${t.id === selectedId}">
        <span class="team-avatar">${escape(initials(t.name))}</span>
        <span class="team-row-main"><strong>${escape(t.name)}</strong><small>${escape(t.description || "Support team")}</small></span>
        ${statusBadge(t.isActive)}
      </button>`,
          )
          .join("")
      : `<div class="empty-state compact"><div class="empty-icon"><i class="bi bi-search"></i></div><h3>${query ? "No matching teams" : "No teams yet"}</h3><p>${query ? "Try a different search." : "Create your first support team."}</p></div>`;
  }
  function memberUser(m) {
    return m.user || m.agent || m;
  }
  function memberId(m) {
    return m.userId || m.user?.id || m.agent?.id || m.id;
  }
  async function renderDetail() {
    const version = ++detailVersion;
    const team = teams.find((t) => t.id === selectedId);
    if (!team) {
      $("teamHeading").textContent = "Select a team";
      $("teamStatus").innerHTML = "";
      $("teamDetail").innerHTML =
        '<div class="empty-state"><div class="empty-icon"><i class="bi bi-person-workspace"></i></div><h3>Select a team</h3><p>Choose a team on the left to view its members and settings.</p></div>';
      return;
    }
    $("teamHeading").textContent = team.name;
    $("teamStatus").innerHTML = statusBadge(team.isActive);
    $("teamDetail").innerHTML = `
      <p class="team-description">${escape(team.description || "No description provided for this team.")}</p>
      <div class="detail-actions">
        <button type="button" class="btn btn-outline-secondary" id="editTeam"><i class="bi bi-pencil-square me-2"></i>Edit team</button>
        <button type="button" class="btn btn-outline-secondary" id="toggleTeam"><i class="bi bi-${team.isActive ? "pause-circle" : "play-circle"} me-2"></i>${team.isActive ? "Deactivate" : "Activate"} team</button>
      </div>
      <div class="section-heading"><h3><i class="bi bi-people me-2 text-secondary"></i>Team agents <span id="memberCount" class="count-pill ms-1">...</span></h3><button type="button" class="btn btn-primary btn-sm" id="openAgentDialog"><i class="bi bi-person-plus me-2"></i>Add agent</button></div>
      <div id="memberList" class="agent-list"><div class="loading-state"><span class="spinner-border spinner-border-sm me-2"></span>Loading agents...</div></div>`;
    $("editTeam").onclick = () => openDialog(team);
    $("toggleTeam").onclick = () =>
      confirmAction(
        team.isActive ? "Deactivate team" : "Activate team",
        `Are you sure you want to ${team.isActive ? "deactivate" : "activate"} ${team.name}?`,
        async () => {
          await api(`/teams/${encodeURIComponent(team.id)}`, {
            method: "PATCH",
            body: JSON.stringify({ isActive: !team.isActive }),
          });
          await load();
          success("Team status updated.");
        },
        team.isActive ? "Deactivate" : "Activate",
      );
    $("openAgentDialog").onclick = () => openAgentDialog(team);
    try {
      const result = await api(`/teams/${encodeURIComponent(team.id)}/agents`);
      if (version !== detailVersion) return;
      members = items(result, ["agents", "members", "items"]);
      $("memberCount").textContent = members.length;
      $("memberList").innerHTML = members.length
        ? members
            .map((m) => {
              const u = memberUser(m),
                id = memberId(m),
                name = u.name || u.email || id;
              return `<div class="member"><span class="agent-avatar">${escape(initials(name))}</span><span class="member-info"><strong>${escape(name)}</strong><small>${escape(u.email || "")}</small></span><button type="button" class="btn btn-outline-danger btn-sm" data-remove="${escape(id)}"><i class="bi bi-person-dash me-1"></i>Remove</button></div>`;
            })
            .join("")
        : '<div class="empty-state compact"><div class="empty-icon"><i class="bi bi-person-plus"></i></div><h3>No agents assigned</h3><p>Use Add agent to build this team.</p></div>';
      $("memberList")
        .querySelectorAll("[data-remove]")
        .forEach(
          (button) =>
            (button.onclick = () => {
              const userId = button.dataset.remove;
              confirmAction(
                "Remove agent",
                "Remove this agent from the team? The user account will not be deleted.",
                async () => {
                  await api(
                    `/teams/${encodeURIComponent(team.id)}/members/${encodeURIComponent(userId)}`,
                    { method: "DELETE" },
                  );
                  await load();
                  success("Agent removed from team.");
                },
                "Remove agent",
              );
            }),
        );
    } catch (error) {
      if (version !== detailVersion) return;
      $("memberCount").textContent = "—";
      $("memberList").innerHTML =
        '<div class="loading-state">Unable to load team agents.</div>';
      handleError(error);
    }
  }
  function openDialog(team = null) {
    editingId = team?.id || null;
    $("dialogHeading").textContent = team ? "Edit team" : "Create new team";
    $("teamName").value = team?.name || "";
    $("teamDescription").value = team?.description || "";
    teamModal.show();
  }

  async function openAgentDialog(team) {
    const select = $("agentSelect");
    $("agentDialogHeading").textContent = `Add agent to ${team.name}`;
    select.replaceChildren(new Option("Loading available agents...", ""));
    select.disabled = true;
    $("addAgent").disabled = true;
    $("agentHelp").textContent = "";

    selectedId = team.id;
    agentModal.show();
    try {
      const [membersResponse, usersResponse] = await Promise.all([
        api(`/teams/${encodeURIComponent(team.id)}/agents`),
        api("/admin/users?role=AGENT"),
      ]);

      // console.log('[Team Agents] Members API:', membersResponse);
      // console.log('[Team Agents] Users API:', usersResponse);
      if (String(selectedId) !== String(team.id)) {
        return;
      }

      const normalizeArray = (response, keys = []) => {
        if (Array.isArray(response)) {
          return response;
        }

        for (const key of keys) {
          if (Array.isArray(response?.[key])) {
            return response[key];
          }
        }

        if (Array.isArray(response?.data)) {
          return response.data;
        }

        return [];
      };

      const currentMembers = normalizeArray(membersResponse, [
        "agents",
        "members",
        "items",
      ]);
      const allAgents = normalizeArray(usersResponse, [
        "users",
        "agents",
        "items",
      ]);
      // console.log('[Team Agents] Parsed members:', currentMembers);
      // console.log('[Team Agents] Parsed agents:', allAgents);

      const assigned = new Set(
        currentMembers
          .map((member) => {
            return (
              member.userId ?? member.user?.id ?? member.agent?.id ?? member.id
            );
          })
          .filter(Boolean)
          .map(String),
      );

      availableAgents = allAgents.filter((user) => {
        if (!user?.id) return false;
        return !assigned.has(String(user.id));
      });

      // console.log('[Team Agents] Assigned IDs:', [...assigned]);
      // console.log('[Team Agents] Available agents:', availableAgents)
      // select.replaceChildren(new Option('Choose an agent...', ''));
      availableAgents.forEach((user) => {
        const label = user.email
          ? `${user.name || user.id} (${user.email})`
          : user.name || user.id;
        select.add(new Option(label, String(user.id)));
      });

      select.disabled = availableAgents.length === 0;
      $("agentHelp").textContent = availableAgents.length
        ? `${availableAgents.length} available agent(s)`
        : "No available agents. All agents may already belong to this team.";

      if (!availableAgents.length) {
        select.replaceChildren(new Option("No available agents", ""));
      }
    } catch (error) {
      console.error("[Team Agents] Loading failed:", error);
      select.replaceChildren(new Option("Unable to load agents", ""));
      select.disabled = true;
      $("agentHelp").textContent =
        "Unable to load available agents. Please try again.";
      handleError(error);
    }
  }

  function confirmAction(title, message, action, actionLabel = "Confirm") {
    pendingAction = action;
    $("confirmHeading").textContent = title;
    $("confirmMessage").textContent = message;
    $("confirmAction").textContent = actionLabel;
    $("confirmAction").className =
      `btn ${/activate/i.test(actionLabel) && !/deactivate/i.test(actionLabel) ? "btn-primary" : "btn-danger"}`;
    confirmModal.show();
  }

  $("confirmAction").onclick = async () => {
    if (!pendingAction || busy) return;
    busy = true;
    const button = $("confirmAction");
    setBusy(button, true, "Working...");
    try {
      await pendingAction();
      pendingAction = null;
      confirmModal.hide();
    } catch (error) {
      handleError(error);
    } finally {
      busy = false;
      setBusy(button, false);
    }
  };

  $("confirmDialog").addEventListener("hidden.bs.modal", () => {
    pendingAction = null;
  });

  $("teamForm").onsubmit = async (event) => {
    event.preventDefault();
    const name = $("teamName").value.trim();
    if (name.length < 2) {
      $("teamName").focus();
      return;
    }
    const button = $("saveTeamBtn");
    setBusy(button, true, "Saving...");
    try {
      await api(
        editingId ? `/teams/${encodeURIComponent(editingId)}` : "/teams",
        {
          method: editingId ? "PATCH" : "POST",
          body: JSON.stringify({
            name,
            description: $("teamDescription").value.trim(),
          }),
        },
      );

      teamModal.hide();
      await load();

      success(editingId ? "Team updated." : "Team created.");
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(button, false);
    }
  };

  $("agentForm").onsubmit = async (event) => {
    event.preventDefault();
    const userId = $("agentSelect").value;
    const teamId = selectedId;
    if (!userId || !teamId) {
      handleError("Please select an agent.");
      return;
    }
    const button = $("addAgent");
    setBusy(button, true, "Adding...");
    try {
      await api(`/teams/${encodeURIComponent(teamId)}/members`, {
        method: "POST",
        body: JSON.stringify({ userId }),
      });
      agentModal.hide();
      await load();
      success("Agent added to team.");
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(button, false);
      button.disabled = !$("agentSelect").value;
    }
  };
  $("agentSelect").onchange = () => {
    $("addAgent").disabled = !$("agentSelect").value;
  };
  $("newTeam").onclick = () => openDialog();
  $("teamSearch").oninput = renderList;
  $("teamsList").onclick = (event) => {
    const button = event.target.closest("[data-team]");
    if (!button) return;
    selectedId = button.dataset.team;
    renderList();
    renderDetail();
  };
  load();
})();
