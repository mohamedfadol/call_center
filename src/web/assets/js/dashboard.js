(() => {
  "use strict";

  const API_URL = "/api/dashboard/overview";
  const PRESENCE_URL = "/api/agent-presence/me";
  let presenceSocket = null;
  let heartbeatInterval = null;

  const PAGE_SIZE = 10;
  let dashboardData = null;
  let currentPage = 1;

  const elements = {
    openCount: document.getElementById("openCount"),
    resolvedCount: document.getElementById("resolvedCount"),
    snoozedCount: document.getElementById("snoozedCount"),
    onlineCount: document.getElementById("onlineCount"),
    busyCount: document.getElementById("busyCount"),
    offlineCount: document.getElementById("offlineCount"),
    agentsTableBody: document.getElementById("agentsTableBody"),
    agentsPresenceList: document.getElementById("agentsPresenceList"),
    agentsResultCount: document.getElementById("agentsResultCount"),
    statusFilter: document.getElementById("statusFilter"),
    teamFilter: document.getElementById("teamFilter"),
    previousPage: document.getElementById("previousPage"),
    nextPage: document.getElementById("nextPage"),
    pageInput: document.getElementById("pageInput"),
    totalPagesLabel: document.getElementById("totalPagesLabel"),
    tableResults: document.getElementById("tableResults"),
    refreshDashboard: document.getElementById("refreshDashboard"),
    sidebarUser: document.getElementById("sidebarUser"),
    myAvailability: document.getElementById("myAvailability"),
    myEffectiveStatus: document.getElementById("myEffectiveStatus"),
    myPresenceConnection: document.getElementById("myPresenceConnection"),
  };

  function getToken() {
    return localStorage.getItem("bevatel_token") || "";
  }

  let redirecting = false;

  function redirectToLogin(expectedToken = getToken()) {
    if (redirecting || getToken() !== expectedToken) return;
    redirecting = true;
    if (heartbeatInterval) window.clearInterval(heartbeatInterval);
    heartbeatInterval = null;
    presenceSocket?.disconnect();
    presenceSocket = null;
    for (const key of [
      "bevatel_token",
      "bevatel_email",
      "bevatel_user",
      "bevatel_user_id",
      "user",
      "auth_user",
    ]) {
      localStorage.removeItem(key);
    }
    let host = window;
    try {
      if (window.parent !== window && window.parent.__bevatelPersistentShell)
        host = window.parent;
      if (host.__bvSidebarPermissionStore) {
        Object.assign(host.__bvSidebarPermissionStore, {
          token: null,
          data: null,
          until: 0,
          pending: null,
        });
      }
    } catch (_) {}
    host.location.replace("/login");
  }

  function escapeHtml(value) {
    return String(value ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function initials(name) {
    const words = String(name ?? "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (!words.length) {
      return "U";
    }

    if (words.length === 1) {
      return words[0].substring(0, 2).toUpperCase();
    }
    return (words[0][0] + words[1][0]).toUpperCase();
  }

  function formatNumber(value) {
    return new Intl.NumberFormat("en-US").format(Number(value ?? 0));
  }

  function showToast(message, type = "info") {
    const toast = window.BevatelToast;
    if (toast && typeof toast[type] === "function") {
      toast[type](message);
    } else {
      console.error(`[${type}] ${message}`);
    }
  }

  function getAgentStatus(agent) {
    const raw = String(
      agent.effectiveStatus ??
        agent.presenceStatus ??
        agent.status ??
        "OFFLINE",
    )
      .trim()
      .toUpperCase();
    if (raw === "AVAILABLE" || raw === "ONLINE") return "ONLINE";
    if (raw === "BUSY" || raw === "ON_CALL") return raw;
    if (raw === "AWAY") return "AWAY";
    return "OFFLINE";
  }

  function renderSummary() {
    const conversations = dashboardData?.conversations ?? {};
    const agentStatus = dashboardData?.agentStatus ?? {};
    elements.openCount.textContent = formatNumber(conversations.open);
    elements.resolvedCount.textContent = formatNumber(conversations.resolved);
    elements.snoozedCount.textContent = formatNumber(conversations.snoozed);
    const agents = Array.isArray(dashboardData?.agents)
      ? dashboardData.agents
      : [];
    if (agents.length) {
      elements.onlineCount.textContent = formatNumber(
        agents.filter((a) => getAgentStatus(a) === "ONLINE").length,
      );
      elements.busyCount.textContent = formatNumber(
        agents.filter((a) => ["BUSY", "ON_CALL"].includes(getAgentStatus(a)))
          .length,
      );
      elements.offlineCount.textContent = formatNumber(
        agents.filter((a) => getAgentStatus(a) === "OFFLINE").length,
      );
    } else {
      elements.onlineCount.textContent = formatNumber(agentStatus.online);
      elements.busyCount.textContent = formatNumber(agentStatus.busy);
      elements.offlineCount.textContent = formatNumber(agentStatus.offline);
    }
  }

  function getFilteredAgents() {
    const agents = Array.isArray(dashboardData?.agents)
      ? dashboardData.agents
      : [];
    const statusFilter = elements.statusFilter?.value || "";
    const teamFilter = elements.teamFilter?.value || "";
    return agents.filter((agent) => {
      const matchesStatus =
        !statusFilter || getAgentStatus(agent) === statusFilter;
      const matchesTeam =
        !teamFilter || String(agent.teamId ?? "") === teamFilter;
      return matchesStatus && matchesTeam;
    });
  }

  function renderTeamFilter() {
    const agents = Array.isArray(dashboardData?.agents)
      ? dashboardData.agents
      : [];
    const select = elements.teamFilter;
    if (!select) return;
    const selectedValue = select.value;
    const teams = new Map();
    for (const agent of agents) {
      if (agent.teamId != null) {
        teams.set(
          String(agent.teamId),
          agent.teamName || `Team ${agent.teamId}`,
        );
      }
    }

    select.replaceChildren(new Option("Teams", ""));
    for (const [id, name] of teams) {
      select.add(new Option(name, id));
    }

    if (teams.has(selectedValue)) {
      select.value = selectedValue;
    }
  }

  function renderTable() {
    const agents = Array.isArray(dashboardData?.agents)
      ? dashboardData.agents
      : [];
    const totalPages = Math.max(1, Math.ceil(agents.length / PAGE_SIZE));
    if (currentPage > totalPages) {
      currentPage = totalPages;
    }

    if (currentPage < 1) {
      currentPage = 1;
    }

    const start = (currentPage - 1) * PAGE_SIZE;
    const end = Math.min(start + PAGE_SIZE, agents.length);
    const pageAgents = agents.slice(start, end);
    if (!pageAgents.length) {
      elements.agentsTableBody.innerHTML = `
        <tr>
          <td  colspan="4" class="empty-cell">
            No agents found
          </td>
        </tr>
      `;
    } else {
      elements.agentsTableBody.innerHTML = pageAgents
        .map(
          (agent) => `
              <tr>
                <td>
                  <div class="agent-cell">
                    <div class="agent-avatar">
                      ${escapeHtml(initials(agent.name))}
                    </div>
                    <div class="agent-details">
                      <span class="agent-name">
                        ${escapeHtml(agent.name)}
                      </span>
                      <span class="agent-email">
                        ${escapeHtml(agent.email)}
                      </span>
                    </div>
                  </div>
                </td>
                <td class="numeric-cell">
                  ${formatNumber(agent.open)}
                </td>
                <td class="numeric-cell">
                  ${formatNumber(agent.resolved)}
                </td>
                <td class="numeric-cell">
                  ${formatNumber(agent.snoozed)}
                </td>
              </tr>
            `,
        )
        .join("");
    }
    elements.pageInput.value = String(currentPage);
    elements.pageInput.max = String(totalPages);
    elements.totalPagesLabel.textContent = `- ${totalPages}`;
    elements.previousPage.disabled = currentPage <= 1;
    elements.nextPage.disabled = currentPage >= totalPages;
    elements.tableResults.textContent = `Results: ${agents.length ? start + 1 : 0}-${end} Of ${agents.length}`;
  }

  function renderPresenceList() {
    const agents = getFilteredAgents();
    elements.agentsResultCount.textContent = `Showing ${agents.length} results`;
    if (!agents.length) {
      elements.agentsPresenceList.innerHTML = `
        <div class="empty-cell">
          No agents found
        </div>
      `;
      return;
    }

    elements.agentsPresenceList.innerHTML = agents
      .map((agent) => {
        const status = getAgentStatus(agent);
        const statusLabel = status.charAt(0) + status.slice(1).toLowerCase();
        const since = agent.statusSince
          ? formatStatusSince(agent.statusSince)
          : "";
        return `
              <div class="presence-agent" data-status="${escapeHtml(status)}">
                <div class="agent-avatar">
                  ${escapeHtml(initials(agent.name))}
                </div>
                <div class="presence-agent-main">
                  <span class="presence-agent-name">
                    ${escapeHtml(agent.name)}
                  </span>
                  <span class="presence-agent-email">
                    ${escapeHtml(agent.email)}
                  </span>
                </div>
                <div class="presence-agent-state">
                  <strong>
                    ${escapeHtml(statusLabel)}
                  </strong>
                  ${since ? ` <small> Since ${escapeHtml(since)} </small>` : ""}
                </div>
              </div>
            `;
      })
      .join("");
  }

  function formatStatusSince(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return "";
    }

    const today = new Date();
    const sameDay =
      today.getFullYear() === date.getFullYear() &&
      today.getMonth() === date.getMonth() &&
      today.getDate() === date.getDate();
    if (sameDay) {
      return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      });
    }

    return date.toLocaleDateString();
  }

  function render() {
    renderSummary();
    renderTeamFilter();
    renderTable();
    renderPresenceList();
  }

  async function loadDashboard(silent = false) {
    if (redirecting) return;
    const token = getToken();
    if (!token) {
      redirectToLogin(token);
      return;
    }
    const refreshButton = elements.refreshDashboard;
    try {
      if (refreshButton && !silent) {
        refreshButton.disabled = true;
      }
      let response;
      try {
        response = await fetch(API_URL, {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${token}`,
          },
          cache: "no-store",
        });
      } catch (error) {
        if (!silent) {
          showToast("Unable to connect to server.", "error");
        }

        console.error("Dashboard network error:", error);
        return;
      }
      if (response.status === 401) {
        redirectToLogin(token);
        return;
      }
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.success === false || !result?.data) {
        if (!silent) {
          if (result && typeof window.BevatelToast?.apiError === "function") {
            window.BevatelToast.apiError(result);
          } else {
            showToast(
              result?.message || `Request failed (${response.status})`,
              "error",
            );
          }
        }
        console.error("Dashboard API error:", result);
        return;
      }
      if (getToken() !== token || redirecting) return;
      dashboardData = result.data;
      render();
      if (!silent) {
        showToast("Dashboard updated successfully.", "success");
      }
    } catch (error) {
      console.error("Load dashboard error:", error);
      if (!silent) {
        showToast(error?.message || "Unable to load dashboard.", "error");
      }
    } finally {
      if (refreshButton && !silent) {
        refreshButton.disabled = false;
      }
    }
  }

  async function loadMyPresence() {
    if (redirecting) return;
    const token = getToken();
    if (!token) {
      redirectToLogin(token);
      return;
    }
    try {
      const response = await fetch(PRESENCE_URL, {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
        cache: "no-store",
      });
      if (response.status === 401) {
        redirectToLogin(token);
        return;
      }
      if (getToken() !== token || redirecting) return;
      if (!response.ok)
        throw new Error(`Presence request failed (${response.status})`);
      const result = await response.json();
      const data = result?.data;
      if (!data) throw new Error("Invalid presence response");
      if (elements.myAvailability) {
        elements.myAvailability.value = data.availability || "AVAILABLE";
        elements.myAvailability.dataset.savedValue =
          elements.myAvailability.value;
      }
      if (elements.myEffectiveStatus)
        elements.myEffectiveStatus.textContent =
          data.effectiveStatus || "OFFLINE";
      if (elements.myPresenceConnection)
        elements.myPresenceConnection.textContent = data.connected
          ? "Connected"
          : "Disconnected";
    } catch (error) {
      console.warn("[Dashboard] Presence unavailable:", error);
      if (elements.myPresenceConnection)
        elements.myPresenceConnection.textContent = "Unavailable";
    }
  }

  async function updateMyAvailability(value) {
    const select = elements.myAvailability;
    if (!select) return;
    if (redirecting) return;
    const token = getToken();
    if (!token) {
      redirectToLogin(token);
      return;
    }
    const previous = select.dataset.savedValue || "AVAILABLE";
    select.disabled = true;
    try {
      const response = await fetch(PRESENCE_URL, {
        method: "PATCH",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ availability: value }),
      });
      if (response.status === 401) {
        redirectToLogin(token);
        return;
      }
      if (getToken() !== token || redirecting) return;
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.success === false) {
        throw new Error(
          result?.message || `Request failed (${response.status})`,
        );
      }
      select.dataset.savedValue = value;
      if (elements.myEffectiveStatus)
        elements.myEffectiveStatus.textContent =
          result?.data?.effectiveStatus || value;
      showToast("Availability updated.", "success");
      await loadDashboard(true);
    } catch (error) {
      select.value = previous;
      showToast(error.message || "Unable to update availability.", "error");
    } finally {
      select.disabled = false;
    }
  }

  function initializeEvents() {
    elements.previousPage?.addEventListener("click", () => {
      if (currentPage <= 1) {
        return;
      }
      currentPage--;
      renderTable();
    });

    elements.nextPage?.addEventListener("click", () => {
      const agents = dashboardData?.agents ?? [];
      const totalPages = Math.max(1, Math.ceil(agents.length / PAGE_SIZE));
      if (currentPage >= totalPages) {
        return;
      }
      currentPage++;
      renderTable();
    });

    elements.pageInput?.addEventListener("change", () => {
      const agents = dashboardData?.agents ?? [];
      const totalPages = Math.max(1, Math.ceil(agents.length / PAGE_SIZE));
      const requested = Number(elements.pageInput.value);
      if (!Number.isFinite(requested)) {
        return;
      }
      currentPage = Math.min(totalPages, Math.max(1, Math.floor(requested)));
      renderTable();
    });

    elements.statusFilter?.addEventListener("change", () => {
      renderPresenceList();
    });
    elements.teamFilter?.addEventListener("change", () => {
      renderPresenceList();
    });
    elements.refreshDashboard?.addEventListener("click", () => {
      loadDashboard();
      loadMyPresence();
    });
    elements.myAvailability?.addEventListener("change", (event) => {
      void updateMyAvailability(event.target.value);
    });
  }

  function initializeRealtime() {
    if (typeof window.io !== "function") {
      console.warn("[Dashboard] Socket.IO browser client not loaded");
      return;
    }
    if (redirecting) return;
    const token = getToken();
    if (!token) {
      redirectToLogin(token);
      return;
    }
    try {
      const socket = window.io({ auth: { token } });
      presenceSocket = socket;
      const refreshEvents = [
        "conversation.created",
        "conversation.updated",
        "conversation.assigned",
        "conversation.resolved",
        "message.created",
        "message.updated",
        "message.status.updated",
        "agent.presence",
        "agent.presence.updated",
      ];
      let refreshTimer = null;
      const scheduleRefresh = () => {
        window.clearTimeout(refreshTimer);
        refreshTimer = window.setTimeout(() => void loadDashboard(true), 400);
      };
      for (const eventName of refreshEvents)
        socket.on(eventName, scheduleRefresh);
      socket.on("agent.presence.updated", () => void loadMyPresence());
      socket.on("connect", () => {
        socket.emit("agent.presence.heartbeat");
        if (heartbeatInterval) window.clearInterval(heartbeatInterval);
        heartbeatInterval = window.setInterval(() => {
          if (socket.connected) socket.emit("agent.presence.heartbeat");
        }, 30000);
        void loadMyPresence();
      });
      socket.on("disconnect", () => {
        if (heartbeatInterval) window.clearInterval(heartbeatInterval);
        heartbeatInterval = null;
        if (elements.myPresenceConnection)
          elements.myPresenceConnection.textContent = "Disconnected";
      });
      socket.on("connect_error", (error) =>
        console.warn("Dashboard socket error:", error.message),
      );
      window.addEventListener(
        "pagehide",
        () => {
          if (heartbeatInterval) window.clearInterval(heartbeatInterval);
          heartbeatInterval = null;
          socket.disconnect();
        },
        { once: true },
      );
    } catch (error) {
      console.warn("Unable to initialize dashboard realtime:", error);
    }
  }

  function initializeSidebarUser() {
    if (elements.sidebarUser) {
      elements.sidebarUser.textContent = "U";
    }
  }

  async function initialize() {
    if (!getToken()) {
      redirectToLogin();
      return;
    }
    initializeEvents();
    initializeSidebarUser();
    await loadDashboard(true);
    if (redirecting) return;
    await loadMyPresence();
    if (!redirecting) initializeRealtime();
  }
  initialize();
})();
