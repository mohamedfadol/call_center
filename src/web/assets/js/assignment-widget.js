(() => {
  "use strict";

  const API = "/api";
  const token = () => localStorage.getItem("bevatel_token") || "";

  let currentId = null;
  let loading = false;

  const button = document.getElementById("assign-button");
  if (!button) return;

  if (!window.bootstrap?.Modal) {
    console.error("Bootstrap 5 Modal is not loaded.");
    return;
  }

  const modalContainer = document.createElement("div");
  modalContainer.innerHTML = `
    <div class="modal fade" id="assignmentModal"
         tabindex="-1" aria-labelledby="assignmentModalLabel"
         aria-hidden="true">

      <div class="modal-dialog modal-dialog-centered">
        <div class="modal-content border-0 rounded-4 shadow-lg">

          <div class="modal-header border-0 pb-0 px-4 pt-4">
            <div>
              <h5 class="modal-title fw-bold"
                  id="assignmentModalLabel">
                Assign conversation
              </h5>
              <p class="text-muted small mb-0 mt-1">
                Route this conversation to a team or agent.
              </p>
            </div>

            <button type="button" class="btn-close"
                    data-bs-dismiss="modal"
                    aria-label="Close"></button>
          </div>

          <div class="modal-body px-4 py-4">

            <div id="assignError"
                 class="alert alert-danger d-none"
                 role="alert"></div>

            <div class="mb-3">
              <label for="assignTeam"
                     class="form-label fw-semibold">
                Support team
              </label>

              <select id="assignTeam"
                      class="form-select rounded-3">
                <option value="">Unassigned</option>
              </select>

              <div class="form-text">
                Select the team responsible for this conversation.
              </div>
            </div>

            <div class="mb-2">
              <label for="assignAgent"
                     class="form-label fw-semibold">
                Assign to agent
              </label>

              <select id="assignAgent"
                      class="form-select rounded-3">
                <option value="">Team queue (no agent)</option>
              </select>

              <div class="form-text">
                Leave unselected to keep the conversation
                in the team's queue.
              </div>
            </div>

          </div>

          <div class="modal-footer border-0 px-4 pb-4 pt-0">
            <button type="button"
                    class="btn btn-light rounded-3 px-4"
                    data-bs-dismiss="modal">
              Cancel
            </button>

            <button type="button"
                    id="assignSave"
                    class="btn btn-primary rounded-3 px-4">
              <span id="assignSaveSpinner"
                    class="spinner-border spinner-border-sm
                           me-2 d-none"
                    aria-hidden="true"></span>
              <span id="assignSaveText">Save assignment</span>
            </button>
          </div>

        </div>
      </div>
    </div>

    <div class="modal fade" id="assignmentWarningModal"
         tabindex="-1" aria-labelledby="assignmentWarningLabel"
         aria-hidden="true">

      <div class="modal-dialog modal-dialog-centered modal-sm">
        <div class="modal-content border-0 rounded-4 shadow-lg">

          <div class="modal-body text-center p-4">
            <div class="fs-1 mb-2">⚠️</div>

            <h5 class="fw-bold" id="assignmentWarningLabel">
              No conversation selected
            </h5>

            <p class="text-muted mb-4">
              Select a conversation before assigning
              it to a team or agent.
            </p>

            <button type="button"
                    class="btn btn-primary w-100 rounded-3"
                    data-bs-dismiss="modal">
              Got it
            </button>
          </div>

        </div>
      </div>
    </div>
  `;

  document.body.append(...modalContainer.children);
  const $ = (id) => document.getElementById(id);
  const assignmentModal = new bootstrap.Modal($("assignmentModal"));
  const warningModal = new bootstrap.Modal($("assignmentWarningModal"));
  async function api(path, options = {}) {
    const response = await fetch(API + path, {
      ...options,
      headers: {
        Authorization: `Bearer ${token()}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers,
      },
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success === false) {
      throw new Error(result.message || `HTTP ${response.status}`);
    }

    return result.data;
  }

  const historyButton = $("assignment-history-button");
  if (historyButton) {
    const holder = document.createElement("div");
    holder.innerHTML = `<div class="modal fade" id="assignmentHistoryModal" tabindex="-1" aria-labelledby="assignmentHistoryTitle" aria-hidden="true">
      <div class="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable">
        <div class="modal-content rounded-4 border-0 shadow-lg">
          <div class="modal-header px-4 py-3 gap-3">
            <span class="bg-primary bg-opacity-10 text-primary rounded-3 p-3 fs-4" aria-hidden="true">&#8634;</span>
            <div class="flex-grow-1"><h5 class="modal-title fw-bold" id="assignmentHistoryTitle">Assignment History</h5><div class="small text-muted">Track conversation ownership and transfers</div></div>
            <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
          </div>
          <div class="modal-body bg-body-tertiary px-3 px-md-4 py-4" data-history aria-live="polite"></div>
          <div class="modal-footer px-4"><span class="small text-muted me-auto">Asia/Riyadh (UTC+3)</span><button type="button" class="btn btn-outline-secondary rounded-3 px-4" data-bs-dismiss="modal">Close</button></div>
        </div>
      </div>
    </div>`;
    const element = holder.firstElementChild;
    document.body.append(element);
    const modal = new bootstrap.Modal(element);
    const body = element.querySelector("[data-history]");
    let requestNumber = 0;
    const make = (tag, classes, value) => {
      const node = document.createElement(tag);
      node.className = classes;
      if (value !== undefined) node.textContent = value;
      return node;
    };
    const dateFormat = new Intl.DateTimeFormat("en-GB", {
      dateStyle: "long",
      timeZone: "Asia/Riyadh",
    });
    const timeFormat = new Intl.DateTimeFormat("en-GB", {
      timeStyle: "medium",
      timeZone: "Asia/Riyadh",
    });
    const name = (value) => value || "Unassigned";
    function person(label, value, active) {
      const panel = make(
        "div",
        "flex-fill rounded-3 border bg-body p-3 text-break",
      );
      panel.style.minWidth = "0";
      panel.append(make("div", "small text-muted mb-2", label));
      const initials = value
        ? value
            .trim()
            .split(/\s+/)
            .slice(0, 2)
            .map((x) => x[0])
            .join("")
            .toUpperCase()
        : "–";
      const avatar = make(
        "span",
        `d-inline-flex align-items-center justify-content-center rounded-circle mb-2 fw-semibold ${active ? "bg-primary bg-opacity-10 text-primary" : "bg-secondary bg-opacity-10 text-secondary"}`,
        initials,
      );
      avatar.style.width = avatar.style.height = "36px";
      panel.append(avatar, make("div", "fw-semibold", name(value)));
      return panel;
    }
    function render(events) {
      body.replaceChildren();
      if (!Array.isArray(events))
        throw new Error("Invalid assignment history response.");
      if (!events.length) {
        body.append(
          make(
            "div",
            "text-center py-5 text-muted",
            "No recorded assignment events yet.",
          ),
        );
        return;
      }
      const summary = make("div", "row g-2 mb-4");
      for (const [label, value] of [
        ["Last recorded agent", events[0].toAgentName],
        ["Last recorded team", events[0].toTeamName],
      ]) {
        const col = make("div", "col-12 col-sm-6");
        const card = make("div", "border rounded-3 bg-body p-3 h-100");
        card.append(
          make("div", "small text-muted mb-1", label),
          make("div", "fw-bold text-break", name(value)),
        );
        col.append(card);
        summary.append(col);
      }
      body.append(summary);
      const heading = make(
        "div",
        "d-flex justify-content-between align-items-center mb-3",
      );
      heading.append(
        make("div", "fw-bold", "Activity timeline"),
        make(
          "span",
          "small text-muted",
          `${events.length} ${events.length === 1 ? "event" : "events"} shown`,
        ),
      );
      body.append(heading);
      let previousDay = "";
      for (const event of events) {
        const date = new Date(event.createdAt);
        const valid = Number.isFinite(date.getTime());
        const day = valid ? dateFormat.format(date) : "Unknown date";
        if (day !== previousDay) {
          body.append(
            make("div", "small fw-semibold text-muted mt-3 mb-2", day),
          );
          previousDay = day;
        }
        const teamChanged = event.fromTeamId !== event.toTeamId;
        const agentChanged = event.fromAgentId !== event.toAgentId;
        const title = teamChanged
          ? event.toTeamId
            ? event.fromTeamId
              ? "Team transferred"
              : "Team assigned"
            : "Team unassigned"
          : agentChanged
            ? event.toAgentId
              ? event.fromAgentId
                ? "Agent reassigned"
                : "Agent assigned"
              : "Agent unassigned"
            : "Assignment updated";
        const row = make("div", "d-flex gap-2 gap-md-3 mb-3 align-items-start");
        const dot = make(
          "span",
          "rounded-circle bg-primary bg-opacity-10 text-primary d-flex align-items-center justify-content-center flex-shrink-0",
          "↔",
        );
        dot.style.width = dot.style.height = "34px";
        dot.setAttribute("aria-hidden", "true");
        const card = make("div", "border rounded-4 bg-body p-3 flex-grow-1");
        card.style.minWidth = "0";
        const header = make(
          "div",
          "d-flex flex-wrap justify-content-between gap-2 mb-3",
        );
        header.append(
          make("strong", "", title),
          make(
            "span",
            "small text-muted",
            valid ? timeFormat.format(date) : "Unknown time",
          ),
        );
        const people = make(
          "div",
          "d-flex flex-column flex-sm-row align-items-stretch gap-2 mb-3",
        );
        const arrow = make("span", "align-self-center text-muted", "→");
        arrow.setAttribute("aria-hidden", "true");
        people.append(
          person("Previous agent", event.fromAgentName, false),
          arrow,
          person("New agent", event.toAgentName, true),
        );
        const team = make(
          "div",
          "small text-break mb-3",
          teamChanged
            ? `Team: ${name(event.fromTeamName)} → ${name(event.toTeamName)}`
            : `Team: ${name(event.toTeamName)} · unchanged`,
        );
        const actor = make("div", "border-top pt-3 small text-break");
        actor.append(
          make("span", "text-muted", "Performed by: "),
          make(
            "strong",
            "",
            event.actorName || (event.actorId ? "Unavailable user" : "System"),
          ),
        );
        card.append(header, people, team, actor);
        row.append(dot, card);
        body.append(row);
      }
      body.append(
        make(
          "div",
          "small text-center text-muted pt-2",
          events.length >= 100
            ? "Showing up to 100 latest recorded events."
            : "End of available recorded history.",
        ),
      );
    }
    element.addEventListener("hidden.bs.modal", () => {
      requestNumber++;
    });
    historyButton.addEventListener("click", async () => {
      const id = getAssignmentConversationId();
      if (!id) {
        warningModal.show();
        return;
      }
      const number = ++requestNumber;
      const loadingState = make("div", "text-center py-5 text-muted");
      const spinner = make("span", "spinner-border spinner-border-sm me-2");
      spinner.setAttribute("aria-hidden", "true");
      loadingState.append(
        spinner,
        document.createTextNode("Loading assignment history…"),
      );
      body.replaceChildren(loadingState);
      modal.show();
      try {
        const events = await api(
          `/conversations/${encodeURIComponent(id)}/assignment-history`,
        );
        if (number !== requestNumber) return;
        if (id !== getAssignmentConversationId()) {
          body.textContent = "Conversation changed. Reopen history.";
          return;
        }
        render(events);
      } catch (error) {
        if (number === requestNumber)
          body.replaceChildren(
            make(
              "div",
              "alert alert-danger mb-0",
              error.message || "Unable to load history.",
            ),
          );
      }
    });
  }

  function showError(message) {
    const element = $("assignError");
    element.textContent = message;
    element.classList.remove("d-none");
  }

  function clearError() {
    $("assignError").textContent = "";
    $("assignError").classList.add("d-none");
  }

  function resetSelect(select, text) {
    select.replaceChildren(new Option(text, ""));
  }

  function getAssignmentConversationId() {
    const appId = window.BevatelConversation?.getSelectedId?.();
    if (appId) {
      return String(appId);
    }

    if (currentId) {
      return String(currentId);
    }

    return null;
  }

  function setSaving(isSaving) {
    loading = isSaving;
    $("assignSave").disabled = isSaving;
    $("assignTeam").disabled = isSaving;
    $("assignAgent").disabled = isSaving;
    $("assignSaveSpinner").classList.toggle("d-none", !isSaving);
    $("assignSaveText").textContent = isSaving
      ? "Saving..."
      : "Save assignment";
  }

  async function loadAgents(teamId, selectedAgentId = "") {
    const select = $("assignAgent");
    const requestedTeamId = String(teamId || "");
    select.disabled = true;
    if (!requestedTeamId) {
      resetSelect(select, "Select a support team first");
      return;
    }
    resetSelect(select, "Loading agents...");
    try {
      const data = await api(
        `/teams/${encodeURIComponent(requestedTeamId)}/agents`,
      );
      console.log("[Assignment] Agents API response:", data);
      const agents = Array.isArray(data)
        ? data
        : Array.isArray(data?.agents)
          ? data.agents
          : Array.isArray(data?.members)
            ? data.members
            : Array.isArray(data?.items)
              ? data.items
              : [];

      console.log("[Assignment] Parsed agents:", agents);
      if (String($("assignTeam").value) !== requestedTeamId) {
        return;
      }
      resetSelect(select, "Team queue (no agent)");
      agents.forEach((member) => {
        const user = member.user || member.agent || member;
        const userId = member.userId || user.id;
        if (!userId) return;
        select.add(
          new Option(user.name || user.email || String(userId), String(userId)),
        );
      });

      select.value = String(selectedAgentId || "");
      select.disabled = false;
      console.log("[Assignment] Agents loaded:", {
        teamId: requestedTeamId,
        count: agents.length,
        options: select.options.length,
      });
    } catch (error) {
      if (String($("assignTeam").value) !== requestedTeamId) {
        return;
      }
      console.error("[Assignment] Agents error:", error);
      resetSelect(select, "Unable to load agents");
      select.disabled = true;
      showError(error.message);
    }
  }

  $("assignTeam").addEventListener("change", async () => {
    clearError();
    const conversationId = getAssignmentConversationId();
    const teamId = $("assignTeam").value;
    $("assignSave").disabled = true;

    await loadAgents(teamId);

    if (getAssignmentConversationId() !== conversationId) {
      return;
    }

    $("assignSave").disabled =
      loading || Boolean(teamId && $("assignAgent").disabled);
  });

  $("assignSave").addEventListener("click", async () => {
    const conversationId = getAssignmentConversationId();
    if (!conversationId || loading) return;
    clearError();
    setSaving(true);

    try {
      const assignment = await api(
        `/conversations/${encodeURIComponent(conversationId)}/assignment`,
        {
          method: "POST",
          body: JSON.stringify({
            teamId: $("assignTeam").value || null,
            agentId: $("assignAgent").value || null,
          }),
        },
      );

      assignmentModal.hide();
      window.dispatchEvent(
        new CustomEvent("bevatel:assignment-updated", {
          detail: {
            conversationId,
            assignment,
          },
        }),
      );

      window.BevatelToast?.success?.(
        "Conversation assignment updated successfully.",
      );
    } catch (error) {
      showError(error.message);
    } finally {
      setSaving(false);
    }
  });

  function setConversationId(id) {
    currentId = id ? String(id) : null;
    console.log("[Tiara Group Assignment] Selected conversation:", currentId);
  }

  window.addEventListener("bevatel:conversation-selected", (event) => {
    const conversationId = event.detail?.conversationId;
    console.log(
      "[Tiara Group Assignment Widget] Conversation selected:",
      conversationId,
    );
    setConversationId(event.detail?.conversationId);
  });

  window.BevatelAssignment = {
    setConversationId,
    getConversationId: getAssignmentConversationId,
  };

  const initialConversationId = window.BevatelConversation?.getSelectedId?.();

  if (initialConversationId) {
    setConversationId(initialConversationId);
  }

  button.addEventListener("click", async (event) => {
    event.preventDefault();
    const conversationId = getAssignmentConversationId();
    console.log("[Assignment Debug]", {
      widgetCurrentId: currentId,
      appSelectedId: window.BevatelConversation?.getSelectedId?.(),
      resolvedConversationId: conversationId,
    });

    if (!conversationId) {
      warningModal.show();
      return;
    }

    setConversationId(conversationId);
    clearError();
    resetSelect($("assignTeam"), "Loading teams...");
    resetSelect($("assignAgent"), "Team queue (no agent)");

    $("assignTeam").disabled = true;
    $("assignAgent").disabled = true;
    $("assignSave").disabled = true;

    assignmentModal.show();

    try {
      const [teamsData, current] = await Promise.all([
        api("/teams"),
        api(`/conversations/${encodeURIComponent(conversationId)}/assignment`),
      ]);

      if (currentId !== conversationId) return;
      const teams = Array.isArray(teamsData)
        ? teamsData
        : Array.isArray(teamsData?.teams)
          ? teamsData.teams
          : Array.isArray(teamsData?.items)
            ? teamsData.items
            : [];

      resetSelect($("assignTeam"), "Unassigned");
      teams
        .filter(
          (team) =>
            team.isActive !== false ||
            String(team.id) === String(current?.teamId),
        )
        .forEach((team) => {
          $("assignTeam").add(
            new Option(
              `${team.name}${team.isActive === false ? " (inactive)" : ""}`,
              String(team.id),
            ),
          );
        });

      $("assignTeam").value = current?.teamId || "";
      $("assignTeam").disabled = false;

      await loadAgents($("assignTeam").value, current?.agentId || "");
      if (getAssignmentConversationId() !== conversationId) {
        return;
      }
      $("assignSave").disabled =
        loading || Boolean($("assignTeam").value && $("assignAgent").disabled);
    } catch (error) {
      showError(error.message);
      $("assignSave").disabled = true;
    }
  });
})();
