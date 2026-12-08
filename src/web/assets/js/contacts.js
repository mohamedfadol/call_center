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
  async function requestContacts(query, signal) {
    if (Date.now() < retryUntil) {
      const error = new Error("Too many requests. Please try again shortly.");
      error.status = 429;
      throw error;
    }
    try {
      return await window.apiRequest(`${API_URL}?${query}`, {
        signal,
        cache: "no-store",
        showErrors: false,
      });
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
        sort: "newest",
      });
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
      if (!state.search.trim()) {
        state.total = state.matching;
        state.totalKnown = true;
      } else if (!state.totalKnown || showSuccess) {
        const count = await requestContacts(
          "page=1&perPage=1",
          controller.signal,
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
    $("delete-selected-button").classList.add("hidden");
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
  function showContactDetails(id) {
    const c = state.contacts.find((x) => x.id === id);
    if (!c) return;
    const rows = [
      ["Name", c.name],
      ["Email", c.email],
      ["Phone", c.phone],
      ["Company", c.company],
      ["City", c.city],
      ["Country", c.country],
      ["Status", c.status],
      ["Channels", c.socialProfiles.join(", ")],
      ["Created", c.createdAt ? new Date(c.createdAt).toLocaleString() : ""],
    ];
    $("contact-details-content").innerHTML =
      `<div class="d-flex align-items-center gap-3 mb-3"><div class="contact-avatar" style="width:56px;height:56px;flex-basis:56px;font-size:17px">${escapeHtml(initials(c.name))}</div><div><strong>${escapeHtml(c.name)}</strong><div class="text-muted small">Contact profile</div></div></div>` +
      rows
        .map(
          ([label, value]) =>
            `<div class="contact-detail-row"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value || "—")}</strong></div>`,
        )
        .join("");
    modal("contact-details-modal").show();
  }
  function exportContacts() {
    if (state.loading) return;
    const rows = [
      ["Name", "Email", "Phone", "Company", "City", "Country", "Status"],
      ...state.contacts.map((c) => [
        c.name,
        c.email,
        c.phone,
        c.company,
        c.city,
        c.country,
        c.status,
      ]),
    ];
    const csv =
      "\ufeff" +
      rows
        .map((r) =>
          r.map((v) => `"${String(v ?? "").replaceAll('"', '""')}"`).join(","),
        )
        .join("\r\n");
    const url = URL.createObjectURL(
      new Blob([csv], { type: "text/csv;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `bevatel-contacts-page-${state.currentPage}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    window.BevatelToast.success("Current page exported");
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
      $("contact-search").focus(),
    );
    $("import-button").addEventListener("click", () =>
      window.BevatelToast.warning(
        "Import requires a backend CSV import endpoint.",
      ),
    );
    $("add-segment-button").addEventListener("click", () =>
      window.BevatelToast.warning("Segments require a backend endpoint."),
    );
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
  $("export-button").title = "Export current page";
  $("delete-selected-button").disabled = true;
  $("delete-selected-button").title =
    "Delete is not supported by the Contacts API";
  initializeEvents();
  render();
  loadContacts();
})();
