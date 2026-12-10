(() => {
  "use strict";
  const token = localStorage.getItem("bevatel_token");
  function redirectToLogin() {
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
  if (!token) {
    redirectToLogin();
    return;
  }

  const $ = (selector) => document.querySelector(selector);
  const modal = $("#campaign-modal");
  const tbody = $("#campaign-table-body");
  const empty = $("#campaign-empty");
  const message = $("#campaign-message");
  let searchTimer;
  let requestVersion = 0;
  let modalTrigger = null;
  const numberFormatter = new Intl.NumberFormat();

  async function api(path, options = {}) {
    const response = await fetch(path, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
    const payload = await response.json().catch(() => ({}));
    if (response.status === 401) {
      if (localStorage.getItem("bevatel_token") === token) redirectToLogin();
      throw new Error("Session expired.");
    }
    if (!response.ok) throw new Error(payload.message || "Request failed.");
    return payload;
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(
      /[&<>'"]/g,
      (char) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          "'": "&#39;",
          '"': "&quot;",
        })[char],
    );
  }

  function formatDate(value) {
    if (!value) return "Now";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString();
  }

  function number(value) {
    const n = Number(value);
    return numberFormatter.format(Number.isFinite(n) ? n : 0);
  }

  function showError(error) {
    message.textContent =
      error instanceof Error ? error.message : String(error);
    message.classList.remove("hidden");
  }

  function setStatusFilter(status) {
    $("#status-filter").value = status;
    document.querySelectorAll("[data-campaign-status]").forEach((button) => {
      const active = button.dataset.campaignStatus === status;
      button.classList.toggle("active", active);
      button.setAttribute("aria-pressed", String(active));
    });
    void loadCampaigns();
  }

  function renderStats(campaigns) {
    const sum = (field) =>
      campaigns.reduce(
        (total, campaign) => total + (Number(campaign[field]) || 0),
        0,
      );
    $("#campaign-total").textContent = number(campaigns.length);
    $("#campaign-sent").textContent = number(sum("sentCount"));
    $("#campaign-delivered").textContent = number(sum("deliveredCount"));
    $("#campaign-read").textContent = number(sum("readCount"));
    $("#campaign-result-count").textContent = number(campaigns.length);
    $("#campaign-table-summary").textContent =
      `Showing ${number(campaigns.length)} campaign${campaigns.length === 1 ? "" : "s"}`;
  }

  async function loadCampaigns() {
    const currentRequest = ++requestVersion;
    message.classList.add("hidden");
    const params = new URLSearchParams();
    const status = $("#status-filter").value;
    const search = $("#campaign-search").value.trim();
    if (status) params.set("status", status);
    if (search) params.set("search", search);
    const refresh = $("#refresh-campaigns");
    if (refresh) refresh.disabled = true;
    try {
      const result = await api(`/api/campaigns?${params.toString()}`);
      if (currentRequest !== requestVersion) return;
      const campaigns = Array.isArray(result?.data?.campaigns)
        ? result.data.campaigns
        : [];
      tbody.innerHTML = campaigns
        .map((campaign) => {
          const campaignStatus = String(campaign.status || "").toUpperCase();
          const allowedStatuses = [
            "SCHEDULED",
            "RUNNING",
            "COMPLETED",
            "FAILED",
            "CANCELLED",
            "DRAFT",
          ];
          const statusClass = allowedStatuses.includes(campaignStatus)
            ? campaignStatus
            : "";
          const cancelAllowed = ["SCHEDULED", "RUNNING", "DRAFT"].includes(
            campaignStatus,
          );
          return `<tr>
          <td><div class="campaign-name-cell"><span class="campaign-row-icon"><i class="bi bi-megaphone"></i></span><div><strong>${escapeHtml(campaign.title)}</strong><small>${escapeHtml(campaign.templateName || "WhatsApp template")}</small></div></div></td>
          <td><span class="campaign-channel"><i class="bi bi-whatsapp"></i>${escapeHtml(campaign.channelAccount?.name || "WhatsApp")}</span></td>
          <td>${campaign.audienceType === "LABEL" ? escapeHtml(campaign.audienceLabel?.name || "Label") : campaign.audienceType === "SEGMENT" ? "Segment" : "All contacts"}</td>
          <td><span class="campaign-status ${statusClass}">${escapeHtml(campaignStatus || "UNKNOWN")}</span></td>
          <td>${escapeHtml(formatDate(campaign.scheduledAt))}</td>
          <td><span class="campaign-metric">${number(campaign.totalRecipients)}</span></td>
          <td><span class="campaign-metric">${number(campaign.sentCount)}</span></td>
          <td><span class="campaign-metric good">${number(campaign.deliveredCount)}</span></td>
          <td><span class="campaign-metric">${number(campaign.readCount)}</span></td>
          <td><span class="campaign-metric ${Number(campaign.failedCount) > 0 ? "bad" : ""}">${number(campaign.failedCount)}</span></td>
          <td>${cancelAllowed ? `<button type="button" class="campaign-action" data-cancel="${escapeHtml(campaign.id)}"><i class="bi bi-x-circle"></i> Cancel</button>` : '<span class="text-muted">—</span>'}</td>
        </tr>`;
        })
        .join("");
      empty.classList.toggle("hidden", campaigns.length !== 0);
      renderStats(campaigns);
    } catch (error) {
      if (currentRequest === requestVersion) showError(error);
    } finally {
      if (currentRequest === requestVersion && refresh)
        refresh.disabled = false;
    }
  }

  async function loadOptions() {
    const result = await api("/api/campaigns/options");
    const channels = result?.data?.channels || [];
    const labels = $("#audience-type").value === "SEGMENT" ? result?.data?.segments || [] : result?.data?.labels || [];
    const selectedChannel = $("#channel-account-id").value;
    const selectedLabel = $("#audience-label-id").value;
    $("#channel-account-id").innerHTML =
      '<option value="">Select WhatsApp channel</option>' +
      channels
        .map(
          (item) =>
            `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}${item.phoneNumberId ? ` (${escapeHtml(item.phoneNumberId)})` : ""}</option>`,
        )
        .join("");
    $("#audience-label-id").innerHTML =
      '<option value="">Select label</option>' +
      labels
        .map(
          (item) =>
            `<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`,
        )
        .join("");
    $("#channel-account-id").value = selectedChannel;
    $("#audience-label-id").value = selectedLabel;
  }

  function showFormError(error) {
    const box = $("#form-error");
    box.textContent = error instanceof Error ? error.message : String(error);
    box.classList.remove("hidden");
  }

  function openModal() {
    modalTrigger = document.activeElement;
    $("#campaign-form").reset();
    $("#template-language").value = "en";
    $("#label-field").classList.add("hidden");
    $("#form-error").classList.add("hidden");
    modal.classList.remove("hidden");
    document.body.classList.add("campaign-modal-open");
    $("#channel-account-id").focus();
    loadOptions().catch(showFormError);
  }

  function closeModal() {
    modal.classList.add("hidden");
    document.body.classList.remove("campaign-modal-open");
    modalTrigger?.focus?.();
  }

  $("#create-campaign-button").addEventListener("click", openModal);
  document
    .querySelectorAll("[data-create-campaign]")
    .forEach((button) => button.addEventListener("click", openModal));
  document
    .querySelectorAll("[data-close-modal]")
    .forEach((element) => element.addEventListener("click", closeModal));
  $("#audience-type").addEventListener("change", (event) => {
    $("#label-field").classList.toggle(
      "hidden",
      event.target.value === "ALL_CONTACTS",
    );
    loadOptions().catch(showFormError);
  });
  $("#refresh-labels").addEventListener("click", () =>
    loadOptions().catch(showFormError),
  );
  $("#status-filter").addEventListener("change", (event) =>
    setStatusFilter(event.target.value),
  );
  document.querySelectorAll("[data-campaign-status]").forEach((button) => {
    button.addEventListener("click", () =>
      setStatusFilter(button.dataset.campaignStatus),
    );
  });
  $("#clear-filter").addEventListener("click", () => {
    $("#campaign-search").value = "";
    setStatusFilter("");
  });
  $("#refresh-campaigns").addEventListener("click", () => void loadCampaigns());
  $("#campaign-search").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => void loadCampaigns(), 350);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !modal.classList.contains("hidden"))
      closeModal();
    if (
      event.key === "/" &&
      modal.classList.contains("hidden") &&
      !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)
    ) {
      event.preventDefault();
      $("#campaign-search").focus();
    }
  });

  tbody.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-cancel]");
    if (!button || !window.confirm("Cancel this campaign?")) return;
    button.disabled = true;
    try {
      await api(
        `/api/campaigns/${encodeURIComponent(button.dataset.cancel)}/cancel`,
        { method: "POST" },
      );
      await loadCampaigns();
    } catch (error) {
      showError(error);
      button.disabled = false;
    }
  });

  $("#campaign-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorBox = $("#form-error");
    const submit = $("#campaign-submit");
    errorBox.classList.add("hidden");
    let components = null;
    const rawComponents = $("#template-components").value.trim();
    if (rawComponents) {
      try {
        components = JSON.parse(rawComponents);
        if (!Array.isArray(components))
          throw new Error("Components must be a JSON array.");
      } catch (error) {
        showFormError(error);
        return;
      }
    }
    if (
      $("#audience-type").value !== "ALL_CONTACTS" &&
      !$("#audience-label-id").value
    ) {
      showFormError("Please select a contact label.");
      return;
    }
    const scheduledValue = $("#scheduled-at").value;
    const body = {
      channelAccountId: $("#channel-account-id").value,
      title: $("#campaign-title").value.trim(),
      audienceType: $("#audience-type").value,
      audienceLabelId:
        $("#audience-type").value === "LABEL"
          ? $("#audience-label-id").value
          : null,
      audienceSegmentId: $("#audience-type").value === "SEGMENT" ? $("#audience-label-id").value : null,
      templateName: $("#template-name").value.trim(),
      templateLanguageCode: $("#template-language").value.trim(),
      templateComponents: components,
      scheduledAt: scheduledValue
        ? new Date(scheduledValue).toISOString()
        : null,
    };
    submit.disabled = true;
    submit.innerHTML =
      '<span class="spinner-border spinner-border-sm" aria-hidden="true"></span> Creating...';
    try {
      await api("/api/campaigns", {
        method: "POST",
        body: JSON.stringify(body),
      });
      closeModal();
      await loadCampaigns();
    } catch (error) {
      showFormError(error);
    } finally {
      submit.disabled = false;
      submit.innerHTML = '<i class="bi bi-send"></i> Create campaign';
    }
  });

  void loadCampaigns();
})();
