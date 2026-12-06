
(() => {
  'use strict';

  const API = '/api';
  const token = () => localStorage.getItem('bevatel_token') || '';

  let currentId = null;
  let loading = false;

  const button = document.getElementById('assign-button');
  if (!button) return;

  if (!window.bootstrap?.Modal) {
    console.error('Bootstrap 5 Modal is not loaded.');
    return;
  }

  const modalContainer = document.createElement('div');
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
  const $ = id => document.getElementById(id);
  const assignmentModal = new bootstrap.Modal($('assignmentModal'));
  const warningModal = new bootstrap.Modal($('assignmentWarningModal'));
  async function api(path, options = {}) {
    const response = await fetch(API + path, {
      ...options,
      headers: {
        Authorization: `Bearer ${token()}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers
      }
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success === false) {
      throw new Error(result.message || `HTTP ${response.status}`);
    }

    return result.data;
  }

  const historyButton = $('assignment-history-button');
  if (historyButton) {
    const holder = document.createElement('div');
    holder.innerHTML = `<div class="modal fade" tabindex="-1" aria-label="Assignment history"><div class="modal-dialog modal-dialog-scrollable"><div class="modal-content"><div class="modal-header"><h5 class="modal-title">Assignment history</h5><button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button></div><div class="modal-body" data-history></div></div></div></div>`;
    const element = holder.firstElementChild;
    document.body.append(element);
    const modal = new bootstrap.Modal(element);
    const body = element.querySelector('[data-history]');
    let requestNumber = 0;
    historyButton.addEventListener('click', async () => {
      const id = getAssignmentConversationId();
      if (!id) { warningModal.show(); return; }
      const number = ++requestNumber;
      body.textContent = 'Loading assignment history…';
      modal.show();
      try {
        const events = await api(`/conversations/${encodeURIComponent(id)}/assignment-history`);
        if (number !== requestNumber || id !== getAssignmentConversationId()) { if (number === requestNumber) body.textContent = 'Conversation changed. Reopen history.'; return; }
        body.replaceChildren();
        if (!events.length) body.textContent = 'No recorded assignment events.';
        for (const event of events) {
          const item = document.createElement('div');
          item.className = 'border-bottom py-3';
          const lines = [
            `Agent: ${event.fromAgentName || 'Unassigned'} → ${event.toAgentName || 'Unassigned'}`,
            `Team: ${event.fromTeamName || 'Unassigned'} → ${event.toTeamName || 'Unassigned'}`,
            `By: ${event.actorName || 'Unavailable user'}`,
            new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Riyadh' }).format(new Date(event.createdAt)) + ' (Riyadh)',
          ];
          lines.forEach((line, index) => { const row = document.createElement('div'); row.className = index === 0 ? 'fw-semibold' : 'small text-muted'; row.textContent = line; item.append(row); });
          body.append(item);
        }
      } catch (error) { if (number === requestNumber) body.textContent = error.message; }
    });
  }

  function showError(message) {
    const element = $('assignError');
    element.textContent = message;
    element.classList.remove('d-none');
  }

  function clearError() {
    $('assignError').textContent = '';
    $('assignError').classList.add('d-none');
  }

  function resetSelect(select, text) {
    select.replaceChildren(new Option(text, ''));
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
    $('assignSave').disabled = isSaving;
    $('assignTeam').disabled = isSaving;
    $('assignAgent').disabled = isSaving;
    $('assignSaveSpinner').classList.toggle('d-none',!isSaving);
    $('assignSaveText').textContent = isSaving ? 'Saving...' : 'Save assignment';
  }

  async function loadAgents(teamId, selectedAgentId = '') {
    const select = $('assignAgent');
    const requestedTeamId = String(teamId || '');
    select.disabled = true;
    if (!requestedTeamId) {
      resetSelect(select, 'Select a support team first');
      return;
    }
    resetSelect(select, 'Loading agents...');
    try {
      const data = await api(`/teams/${encodeURIComponent(requestedTeamId)}/agents`);
      console.log('[Assignment] Agents API response:', data);
      const agents = Array.isArray(data)
        ? data
        : Array.isArray(data?.agents)
          ? data.agents
          : Array.isArray(data?.members)
            ? data.members
            : Array.isArray(data?.items)
              ? data.items
              : [];

      console.log('[Assignment] Parsed agents:', agents);
      if (String($('assignTeam').value) !== requestedTeamId) {
        return;
      }
      resetSelect(select, 'Team queue (no agent)');
      agents.forEach(member => {
        const user = member.user || member.agent || member;
        const userId = member.userId || user.id;
        if (!userId) return;
        select.add(new Option(user.name || user.email || String(userId), String(userId)));
      });

      select.value = String(selectedAgentId || '');
      select.disabled = false;
      console.log('[Assignment] Agents loaded:', {
        teamId: requestedTeamId,
        count: agents.length,
        options: select.options.length
      });

    } catch (error) {
      if (String($('assignTeam').value) !== requestedTeamId) {
        return;
      }
      console.error('[Assignment] Agents error:', error);
      resetSelect(select, 'Unable to load agents');
      select.disabled = true;
      showError(error.message);
    }
  }

  $('assignTeam').addEventListener('change', async () => {
    clearError();
    const conversationId = getAssignmentConversationId();
    const teamId = $('assignTeam').value;
    $('assignSave').disabled = true;

    await loadAgents(teamId);

    if (getAssignmentConversationId() !== conversationId) {
      return;
    }

    $('assignSave').disabled = loading || Boolean(teamId && $('assignAgent').disabled);
  });

  $('assignSave').addEventListener('click', async () => {
    const conversationId = getAssignmentConversationId();
    if (!conversationId || loading) return;
    clearError();
    setSaving(true);

    try {
      const assignment = await api(`/conversations/${encodeURIComponent(conversationId)}/assignment`,{
          method: 'POST',
          body: JSON.stringify({
            teamId: $('assignTeam').value || null,
            agentId: $('assignAgent').value || null
          })
        }
      );

      assignmentModal.hide();
      window.dispatchEvent(
        new CustomEvent('bevatel:assignment-updated', {
          detail: {
            conversationId,
            assignment
          }
        })
      );

      window.BevatelToast?.success?.('Conversation assignment updated successfully.');
    } catch (error) {
      showError(error.message);
    } finally {
      setSaving(false);
    }
  });

  function setConversationId(id) {
    currentId = id ? String(id) : null;
    console.log('[Bevatel Assignment] Selected conversation:',currentId);
  }

  window.addEventListener('bevatel:conversation-selected', event => {
    const conversationId = event.detail?.conversationId;
    console.log('[Assignment Widget] Conversation selected:', conversationId);
    setConversationId(event.detail?.conversationId);
  });

  window.BevatelAssignment = {
    setConversationId,
    getConversationId: getAssignmentConversationId
  };

  const initialConversationId =
    window.BevatelConversation?.getSelectedId?.();

  if (initialConversationId) {
    setConversationId(initialConversationId);
  }

button.addEventListener('click', async event => {
  event.preventDefault();
  const conversationId = getAssignmentConversationId();
  console.log('[Assignment Debug]', {
    widgetCurrentId: currentId,
    appSelectedId: window.BevatelConversation?.getSelectedId?.(),
    resolvedConversationId: conversationId
  });

  if (!conversationId) {
    warningModal.show();
    return;
  }

  setConversationId(conversationId);
    clearError();
    resetSelect($('assignTeam'), 'Loading teams...');
    resetSelect($('assignAgent'), 'Team queue (no agent)');

    $('assignTeam').disabled = true;
    $('assignAgent').disabled = true;
    $('assignSave').disabled = true;

    assignmentModal.show();

    try {
      const [teamsData, current] = await Promise.all([
        api('/teams'),
        api(`/conversations/${encodeURIComponent(conversationId)}/assignment`)
      ]);

      if (currentId !== conversationId) return;
      const teams = Array.isArray(teamsData)
        ? teamsData
        : Array.isArray(teamsData?.teams)
          ? teamsData.teams
          : Array.isArray(teamsData?.items)
            ? teamsData.items
            : [];

      resetSelect($('assignTeam'), 'Unassigned');
      teams.filter(team => team.isActive !== false || String(team.id) === String(current?.teamId))
        .forEach(team => {
          $('assignTeam').add(new Option(`${team.name}${team.isActive === false ? ' (inactive)' : ''}`, String(team.id)));
        });

      $('assignTeam').value = current?.teamId || '';
      $('assignTeam').disabled = false;

      await loadAgents($('assignTeam').value, current?.agentId || '');
      if (getAssignmentConversationId() !== conversationId) {
        return;
      }
      $('assignSave').disabled = loading || Boolean($('assignTeam').value &&$('assignAgent').disabled);
    } catch (error) {
      showError(error.message);
      $('assignSave').disabled = true;
    }
  });

})();
