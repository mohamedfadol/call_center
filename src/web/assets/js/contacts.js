(() => {
  "use strict";
  const API_URL = "/api/contacts";
  const STORAGE_KEY = "bevatel_contact_columns";
  const $ = (id) => document.getElementById(id);
  const state = {
    contacts: [],
    total: 0,
    totalKnown: false,
    matching: 0,
    totalPages: 1,
    loading: false,
    selectedIds: new Set(),
    currentPage: 1,
    pageSize: 25,
    search: "",
    segmentId: "",
    status: "",
    sort: "newest",
    capabilities: {},
    draftColumns: new Set(),
    columns: [
      { key: "name", label: "Name", enabled: true, required: true },
      { key: "email", label: "Email address", enabled: true },
      { key: "phone", label: "Phone number", enabled: true },
      { key: "company", label: "Company", enabled: true },
      { key: "city", label: "City", enabled: true },
      { key: "country", label: "Country", enabled: true },
      { key: "socialProfiles", label: "Social profiles", enabled: true },
      { key: "status", label: "Status", enabled: true },
      { key: "createdAt", label: "Created at", enabled: true },
      { key: "updatedAt", label: "Last activity", enabled: true },
    ],
  };
  const modal = (id) => bootstrap.Modal.getOrCreateInstance($(id));
  const escapeHtml = (v) =>
    String(v ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  const initials = (name) =>
    String(name || "C")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase() || "C";
  function normalizeContact(contact) {
    const a =
      contact.attributes && typeof contact.attributes === "object"
        ? contact.attributes
        : {};
    const identities = Array.isArray(contact.identities)
      ? contact.identities
      : [];
    return {
      ...contact,
      id: String(contact.id ?? ""),
      name:
        contact.displayName ||
        contact.name ||
        [contact.firstName, contact.lastName].filter(Boolean).join(" ") ||
        "Unknown",
      avatarUrl: contact.avatarUrl || a.avatarUrl || "",
      email: contact.email || "",
      phone: contact.phone || "",
      company: contact.company || "",
      city: contact.city || a.city || "",
      country: contact.country || a.country || "",
      socialProfiles: [
        ...new Set(
          identities
            .map((i) => String(i.channel || "").toUpperCase())
            .filter((c) => ["FACEBOOK", "INSTAGRAM", "WHATSAPP"].includes(c)),
        ),
      ],
      status: contact.status || "",
      createdAt: contact.createdAt || "",
      updatedAt: contact.updatedAt || "",
    };
  }
  function extractContacts(r) {
    for (const v of [
      r,
      r?.data,
      r?.contacts,
      r?.data?.contacts,
      r?.data?.items,
    ])
      if (Array.isArray(v)) return v;
    return [];
  }
  let activeRequest;
  let searchTimer;
  let retryUntil = 0;
  function reportError(error) {
    if (error?.name === "AbortError" || error?.toastShown) return;
    if (error?.status === 429) {
      window.BevatelToast.warning(
        "Too many requests. Please try again shortly.",
      );
    } else if (error?.data) {
      window.BevatelToast.apiError(error.data);
    } else {
      window.BevatelToast.error(error?.message || "Request failed");
    }
  }
  async function requestContacts(query, signal, segmentId = state.segmentId) {
    if (Date.now() < retryUntil) {
      const error = new Error("Too many requests. Please try again shortly.");
      error.status = 429;
      throw error;
    }
    try {
      return await window.apiRequest(
        `${API_URL}${segmentId ? `/segments/${encodeURIComponent(segmentId)}/contacts` : ""}?${query}`,
        {
          signal,
          cache: "no-store",
          showErrors: false,
        },
      );
    } catch (error) {
      if (error.status === 429) retryUntil = Date.now() + 5000;
      throw error;
    }
  }
  async function loadContacts(showSuccess = false) {
    clearTimeout(searchTimer);
    activeRequest?.abort();
    const controller = new AbortController();
    activeRequest = controller;
    state.loading = true;
    $("refresh-contacts").disabled = true;
    $("previous-page").disabled = true;
    $("page-links")
      .querySelectorAll("button")
      .forEach((button) => (button.disabled = true));
    $("next-page").disabled = true;
    $("contacts-table-body").innerHTML =
      `<tr><td colspan="${enabledColumns().length + 1}" class="empty-table-cell">Loading contacts...</td></tr>`;
    try {
      const query = new URLSearchParams({
        page: String(state.currentPage),
        perPage: String(state.pageSize),
        sort: state.sort,
      });
      if (state.status) query.set("status", state.status);
      if (state.search.trim()) query.set("search", state.search.trim());
      const result = await requestContacts(query, controller.signal);
      if (controller.signal.aborted) return;
      const pagination = result?.data?.pagination;
      if (!pagination || !Number.isInteger(pagination.total))
        throw new Error("Invalid pagination response");
      state.matching = pagination.total;
      state.totalPages = Math.max(1, pagination.totalPages);
      if (state.currentPage > state.totalPages) {
        state.currentPage = state.totalPages;
        return await loadContacts(showSuccess);
      }
      state.contacts = extractContacts(result).map(normalizeContact);
      state.selectedIds.clear();
      if (!state.search.trim() && !state.status && !state.segmentId) {
        state.total = state.matching;
        state.totalKnown = true;
      } else if (!state.totalKnown || showSuccess) {
        const count = await requestContacts(
          "page=1&perPage=1",
          controller.signal,
          "",
        );
        if (controller.signal.aborted) return;
        state.total = count.data.pagination.total;
        state.totalKnown = true;
      }
      state.loading = false;
      render();
      if (showSuccess) window.BevatelToast.success("Contacts refreshed");
    } catch (error) {
      if (controller.signal.aborted) return;
      state.contacts = [];
      state.selectedIds.clear();
      state.loading = false;
      render();
      $("contacts-table-body").innerHTML =
        `<tr><td class="empty-table-cell" colspan="${enabledColumns().length + 1}">${escapeHtml(error.message)}</td></tr>`;
      reportError(error);
    } finally {
      if (activeRequest === controller) {
        state.loading = false;
        $("refresh-contacts").disabled = false;
      }
    }
  }
  const enabledColumns = () => state.columns.filter((c) => c.enabled);
  const getTotalPages = () => state.totalPages;
  const currentContacts = () => state.contacts;
  function renderCell(c, column) {
    const key = column.key;
    if (key === "name")
      return `<td><div class="contact-name-cell"><div class="contact-avatar">${c.avatarUrl ? `<img src="${escapeHtml(c.avatarUrl)}" alt="">` : escapeHtml(initials(c.name))}</div><div class="contact-name-info"><span class="contact-name">${escapeHtml(c.name)}</span><button type="button" class="view-details" data-view-contact="${escapeHtml(c.id)}">View profile <i class="bi bi-arrow-up-right"></i></button></div></div></td>`;
    if (key === "socialProfiles")
      return `<td>${c.socialProfiles.length ? c.socialProfiles.map((s) => `<span class="social-profile" title="${escapeHtml(s)}">${s === "FACEBOOK" ? "f" : s === "INSTAGRAM" ? "◎" : "◉"}</span>`).join("") : '<span class="empty-value">—</span>'}</td>`;
    if (key === "status")
      return `<td>${c.status ? `<span class="badge rounded-pill text-bg-light border">${escapeHtml(c.status)}</span>` : '<span class="empty-value">—</span>'}</td>`;
    if (key === "createdAt" || key === "updatedAt") {
      const d = new Date(c[key]);
      return `<td>${c[key] && !Number.isNaN(d.getTime()) ? escapeHtml(d.toLocaleDateString()) : '<span class="empty-value">—</span>'}</td>`;
    }
    return `<td>${c[key] ? escapeHtml(c[key]) : '<span class="empty-value">—</span>'}</td>`;
  }

  function renderPageLinks() {
    const total = getTotalPages();
    const current = state.currentPage;
    const pages =
      total <= 5
        ? Array.from({ length: total }, (_, i) => i + 1)
        : [
            ...new Set([
              1,
              total,
              ...Array.from(
                { length: 3 },
                (_, i) => Math.min(Math.max(2, current - 1), total - 3) + i,
              ),
            ]),
          ].sort((a, b) => a - b);
    const host = $("page-links");
    host.replaceChildren();
    let previous = 0;
    for (const page of pages) {
      if (previous && page > previous + 1) {
        const gap = document.createElement("span");
        gap.className = "contacts-page-gap";
        gap.textContent = "…";
        host.append(gap);
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "contacts-page-button";
      button.dataset.page = String(page);
      button.textContent = String(page);
      button.setAttribute("aria-label", `Page ${page}`);
      if (page === current) {
        button.classList.add("is-current");
        button.setAttribute("aria-current", "page");
      }
      button.disabled = state.loading;
      host.append(button);
      previous = page;
    }
  }
  function render() {
    if (state.loading) return;
    const cols = enabledColumns();
    const page = currentContacts();
    const all =
      page.length > 0 && page.every((c) => state.selectedIds.has(c.id));
    const some = page.some((c) => state.selectedIds.has(c.id));
    $("contacts-table-head").innerHTML =
      `<tr><th><input id="header-checkbox" class="row-checkbox" type="checkbox" aria-label="Select page" ${all ? "checked" : ""}></th>${cols.map((c) => `<th>${escapeHtml(c.label)}</th>`).join("")}</tr>`;
    $("header-checkbox").indeterminate = some && !all;
    $("contacts-table-body").innerHTML = page.length
      ? page
          .map(
            (c) =>
              `<tr><td><input class="row-checkbox contact-checkbox" type="checkbox" data-contact-id="${escapeHtml(c.id)}" aria-label="Select ${escapeHtml(c.name)}" ${state.selectedIds.has(c.id) ? "checked" : ""}></td>${cols.map((col) => renderCell(c, col)).join("")}</tr>`,
          )
          .join("")
      : `<tr><td colspan="${cols.length + 1}" class="empty-table-cell"><i class="bi bi-person-x fs-2 d-block mb-2"></i>No contacts found</td></tr>`;
    const total = state.matching;
    const start = page.length
      ? (state.currentPage - 1) * state.pageSize + 1
      : 0;
    const end = page.length ? start + page.length - 1 : 0;
    renderPageLinks();
    $("pagination-results").textContent =
      `Showing ${start}–${end} of ${total.toLocaleString()} contacts`;
    $("previous-page").disabled = state.currentPage <= 1;
    $("next-page").disabled = state.currentPage >= getTotalPages();
    $("selected-count").textContent = `${state.selectedIds.size} selected`;
    $("delete-selected-button").classList.toggle(
      "hidden",
      !state.selectedIds.size || !state.capabilities.update,
    );
    $("stat-total").textContent = state.total.toLocaleString();
    $("stat-matching").textContent = total.toLocaleString();
    $("stat-selected").textContent = state.selectedIds.size.toLocaleString();
  }

  function togglePage(checked) {
    if (state.loading) return;
    for (const c of currentContacts())
      checked ? state.selectedIds.add(c.id) : state.selectedIds.delete(c.id);
    render();
  }
  function selectAllContacts() {
    if (state.loading) return;
    const all =
      state.contacts.length > 0 &&
      state.contacts.every((c) => state.selectedIds.has(c.id));
    for (const c of state.contacts)
      all ? state.selectedIds.delete(c.id) : state.selectedIds.add(c.id);
    render();
  }

  function loadSavedColumns() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (Array.isArray(saved))
        state.columns.forEach(
          (c) => (c.enabled = c.required || saved.includes(c.key)),
        );
    } catch {}
  }
  function renderColumnsModal() {
    const q = $("column-search").value.trim().toLowerCase();
    $("columns-list").innerHTML = state.columns
      .filter((c) => c.label.toLowerCase().includes(q))
      .map(
        (c) =>
          `<label class="columns-list-item"><span>${escapeHtml(c.label)} ${c.required ? '<small class="text-muted">(required)</small>' : ""}</span><input type="checkbox" data-column="${escapeHtml(c.key)}" ${state.draftColumns.has(c.key) ? "checked" : ""} ${c.required ? "disabled" : ""}></label>`,
      )
      .join("");
    $("columns-count").textContent =
      `${state.draftColumns.size} / ${state.columns.length}`;
  }
  function openColumnsModal() {
    state.draftColumns = new Set(enabledColumns().map((c) => c.key));
    $("column-search").value = "";
    renderColumnsModal();
    modal("columns-modal").show();
  }
  function saveColumns() {
    state.columns.forEach(
      (c) => (c.enabled = c.required || state.draftColumns.has(c.key)),
    );
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(enabledColumns().map((c) => c.key)),
    );
    modal("columns-modal").hide();
    render();
    window.BevatelToast.success("Column preferences saved");
  }
  let profileVersion = 0;
  async function showContactDetails(id) {
    const version = ++profileVersion;
    const root = $("contact-details-content");
    root.innerHTML =
      '<div class="placeholder-glow"><span class="placeholder col-12"></span><span class="placeholder col-8"></span></div>';
    modal("contact-details-modal").show();
    try {
      const result = await window.apiRequest(
        `${API_URL}/${encodeURIComponent(id)}`,
      );
      if (version !== profileVersion) return;
      const c = normalizeContact(result.data);
      const esc = escapeHtml;
      const fields = [
        ["displayName", "Name"],
        ["email", "Email"],
        ["phone", "Phone"],
        ["company", "Company"],
        ["bio", "Bio"],
      ];
      root.innerHTML = `<h5>${esc(c.name)}</h5><p class="text-muted">${esc(c.status)} · ${esc(c.socialProfiles.join(", "))}</p>
      <div class="d-flex flex-wrap gap-2 mb-3">${["overview", "statistics", "conversations", "calls", "labels", "notes", "engagement", "activities"].map((k) => `<button class="btn btn-outline-secondary btn-sm" data-crm-tab="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</div><div data-crm-panel></div>`;
      const actions = document.createElement("div");
      actions.className = "d-flex gap-2 flex-wrap mb-3";
      root.prepend(actions);
      if (state.capabilities.update) {
        const merge = document.createElement("button");
        merge.type = "button";
        merge.className = "btn btn-sm btn-outline-secondary";
        merge.textContent = "Merge duplicate";
        actions.append(merge);
        merge.onclick = () => {
          modal("contact-details-modal").hide();
          actionDialog(
            "Merge duplicate into this contact",
            '<p>The source contact will be removed after moving its history. The current contact is retained. Contacts with campaign history or conflicting phone/email cannot be merged.</p><label class="form-label">Source contact UUID</label><input name="sourceId" class="form-control" required><label class="d-block mt-3"><input type="checkbox" required> Confirm permanent merge</label>',
            async (form, _out, m) => {
              await window.apiRequest(`${API_URL}/merge`, {
                method: "POST",
                body: JSON.stringify({
                  sourceId: form.elements.sourceId.value.trim(),
                  targetId: id,
                }),
              });
              m.hide();
              window.BevatelToast.success("Contacts merged");
              await loadContacts();
            },
          );
        };
      }

      window
        .apiRequest(`${API_URL}/${id}/actions`, { showErrors: false })
        .then(({ data }) => {
          if (version !== profileVersion) return;
          const phone = c.phone.trim();
          if (!/^\+?[0-9]{8,15}$/.test(phone)) return;
          function add(label, handler) {
            const b = document.createElement("button");
            b.type = "button";
            b.className = "btn btn-sm btn-outline-primary";
            b.textContent = label;
            b.onclick = handler;
            actions.append(b);
          }
          if (data.call)
            add("Call", () => {
              try {
                const host = window.parent.__bevatelPersistentShell
                  ? window.parent
                  : window;
                const phonePanel = host.document.getElementById(
                  "bv-global-phone-panel",
                );
                const input = host.document
                  .getElementById("bv-phone-frame")
                  ?.contentDocument?.getElementById("sip-number");
                if (!phonePanel || !input || input.disabled)
                  throw new Error("Open and register your softphone first.");
                phonePanel.hidden = false;
                phonePanel.classList.remove("bv-collapsed");
                input.value = phone;
                input.dispatchEvent(new Event("input", { bubbles: true }));
                modal("contact-details-modal").hide();
                input.focus();
              } catch (err) {
                reportError(err);
              }
            });
          if (data.message && data.accounts.length)
            add("Start WhatsApp conversation", () => {
              const details = $("contact-details-modal");
              details.addEventListener(
                "hidden.bs.modal",
                () => {
                  actionDialog(
                    "Start WhatsApp conversation",
                    `<p>${esc(phone)}</p><label class="form-label">Account</label><select name="channelAccountId" class="form-select" required>${data.accounts.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join("")}</select><label class="form-label mt-2">Mode</label><select name="mode" class="form-select"><option>TEMPLATE</option><option>TEXT</option></select><label class="form-label mt-2">Approved template name</label><input name="templateName" class="form-control" maxlength="512"><label class="form-label mt-2">Template language</label><input name="templateLanguage" class="form-control" value="en_US" maxlength="20"><label class="form-label mt-2">Text (within 24-hour window only)</label><textarea name="body" class="form-control" maxlength="4096"></textarea>`,
                    async (form, _out, m) => {
                      const payload = Object.fromEntries(new FormData(form));
                      payload.phone = phone;
                      payload.displayName = c.name;
                      if (payload.mode === "TEMPLATE") {
                        if (!payload.templateName.trim())
                          throw new Error("Template name required");
                        delete payload.body;
                      } else {
                        if (!payload.body.trim())
                          throw new Error("Message required");
                        delete payload.templateName;
                      }
                      const r = await window.apiRequest(
                        "/api/whatsapp/start-conversation",
                        { method: "POST", body: JSON.stringify(payload) },
                      );
                      m.hide();
                      window.BevatelToast.success("Message accepted");
                      location.href =
                        "/admin/conversations?conversationId=" +
                        encodeURIComponent(r.data.conversation.id);
                    },
                  );
                },
                { once: true },
              );
              modal("contact-details-modal").hide();
            });
        })
        .catch(reportError);
      const panel = root.querySelector("[data-crm-panel]");
      let tabVersion = 0;
      async function tab(kind, page = 1) {
        const t = ++tabVersion;
        if (kind === "engagement") {
          panel.textContent = "Loading…";
          try {
            const r = await window.apiRequest(`${API_URL}/${id}/engagement`);
            if (t !== tabVersion || version !== profileVersion) return;
            panel.innerHTML = `<p>Marketing consent: <strong>${esc(r.data.marketingConsent)}</strong></p><p class="small text-muted">Campaigns require explicit opt-in; consent is checked again before sending.</p>`;
            if (state.capabilities.update) {
              const form = document.createElement("form");
              form.innerHTML =
                '<label class="form-label">Consent</label><select name="status" class="form-select"><option>UNKNOWN</option><option>OPTED_IN</option><option>OPTED_OUT</option></select><label class="form-label mt-2">Evidence / reason</label><textarea name="reason" required maxlength="500" class="form-control"></textarea><button class="btn btn-primary mt-2">Save consent</button>';
              form.elements.status.value = r.data.marketingConsent;
              panel.append(form);
              form.onsubmit = async (e) => {
                e.preventDefault();
                const b = e.submitter;
                b.disabled = true;
                try {
                  await window.apiRequest(`${API_URL}/${id}/engagement`, {
                    method: "PUT",
                    body: JSON.stringify(
                      Object.fromEntries(new FormData(form)),
                    ),
                  });
                  await tab(kind);
                } catch (err) {
                  reportError(err);
                } finally {
                  b.disabled = false;
                }
              };
            }
          } catch (err) {
            if (t === tabVersion) panel.textContent = err.message;
          }
          return;
        }
        if (kind === "overview") {
          panel.innerHTML = `<form data-crm-edit>${fields.map(([key, label]) => `<label class="form-label mt-2">${label}</label><input class="form-control" name="${key}" value="${esc(c[key] ?? "")}" ${key === "displayName" ? 'required maxlength="150"' : ""} ${key === "email" ? 'type="email"' : ""} ${state.capabilities.update ? "" : "readonly"}>`).join("")}${state.capabilities.update ? '<button class="btn btn-primary mt-3" type="submit">Save changes</button>' : ""}</form>${state.capabilities.update ? `<div class="border-top mt-3 pt-3"><label class="form-label">Contact status</label><select class="form-select" data-crm-status>${(state.capabilities.block ? ["ACTIVE", "ARCHIVED", "BLOCKED"] : ["ACTIVE", "ARCHIVED"]).map((x) => `<option ${x === c.status ? "selected" : ""}>${x}</option>`).join("")}</select><button class="btn btn-outline-secondary mt-2" data-crm-save-status>Apply status</button></div>` : ""}`;
          panel.querySelector("form").onsubmit = async (e) => {
            e.preventDefault();
            if (!state.capabilities.update) return;
            const btn = e.target.querySelector("button");
            btn.disabled = true;
            try {
              const data = Object.fromEntries(new FormData(e.target));
              for (const k of Object.keys(data))
                if (k !== "displayName" && !data[k].trim()) data[k] = null;
              await window.apiRequest(`${API_URL}/${id}`, {
                method: "PATCH",
                body: JSON.stringify(data),
              });
              window.BevatelToast.success("Contact updated");
              await loadContacts();
              await showContactDetails(id);
            } catch (err) {
              reportError(err);
            } finally {
              btn.disabled = false;
            }
          };
          const statusBtn = panel.querySelector("[data-crm-save-status]");
          if (statusBtn)
            statusBtn.onclick = async () => {
              statusBtn.disabled = true;
              try {
                await window.apiRequest(`${API_URL}/${id}/status`, {
                  method: "POST",
                  body: JSON.stringify({
                    status: panel.querySelector("[data-crm-status]").value,
                  }),
                });
                window.BevatelToast.success("Status updated");
                await loadContacts();
                await showContactDetails(id);
              } catch (err) {
                reportError(err);
              } finally {
                statusBtn.disabled = false;
              }
            };
          return;
        }
        panel.innerHTML =
          '<div class="placeholder-glow"><span class="placeholder col-12"></span><span class="placeholder col-6"></span></div>';
        try {
          const r = await window.apiRequest(
            `${API_URL}/${id}/${["notes", "activities"].includes(kind) ? kind : "history/" + kind}?page=${page}&perPage=10`,
            { showErrors: false },
          );
          if (t !== tabVersion || version !== profileVersion) return;
          if (kind === "statistics") {
            panel.innerHTML = Object.entries(r.data)
              .map(
                ([k, v]) =>
                  `<div class="contact-detail-row"><span>${esc(k)}</span><strong>${esc(v ?? "Not permitted")}</strong></div>`,
              )
              .join("");
            return;
          }
          panel.innerHTML =
            (r.data.length
              ? r.data
                  .map(
                    (x) =>
                      `<div class="border-bottom py-2">${kind === "activities" ? `<strong>${esc(x.kind)}</strong><div>${esc(x.detail)}</div><small>${esc(x.actorId)}</small>` : kind === "notes" ? `<div style="white-space:pre-wrap">${esc(x.body)}</div>${x.canEdit ? `<button class="btn btn-sm btn-light" data-note-edit="${esc(x.id)}">Edit note</button>` : ""}` : kind === "labels" ? esc(x.label.name) : kind === "calls" ? `${esc(x.direction)} · ${esc(x.status)} · ${esc(x.caller)} → ${esc(x.callee)} · ${esc(x.talkSeconds ?? 0)}s` : `${esc(x.channel)} · ${esc(x.status)} · ${esc(x.subject ?? "")} <a href="/admin/conversations?conversationId=${encodeURIComponent(x.id)}">Open</a>`}${x.createdAt ? `<div class="small text-muted">${esc(new Date(x.createdAt).toLocaleString())}</div>` : ""}</div>`,
                  )
                  .join("")
              : '<p class="text-muted">No records</p>') +
            `<div class="d-flex gap-2 mt-3"><button class="btn btn-light" data-prev ${page <= 1 ? "disabled" : ""}>Previous</button><span class="align-self-center">${page} / ${Math.max(1, Math.ceil(r.pagination.total / 10))}</span><button class="btn btn-light" data-next ${page * 10 >= r.pagination.total ? "disabled" : ""}>Next</button></div>`;
          panel.querySelector("[data-prev]").onclick = () =>
            tab(kind, page - 1);
          panel.querySelector("[data-next]").onclick = () =>
            tab(kind, page + 1);
          if (kind === "notes" && state.capabilities.update) {
            const form = document.createElement("form");
            form.className = "mt-3";
            form.innerHTML =
              '<label class="form-label">Internal note</label><textarea class="form-control" name="body" required maxlength="5000" rows="3"></textarea><button class="btn btn-primary mt-2">Save note</button> <button type="button" class="btn btn-light mt-2" data-cancel>New note</button>';
            panel.append(form);
            let editing = "";
            panel.querySelectorAll("[data-note-edit]").forEach(
              (b) =>
                (b.onclick = () => {
                  editing = b.dataset.noteEdit;
                  form.elements.body.value = r.data.find(
                    (x) => x.id === editing,
                  ).body;
                  form.elements.body.focus();
                }),
            );
            form.querySelector("[data-cancel]").onclick = () => {
              editing = "";
              form.reset();
            };
            form.onsubmit = async (e) => {
              e.preventDefault();
              const b = e.submitter;
              b.disabled = true;
              try {
                await window.apiRequest(
                  `${API_URL}/${id}/notes${editing ? "/" + encodeURIComponent(editing) : ""}`,
                  {
                    method: editing ? "PATCH" : "POST",
                    body: JSON.stringify({ body: form.elements.body.value }),
                  },
                );
                await tab("notes", 1);
              } catch (err) {
                reportError(err);
              } finally {
                b.disabled = false;
              }
            };
          } else if (kind === "notes") {
            panel
              .querySelectorAll("[data-note-edit]")
              .forEach((b) => b.remove());
          }
          if (kind === "labels" && state.capabilities.manageLabels) {
            const form = document.createElement("form");
            form.className = "mt-3";
            form.innerHTML =
              '<label class="form-label">Label</label><select class="form-select" name="labelId" required><option value="">Select label</option></select><button class="btn btn-outline-primary mt-2" name="assign" value="true">Assign</button> <button class="btn btn-outline-secondary mt-2" name="assign" value="false">Remove</button>';
            panel.append(form);
            window
              .apiRequest("/api/labels", { showErrors: false })
              .then((result) => {
                for (const l of result.data) {
                  const opt = document.createElement("option");
                  opt.value = l.id;
                  opt.textContent = l.name;
                  form.elements.labelId.append(opt);
                }
              })
              .catch(reportError);
            form.onsubmit = async (e) => {
              e.preventDefault();
              const btn = e.submitter;
              btn.disabled = true;
              try {
                await window.apiRequest(
                  `${API_URL}/${id}/labels/${encodeURIComponent(form.elements.labelId.value.trim())}`,
                  {
                    method: "PUT",
                    body: JSON.stringify({ assigned: btn.value === "true" }),
                  },
                );
                await tab(kind, page);
              } catch (err) {
                reportError(err);
              } finally {
                btn.disabled = false;
              }
            };
          }
        } catch (err) {
          if (t === tabVersion && version === profileVersion)
            panel.textContent =
              err.status === 403 ? "Permission denied" : err.message;
        }
      }
      root
        .querySelectorAll("[data-crm-tab]")
        .forEach((b) => (b.onclick = () => tab(b.dataset.crmTab)));
      tab("overview");
    } catch (err) {
      if (version === profileVersion) root.textContent = err.message;
      reportError(err);
    }
  }
  function actionDialog(title, content, submit) {
    const el = document.createElement("div");
    el.className = "modal fade";
    el.tabIndex = -1;
    el.innerHTML = `<div class="modal-dialog"><form class="modal-content"><div class="modal-header"><h5 class="modal-title">${title}</h5><button type="button" class="btn-close" data-bs-dismiss="modal"></button></div><div class="modal-body">${content}<pre class="small mt-3" style="white-space:pre-wrap" data-result></pre></div><div class="modal-footer"><button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Close</button><button class="btn btn-primary" type="submit">Apply</button></div></form></div>`;
    document.body.append(el);
    const m = bootstrap.Modal.getOrCreateInstance(el);
    el.addEventListener(
      "hidden.bs.modal",
      () => {
        m.dispose();
        el.remove();
      },
      { once: true },
    );
    el.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      const btn = e.submitter;
      btn.disabled = true;
      try {
        await submit(e.target, el.querySelector("[data-result]"), m);
      } catch (err) {
        reportError(err);
      } finally {
        btn.disabled = false;
      }
    };
    m.show();
    return el;
  }
  let segmentPage = 1;
  function selectSegment(id) {
    state.segmentId = id;
    state.currentPage = 1;
    state.totalKnown = false;
    loadContacts();
    loadSegments();
  }
  async function loadSegments() {
    try {
      const r = await window.apiRequest(
        `${API_URL}/segments?page=${segmentPage}&perPage=10`,
      );
      const root = $("tags-container");
      root.querySelectorAll("[data-segment-ui]").forEach((e) => e.remove());
      root
        .querySelector("[data-tag]")
        .classList.toggle("active", !state.segmentId);
      for (const item of r.data) {
        const row = document.createElement("div");
        row.dataset.segmentUi = "1";
        row.className = "d-flex gap-1";
        const b = document.createElement("button");
        b.className =
          "contact-tag flex-grow-1" +
          (state.segmentId === item.id ? " active" : "");
        b.textContent = item.name;
        b.onclick = () => selectSegment(item.id);
        row.append(b);
        if (state.capabilities.update) {
          const edit = document.createElement("button");
          edit.className = "btn btn-sm btn-light";
          edit.textContent = "⋯";
          edit.title = "Edit segment";
          edit.onclick = () => segmentEditor(item);
          row.append(edit);
        }
        root.append(row);
      }
      const nav = document.createElement("div");
      nav.dataset.segmentUi = "1";
      nav.className = "d-flex gap-1";
      for (const [label, delta, disabled] of [
        ["Previous", -1, segmentPage === 1],
        ["Next", 1, segmentPage * 10 >= r.pagination.total],
      ]) {
        const b = document.createElement("button");
        b.className = "btn btn-sm btn-light";
        b.textContent = label;
        b.disabled = disabled;
        b.onclick = () => {
          segmentPage += delta;
          loadSegments();
        };
        nav.append(b);
      }
      root.append(nav);
    } catch (e) {
      reportError(e);
    }
  }
  function segmentEditor(item) {
    if (!state.capabilities.update) return;
    const dialog = actionDialog(
      item ? "Edit segment" : "Add segment",
      `<label class="form-label">Name</label><input name="name" class="form-control" required maxlength="100" value="${escapeHtml(item?.name || "")}"><label class="form-label mt-2">Match</label><select name="mode" class="form-select"><option>AND</option><option ${item?.rules.mode === "OR" ? "selected" : ""}>OR</option></select><div data-rules></div><button type="button" class="btn btn-light mt-2" data-add-rule>Add condition</button>${item ? '<label class="d-block mt-3"><input type="checkbox" name="remove"> Delete this segment</label>' : ""}`,
      async (form, _out, m) => {
        if (item && form.elements.remove.checked) {
          await window.apiRequest(`${API_URL}/segments/${item.id}`, {
            method: "DELETE",
          });
          if (state.segmentId === item.id) selectSegment("");
        } else {
          const conditions = [...form.querySelectorAll("[data-rule]")].map(
            (row) => ({
              field: row.querySelector("select").value,
              value: row.querySelector("input").value,
            }),
          );
          await window.apiRequest(
            `${API_URL}/segments${item ? "/" + item.id : ""}`,
            {
              method: item ? "PATCH" : "POST",
              body: JSON.stringify({
                name: form.elements.name.value,
                rules: { mode: form.elements.mode.value, conditions },
              }),
            },
          );
        }
        m.hide();
        segmentPage = 1;
        await loadSegments();
        await loadContacts();
      },
    );
    const form = dialog.querySelector("form");
    if (!form) return;
    const root = form.querySelector("[data-rules]");
    if (!root) return;
    function add(c = { field: "status", value: "ACTIVE" }) {
      if (root.children.length >= 10) return;
      const row = document.createElement("div");
      row.dataset.rule = "1";
      row.className = "d-flex gap-2 mt-2";
      row.innerHTML = `<select class="form-select" aria-label="Field">${["status", "displayName", "company", "phone", "email", "channel"].map((f) => `<option ${f === c.field ? "selected" : ""}>${f}</option>`).join("")}</select><input class="form-control" aria-label="Value" required maxlength="150" value="${escapeHtml(c.value)}"><button type="button" class="btn btn-light" aria-label="Remove condition">×</button>`;
      row.querySelector("button").onclick = () => {
        if (root.children.length > 1) row.remove();
      };
      root.append(row);
    }
    for (const c of item?.rules.conditions || [
      { field: "status", value: "ACTIVE" },
    ])
      add(c);
    form.querySelector("[data-add-rule]").onclick = () => add();
  }
  function exportContacts() {
    actionDialog(
      "Export contacts",
      '<label class="form-label">Scope</label><select name="scope" class="form-select"><option value="filtered">All matching filters</option><option value="selected">Selected contacts</option></select>',
      async (form, _out, m) => {
        if (state.segmentId && form.elements.scope.value !== "selected")
          throw new Error(
            "Select contacts or return to All Contacts before exporting",
          );
        const selected = form.elements.scope.value === "selected";
        if (selected && !state.selectedIds.size)
          throw new Error("Select contacts first");
        const body = selected
          ? { contactIds: [...state.selectedIds] }
          : {
              search: state.search || undefined,
              status: state.status || undefined,
            };
        const blob = await window.apiRequest(`${API_URL}/export-csv`, {
          method: "POST",
          body: JSON.stringify(body),
          responseType: "blob",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "contacts.csv";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        m.hide();
      },
    );
  }
  function parseCsv(text) {
    const rows = [];
    let row = [],
      field = "",
      quoted = false;
    text = text.replace(/^\uFEFF/, "");
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (quoted && text[i + 1] === '"') {
          field += '"';
          i++;
        } else if (quoted || !field) quoted = !quoted;
        else throw new Error("Invalid CSV quote");
      } else if (!quoted && (c === "," || c === "\n" || c === "\r")) {
        row.push(field);
        field = "";
        if (c !== ",") {
          if (c === "\r" && text[i + 1] === "\n") i++;
          if (row.some((x) => x.trim())) rows.push(row);
          row = [];
        }
      } else field += c;
    }
    if (quoted) throw new Error("Unclosed CSV quote");
    row.push(field);
    if (row.some((x) => x.trim())) rows.push(row);
    return rows;
  }
  function importContacts() {
    let rows = null;
    actionDialog(
      "Advanced import",
      '<p>CSV, maximum 2,000 rows. Select column mapping after reading the file.</p><input class="form-control" name="file" type="file" accept=".csv" required><div data-map></div>',
      async (form, out, m) => {
        if (!rows) {
          const file = form.elements.file.files[0];
          if (!file || file.size > 1000000) throw new Error("Maximum 1 MB");
          const [header, ...data] = parseCsv(await file.text());
          if (
            !header ||
            !data.length ||
            data.length > 2000 ||
            data.some((r) => r.length !== header.length)
          )
            throw new Error("Invalid CSV");
          rows = data;
          for (const key of ["displayName", "phone", "email", "company"]) {
            const label = document.createElement("label");
            label.className = "form-label d-block mt-2";
            label.textContent = key;
            const select = document.createElement("select");
            select.className = "form-select";
            select.name = key;
            select.add(new Option("Ignore", "-1"));
            header.forEach((h, i) => select.add(new Option(h, String(i))));
            select.value = String(header.indexOf(key));
            label.append(select);
            form.querySelector("[data-map]").append(label);
          }
          form.elements.file.disabled = true;
          out.textContent = "Choose mapping, then Apply again";
          return;
        }
        const mapped = rows.map((r) =>
          Object.fromEntries(
            ["displayName", "phone", "email", "company"].map((k) => [
              k,
              r[Number(form.elements[k].value)]?.trim() || null,
            ]),
          ),
        );
        await window.apiRequest(`${API_URL}/imports`, {
          method: "POST",
          body: JSON.stringify({ rows: mapped }),
        });
        m.hide();
        window.BevatelToast.success("Import queued");
      },
    );
  }
  function importHistory() {
    let page = 1;
    const el = actionDialog(
      "Import history",
      '<div data-history></div><button type="button" class="btn btn-light" data-prev>Previous</button> <button type="button" class="btn btn-light" data-next>Next</button>',
      async () => refresh(),
    );
    async function refresh() {
      const r = await window.apiRequest(
        `${API_URL}/imports?page=${page}&perPage=10`,
      );
      const root = el.querySelector("[data-history]");
      root.replaceChildren();
      for (const job of r.data) {
        const line = document.createElement("div");
        line.className = "border-bottom py-2";
        line.textContent = `${job.status}: ${job.processed}/${job.total} • Created ${job.created}`;
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm btn-light ms-2";
        b.textContent = "Errors";
        b.onclick = async () => {
          try {
            const blob = await window.apiRequest(
              `${API_URL}/imports/${job.id}/errors`,
              { responseType: "blob" },
            );
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "import-errors.csv";
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          } catch (e) {
            reportError(e);
          }
        };
        line.append(b);
        root.append(line);
      }
      el.querySelector("[data-prev]").disabled = page === 1;
      el.querySelector("[data-next]").disabled =
        page * 10 >= r.pagination.total;
    }
    el.querySelector("[data-prev]").onclick = () => {
      page--;
      refresh().catch(reportError);
    };
    el.querySelector("[data-next]").onclick = () => {
      page++;
      refresh().catch(reportError);
    };
    refresh().catch(reportError);
    const timer = setInterval(() => refresh().catch(reportError), 5000);
    el.addEventListener("hidden.bs.modal", () => clearInterval(timer), {
      once: true,
    });
  }
  function bulkStatus() {
    actionDialog(
      "Update selected contacts",
      '<p>Apply status to selected contacts.</p><select class="form-select" name="status"><option value="ARCHIVED">Archive</option><option value="ACTIVE">Restore</option></select>',
      async (form, _out, m) => {
        const r = await window.apiRequest(`${API_URL}/bulk-status`, {
          method: "POST",
          body: JSON.stringify({
            contactIds: [...state.selectedIds],
            status: form.elements.status.value,
          }),
        });
        window.BevatelToast.success(`${r.data.updated} contacts updated`);
        m.hide();
        await loadContacts();
      },
    );
  }

  async function createContact(event) {
    event.preventDefault();
    const btn = $("save-new-contact");
    if (btn.disabled) return;
    const displayName = $("new-contact-name").value.trim();
    const email = $("new-contact-email").value.trim();
    const phone = $("new-contact-phone").value.trim();
    if (!displayName) {
      window.BevatelToast.warning("Name is required");
      return;
    }
    if (displayName.length > 150 || phone.length > 50) {
      window.BevatelToast.warning(
        "Name must be at most 150 characters and phone at most 50 characters",
      );
      return;
    }
    btn.disabled = true;
    try {
      await window.apiRequest(API_URL, {
        method: "POST",
        body: JSON.stringify({
          displayName,
          ...(email ? { email } : {}),
          ...(phone ? { phone } : {}),
        }),
      });
      modal("new-contact-modal").hide();
      $("new-contact-form").reset();
      state.search = "";
      $("contact-search").value = "";
      state.currentPage = 1;
      await loadContacts();
      window.BevatelToast.success("Contact created successfully");
    } catch (error) {
      reportError(error);
    } finally {
      btn.disabled = false;
    }
  }

  function initializeEvents() {
    $("contact-search").addEventListener("input", (e) => {
      state.search = e.target.value.slice(0, 255);
      state.currentPage = 1;
      activeRequest?.abort();
      clearTimeout(searchTimer);
      state.loading = true;
      state.contacts = [];
      state.selectedIds.clear();
      $("previous-page").disabled = true;
      $("page-links")
        .querySelectorAll("button")
        .forEach((button) => (button.disabled = true));
      $("next-page").disabled = true;
      $("contacts-table-body").innerHTML =
        `<tr><td colspan="${enabledColumns().length + 1}" class="empty-table-cell">Searching...</td></tr>`;
      searchTimer = setTimeout(() => loadContacts(), 400);
    });
    $("contacts-table-head").addEventListener("change", (e) => {
      if (e.target.id === "header-checkbox") togglePage(e.target.checked);
    });
    $("contacts-table-body").addEventListener("change", (e) => {
      const el = e.target;
      if (!el.matches(".contact-checkbox")) return;
      el.checked
        ? state.selectedIds.add(el.dataset.contactId)
        : state.selectedIds.delete(el.dataset.contactId);
      render();
    });
    $("contacts-table-body").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-view-contact]");
      if (btn) showContactDetails(btn.dataset.viewContact);
    });
    $("select-all-button").addEventListener("click", selectAllContacts);
    $("previous-page").addEventListener("click", () => {
      if (state.currentPage > 1) {
        state.currentPage--;
        loadContacts();
      }
    });
    $("next-page").addEventListener("click", () => {
      if (state.currentPage < getTotalPages()) {
        state.currentPage++;
        loadContacts();
      }
    });
    $("page-links").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-page]");
      if (!button || state.loading || button.disabled) return;
      const page = Number(button.dataset.page);
      if (page === state.currentPage || page < 1 || page > getTotalPages())
        return;
      state.currentPage = page;
      loadContacts();
    });
    $("page-size").addEventListener("change", (e) => {
      state.pageSize = Math.min(100, Math.max(1, Number(e.target.value) || 25));
      state.currentPage = 1;
      loadContacts();
    });
    $("customize-columns-button").addEventListener("click", openColumnsModal);
    $("columns-list").addEventListener("change", (e) => {
      const el = e.target;
      if (!el.matches("[data-column]")) return;
      el.checked
        ? state.draftColumns.add(el.dataset.column)
        : state.draftColumns.delete(el.dataset.column);
      $("columns-count").textContent =
        `${state.draftColumns.size} / ${state.columns.length}`;
    });
    $("column-search").addEventListener("input", renderColumnsModal);
    $("save-columns-button").addEventListener("click", saveColumns);
    $("export-button").addEventListener("click", exportContacts);
    $("refresh-contacts").addEventListener("click", () => loadContacts(true));
    $("new-contact-button").addEventListener("click", () =>
      modal("new-contact-modal").show(),
    );
    $("new-contact-form").addEventListener("submit", createContact);

    $("filter-button").addEventListener("click", () =>
      modal("crm-filter-modal").show(),
    );
    $("crm-filter-form").addEventListener("submit", (e) => {
      e.preventDefault();
      state.status = $("crm-status-filter").value;
      state.sort = $("crm-sort-filter").value;
      state.currentPage = 1;
      modal("crm-filter-modal").hide();
      loadContacts();
    });
    $("import-button").addEventListener("click", importContacts);
    $("delete-selected-button").addEventListener("click", bulkStatus);
    $("add-segment-button").addEventListener("click", () => segmentEditor());
    $("tags-container").querySelector("[data-tag]").onclick = () =>
      selectSegment("");
    $("tags-toggle").addEventListener("click", () => {
      $("tags-container").classList.toggle("hidden");
      $("tags-arrow").classList.toggle("bi-chevron-up");
      $("tags-arrow").classList.toggle("bi-chevron-down");
    });
  }
  if (typeof window.apiRequest !== "function" || !window.BevatelToast) {
    console.error("Contacts requires shared api.js and toast.js");
    return;
  }
  loadSavedColumns();
  $("select-all-button").innerHTML =
    '<i class="bi bi-check2-square me-1"></i> Select page';
  $("export-button").title = "Export contacts";
  $("delete-selected-button").disabled = false;
  $("delete-selected-button").title = "Archive or restore selected contacts";
  initializeEvents();
  render();
  window
    .apiRequest(`${API_URL}/capabilities`, { showErrors: false })
    .then((r) => {
      state.capabilities = r.data;
      $("add-segment-button").disabled = !r.data.update;
      loadSegments();
      $("new-contact-button").disabled = !r.data.create;
      $("import-button").disabled = !r.data.importCreate;
      if (r.data.importView) {
        const b = document.createElement("button");
        b.className = "btn btn-outline-secondary";
        b.textContent = "Import history";
        b.onclick = importHistory;
        $("import-button").after(b);
      }
      render();
    })
    .catch(reportError);
  loadContacts();
})();
