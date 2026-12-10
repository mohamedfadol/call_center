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
    segmentId: "", status: "", sort: "newest", capabilities: {},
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
      return await window.apiRequest(`${API_URL}${segmentId ? `/segments/${encodeURIComponent(segmentId)}/contacts` : ""}?${query}`, {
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
          controller.signal, "",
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
    $("delete-selected-button").classList.toggle("hidden", !state.selectedIds.size || !state.capabilities.update);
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
    root.innerHTML = '<div class="placeholder-glow"><span class="placeholder col-12"></span><span class="placeholder col-8"></span></div>';
    modal("contact-details-modal").show();
    try {
      const result = await window.apiRequest(`${API_URL}/${encodeURIComponent(id)}`);
      if (version !== profileVersion) return;
      const c = normalizeContact(result.data);
      const esc = escapeHtml;
      const fields = [["displayName","Name"],["email","Email"],["phone","Phone"],["company","Company"],["bio","Bio"]];
      root.innerHTML = `<div class="ct-profile-hero"><div class="ct-profile-avatar">${esc(c.name.slice(0,2).toUpperCase())}</div><div><h3>${esc(c.name)}</h3><div>${esc(c.phone || c.email || 'No contact details')}</div><small>${esc(c.status)} · ${esc(c.socialProfiles.join(', '))}</small></div></div>
      <div class="d-flex flex-wrap gap-2 mb-3">${['overview','statistics','conversations','calls','labels','notes','engagement','activities',...(state.capabilities.reminders?['reminders']:[]),...(state.capabilities.customFieldsView?['custom fields']:[]),...(state.capabilities.ownershipView?['ownership']:[])].map(k=>`<button class="btn btn-outline-secondary btn-sm" data-crm-tab="${k}">${k[0].toUpperCase()+k.slice(1)}</button>`).join('')}</div><div data-crm-panel></div>`;
      const actions = document.createElement('div');
      actions.className='d-flex gap-2 flex-wrap mb-3';
      root.querySelector('.ct-profile-hero').after(actions);
      if(state.capabilities.update){
        const merge=document.createElement('button');merge.type='button';merge.className='btn btn-sm btn-outline-secondary';merge.textContent='Merge duplicate';actions.append(merge);
        merge.onclick=()=>{
          modal('contact-details-modal').hide();
          actionDialog('Merge duplicate into this contact', '<p>The source contact will be removed after moving its history. The current contact is retained. Contacts with campaign history or conflicting phone/email cannot be merged.</p><label class="form-label">Source contact UUID</label><input name="sourceId" class="form-control" required><label class="d-block mt-3"><input type="checkbox" required> Confirm permanent merge</label>',async(form,_out,m)=>{
            await window.apiRequest(`${API_URL}/merge`,{method:'POST',body:JSON.stringify({sourceId:form.elements.sourceId.value.trim(),targetId:id})});m.hide();window.BevatelToast.success('Contacts merged');await loadContacts();
          });
        };
      }

      window.apiRequest(`${API_URL}/${id}/actions`,{showErrors:false}).then(({data})=>{
        if(version!==profileVersion)return;
        const phone=c.phone.trim();
        if(!/^\+?[0-9]{8,15}$/.test(phone))return;
        function add(label,handler){const b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-outline-primary';b.textContent=label;b.onclick=handler;actions.append(b);}
        if(data.call)add('Call',async()=>{
          try {
            const host=window.parent.__bevatelPersistentShell?window.parent:window;
            if(host.BevatelIndependentPhone?.prepareNumber){
              await host.BevatelIndependentPhone.prepareNumber(phone);
              modal('contact-details-modal').hide();
              return;
            }
            const phonePanel=host.document.getElementById('bv-global-phone-panel');
            const input=host.document.getElementById('bv-phone-frame')?.contentDocument?.getElementById('sip-number');
            if(!phonePanel||!input||input.disabled)throw new Error('Open and register your softphone first.');
            phonePanel.hidden=false;phonePanel.classList.remove('bv-collapsed');
            input.value=phone;input.dispatchEvent(new input.ownerDocument.defaultView.Event('input',{bubbles:true}));
            modal('contact-details-modal').hide();input.focus();
          }catch(err){reportError(err);}
        });
        if(data.message&&data.accounts.length)add('Start WhatsApp conversation',()=>{
          const details=$('contact-details-modal');
          details.addEventListener('hidden.bs.modal',()=>{
            openContactWhatsApp(c, phone, data.accounts);
          },{once:true});modal('contact-details-modal').hide();
        });
      }).catch(reportError);
      const panel = root.querySelector('[data-crm-panel]');
      let tabVersion = 0;
      async function tab(kind,page=1) {
        const t = ++tabVersion;
        if(kind==='ownership') {
          panel.textContent='Loading…';
          try {
            const {data}=await window.apiRequest(`${API_URL}/${id}/ownership`);
            if(t!==tabVersion||version!==profileVersion)return;
            panel.innerHTML='<div class="row g-3"><label class="col-md-6">Owner<select data-owner class="form-select"></select></label><label class="col-md-6">Team<select data-team class="form-select"></select></label></div>';
            const owner=panel.querySelector('[data-owner]'),team=panel.querySelector('[data-team]');
            owner.add(new Option('Unassigned',''));team.add(new Option('No team',''));
            for(const u of data.users)owner.add(new Option(u.name,u.id));
            for(const g of data.teams)team.add(new Option(g.name,g.id));
            if(data.current?.ownerId&&!data.users.some(u=>u.id===data.current.ownerId))owner.add(new Option('Inactive owner',data.current.ownerId));
            if(data.current?.teamId&&!data.teams.some(g=>g.id===data.current.teamId))team.add(new Option('Inactive team',data.current.teamId));
            owner.value=data.current?.ownerId||'';team.value=data.current?.teamId||'';
            const writable=state.capabilities.ownershipAssign&&(!data.current?.ownerId&&!data.current?.teamId||state.capabilities.ownershipTransfer);
            owner.disabled=team.disabled=!writable;
            if(writable){const b=document.createElement('button');b.className='btn btn-primary mt-3';b.textContent='Save assignment';panel.append(b);b.onclick=async()=>{b.disabled=true;try{await window.apiRequest(`${API_URL}/${id}/ownership`,{method:'PUT',body:JSON.stringify({ownerId:owner.value||null,teamId:team.value||null,expectedUpdatedAt:data.current?.updatedAt||null})});window.BevatelToast.success('Assignment saved');await tab('ownership');}catch(e){reportError(e);}finally{b.disabled=false;}};}
          }catch(e){reportError(e);}
          return;
        }
        if(kind==='custom fields') {
          panel.textContent='Loading…';
          try {
            const r=await window.apiRequest(`${API_URL}/${id}/custom-fields`);
            if(t!==tabVersion||version!==profileVersion)return;
            panel.replaceChildren();const form=document.createElement('form');form.className='row g-3';panel.append(form);
            const writable=state.capabilities.customFieldsWrite;
            const controls=r.data.map(f=>{const wrap=document.createElement('div');wrap.className='col-md-6';const label=document.createElement('label');label.className='form-label d-block';label.textContent=f.label+(f.required?' *':'');wrap.append(label);let input;
              if(['SELECT','MULTISELECT','BOOLEAN'].includes(f.kind)){input=document.createElement('select');input.className='form-select';input.multiple=f.kind==='MULTISELECT';const opts=f.kind==='BOOLEAN'?['true','false']:f.options;if(!input.multiple)input.add(new Option('Not set',''));for(const v of opts)input.add(new Option(v,v));if(input.multiple){for(const o of input.options)o.selected=Array.isArray(f.value)&&f.value.includes(o.value);}else input.value=f.value===null?'':String(f.value);}
              else{input=document.createElement('input');input.className='form-control';input.type=({NUMBER:'number',DATE:'date'})[f.kind]||'text';if(f.kind==='NUMBER')input.step='any';input.maxLength=1000;input.value=f.value??'';}
              input.required=f.required;input.disabled=!writable;label.append(input);form.append(wrap);return {f,input};});
            if(!controls.length)panel.append(document.createTextNode('No custom fields configured.'));
            if(writable&&controls.length){const b=document.createElement('button');b.className='btn btn-primary';b.textContent='Save custom fields';form.append(b);form.onsubmit=async e=>{e.preventDefault();b.disabled=true;try{const values=controls.map(({f,input})=>({fieldId:f.id,value:input.multiple?[...input.selectedOptions].map(o=>o.value):input.value===''?null:f.kind==='NUMBER'?Number(input.value):f.kind==='BOOLEAN'?input.value==='true':input.value}));await window.apiRequest(`${API_URL}/${id}/custom-fields`,{method:'PUT',body:JSON.stringify({values})});window.BevatelToast.success('Custom fields saved');}catch(err){reportError(err);}finally{b.disabled=false;}};}
          }catch(err){reportError(err);panel.textContent='Unable to load custom fields';}return;
        }
        if(kind==='reminders') {
          panel.textContent='Loading…';
          try {
            const r=await window.apiRequest(`${API_URL}/${id}/reminders?page=${page}&perPage=10`);
            if(t!==tabVersion||version!==profileVersion)return;
            panel.innerHTML='<form data-reminder-form><label class="form-label">Follow-up note</label><textarea name="note" class="form-control" maxlength="1000" required></textarea><label class="form-label mt-2">Due date (local time)</label><input type="datetime-local" name="dueAt" class="form-control" required><button class="btn btn-primary mt-2">Schedule reminder</button></form><div data-reminder-list class="mt-3"></div>';
            const form=panel.querySelector('form');form.onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await window.apiRequest(`${API_URL}/${id}/reminders`,{method:'POST',body:JSON.stringify({note:form.elements.note.value,dueAt:new Date(form.elements.dueAt.value).toISOString()})});await tab(kind);}catch(err){reportError(err);}finally{b.disabled=false;}};
            const list=panel.querySelector('[data-reminder-list]');
            for(const item of r.data){const line=document.createElement('div');line.className='border-bottom py-2';line.textContent=`${item.note} • ${new Date(item.dueAt).toLocaleString()} • ${item.completedAt?'Completed':item.notifiedAt?'Notified':'Scheduled'}`;if(!item.completedAt){const b=document.createElement('button');b.className='btn btn-sm btn-outline-success ms-2';b.textContent='Complete';b.onclick=async()=>{b.disabled=true;try{await window.apiRequest(`${API_URL}/${id}/reminders/${item.id}`,{method:'PATCH'});await tab(kind,page);}catch(err){reportError(err);b.disabled=false;}};line.append(b);}list.append(line);}
            for(const [label,delta,disabled] of [['Previous',-1,page===1],['Next',1,page*10>=r.pagination.total]]){const b=document.createElement('button');b.className='btn btn-sm btn-light mt-2';b.textContent=label;b.disabled=disabled;b.onclick=()=>tab(kind,page+delta);list.append(b);}
          }catch(err){if(t===tabVersion)panel.textContent=err.message;}return;
        }
        if(kind==='engagement') {
          panel.textContent='Loading…';
          try {const r=await window.apiRequest(`${API_URL}/${id}/engagement`);if(t!==tabVersion||version!==profileVersion)return;
          panel.innerHTML=`<p>Marketing consent: <strong>${esc(r.data.marketingConsent)}</strong></p><p class="small text-muted">Campaigns require explicit opt-in; consent is checked again before sending.</p>`;
          if(state.capabilities.update){const form=document.createElement('form');form.innerHTML='<label class="form-label">Consent</label><select name="status" class="form-select"><option>UNKNOWN</option><option>OPTED_IN</option><option>OPTED_OUT</option></select><label class="form-label mt-2">Evidence / reason</label><textarea name="reason" required maxlength="500" class="form-control"></textarea><button class="btn btn-primary mt-2">Save consent</button>';form.elements.status.value=r.data.marketingConsent;panel.append(form);form.onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await window.apiRequest(`${API_URL}/${id}/engagement`,{method:'PUT',body:JSON.stringify(Object.fromEntries(new FormData(form)))});await tab(kind);}catch(err){reportError(err);}finally{b.disabled=false;}};}
          }catch(err){if(t===tabVersion)panel.textContent=err.message;}return;
        }
        if(kind==='overview') {
          panel.innerHTML = `<form data-crm-edit class="ct-profile-edit">${fields.map(([key,label])=>`<label class="ct-profile-field"><span class="form-label">${label}</span><input class="form-control" name="${key}" value="${esc(c[key]??'')}" ${key==='displayName'?'required maxlength="150"':''} ${key==='email'?'type="email"':''} ${state.capabilities.update?'':'readonly'}></label>`).join('')}${state.capabilities.update?'<button class="btn btn-primary mt-3" type="submit">Save changes</button>':''}</form>${(state.capabilities.update||state.capabilities.block)?`<div class="border-top mt-3 pt-3"><label class="form-label">Contact status</label><select class="form-select" data-crm-status>${(state.capabilities.block?['ACTIVE','ARCHIVED','BLOCKED']:['ACTIVE','ARCHIVED']).map(x=>`<option ${x===c.status?'selected':''}>${x}</option>`).join('')}</select><button class="btn btn-outline-secondary mt-2" data-crm-save-status>Apply status</button></div>`:''}`;
          panel.querySelector('form').onsubmit=async e=>{e.preventDefault();if(!state.capabilities.update)return;const btn=e.target.querySelector('button');btn.disabled=true;try{const data=Object.fromEntries(new FormData(e.target));for(const k of Object.keys(data))if(k!=='displayName'&&!data[k].trim())data[k]=null;await window.apiRequest(`${API_URL}/${id}`,{method:'PATCH',body:JSON.stringify(data)});window.BevatelToast.success('Contact updated');await loadContacts();await showContactDetails(id);}catch(err){reportError(err);}finally{btn.disabled=false;}};
          const statusBtn=panel.querySelector('[data-crm-save-status]');if(statusBtn)statusBtn.onclick=async()=>{statusBtn.disabled=true;try{await window.apiRequest(`${API_URL}/${id}/status`,{method:'POST',body:JSON.stringify({status:panel.querySelector('[data-crm-status]').value})});window.BevatelToast.success('Status updated');await loadContacts();await showContactDetails(id);}catch(err){reportError(err);}finally{statusBtn.disabled=false;}};
          return;
        }
        panel.innerHTML='<div class="placeholder-glow"><span class="placeholder col-12"></span><span class="placeholder col-6"></span></div>';
        try {
          const r=await window.apiRequest(`${API_URL}/${id}/${['notes','activities'].includes(kind)?kind:'history/'+kind}?page=${page}&perPage=10`,{showErrors:false});if(t!==tabVersion||version!==profileVersion)return;
          if(kind==='statistics'){panel.innerHTML=Object.entries(r.data).map(([k,v])=>`<div class="contact-detail-row"><span>${esc(k)}</span><strong>${esc(v??'Not permitted')}</strong></div>`).join('');return;}
          panel.innerHTML=(r.data.length?r.data.map(x=>`<div class="border-bottom py-2">${kind==='activities'?`<strong>${esc(x.kind)}</strong><div>${esc(x.detail)}</div><small>${esc(x.actorId)}</small>`:kind==='notes'?`<div style="white-space:pre-wrap">${esc(x.body)}</div>${x.canEdit?`<button class="btn btn-sm btn-light" data-note-edit="${esc(x.id)}">Edit note</button>`:''}`:kind==='labels'?esc(x.label.name):kind==='calls'?`${esc(x.direction)} · ${esc(x.status)} · ${esc(x.caller)} → ${esc(x.callee)} · ${esc(x.talkSeconds??0)}s`:`${esc(x.channel)} · ${esc(x.status)} · ${esc(x.subject??'')} <a href="/admin/conversations?conversationId=${encodeURIComponent(x.id)}">Open</a>`}${x.createdAt?`<div class="small text-muted">${esc(new Date(x.createdAt).toLocaleString())}</div>`:''}</div>`).join(''):'<p class="text-muted">No records</p>')+`<div class="d-flex gap-2 mt-3"><button class="btn btn-light" data-prev ${page<=1?'disabled':''}>Previous</button><span class="align-self-center">${page} / ${Math.max(1,Math.ceil(r.pagination.total/10))}</span><button class="btn btn-light" data-next ${page*10>=r.pagination.total?'disabled':''}>Next</button></div>`;
          panel.querySelector('[data-prev]').onclick=()=>tab(kind,page-1);panel.querySelector('[data-next]').onclick=()=>tab(kind,page+1);
          if(kind==='notes'&&state.capabilities.update){
            const form=document.createElement('form');form.className='mt-3';form.innerHTML='<label class="form-label">Internal note</label><textarea class="form-control" name="body" required maxlength="5000" rows="3"></textarea><button class="btn btn-primary mt-2">Save note</button> <button type="button" class="btn btn-light mt-2" data-cancel>New note</button>';panel.append(form);let editing='';
            panel.querySelectorAll('[data-note-edit]').forEach(b=>b.onclick=()=>{editing=b.dataset.noteEdit;form.elements.body.value=r.data.find(x=>x.id===editing).body;form.elements.body.focus();});form.querySelector('[data-cancel]').onclick=()=>{editing='';form.reset();};
            form.onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{await window.apiRequest(`${API_URL}/${id}/notes${editing?'/'+encodeURIComponent(editing):''}`,{method:editing?'PATCH':'POST',body:JSON.stringify({body:form.elements.body.value})});await tab('notes',1);}catch(err){reportError(err);}finally{b.disabled=false;}};
          }else if(kind==='notes'){panel.querySelectorAll('[data-note-edit]').forEach(b=>b.remove());}
          if(kind==='labels'&&state.capabilities.manageLabels){const form=document.createElement('form');form.className='mt-3';form.innerHTML='<label class="form-label">Label</label><select class="form-select" name="labelId" required><option value="">Select label</option></select><button class="btn btn-outline-primary mt-2" name="assign" value="true">Assign</button> <button class="btn btn-outline-secondary mt-2" name="assign" value="false">Remove</button>';panel.append(form);window.apiRequest("/api/labels",{showErrors:false}).then(result=>{for(const l of result.data){const opt=document.createElement("option");opt.value=l.id;opt.textContent=l.name;form.elements.labelId.append(opt);}}).catch(reportError);form.onsubmit=async e=>{e.preventDefault();const btn=e.submitter;btn.disabled=true;try{await window.apiRequest(`${API_URL}/${id}/labels/${encodeURIComponent(form.elements.labelId.value.trim())}`,{method:'PUT',body:JSON.stringify({assigned:btn.value==='true'})});await tab(kind,page);}catch(err){reportError(err);}finally{btn.disabled=false;}};}
        }catch(err){if(t===tabVersion&&version===profileVersion)panel.textContent=err.status===403?'Permission denied':err.message;}
      }
      root.querySelectorAll('[data-crm-tab]').forEach(b=>b.onclick=()=>{root.querySelectorAll('[data-crm-tab]').forEach(x=>{x.classList.toggle('active',x===b);x.setAttribute('aria-pressed',String(x===b));});tab(b.dataset.crmTab);});root.querySelector('[data-crm-tab=overview]').click();
    }catch(err){if(version===profileVersion)root.textContent=err.message;reportError(err);}
  }
  // Approved templates are loaded from the existing WABA template management API.
  function openContactWhatsApp(contact, phone, accounts) {
    const esc=escapeHtml;
    let templates=[], fields=[], selected=null, cursor=null, stack=[], generation=0, busy=false, sending=false, supported=false;
    const el=actionDialog('Send WhatsApp message', `<div class="ct-wa-recipient"><strong>${esc(contact.name)}</strong><span>${esc(phone)}</span></div><div class="ct-wa-grid"><div><label class="form-label">WhatsApp account<select name="channelAccountId" class="form-select">${accounts.map(a=>`<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></label><label class="form-label d-block mt-3">Message type<select name="mode" class="form-select"><option value="TEMPLATE">Approved template</option><option value="TEXT">Text (24-hour window)</option></select></label><section data-template-area><label class="form-label d-block mt-3">Search template name<input name="search" class="form-control" placeholder="Exact template name"></label><button type="button" class="btn btn-outline-primary btn-sm" data-search>Search / refresh</button><label class="form-label d-block mt-3">Approved template<select name="template" class="form-select"></select></label><div class="d-flex gap-2 mb-3"><button type="button" class="btn btn-light btn-sm" data-prev>Previous</button><button type="button" class="btn btn-light btn-sm" data-next>Next</button></div><div data-fields></div></section><section data-text-area hidden><label class="form-label d-block">Message<textarea name="body" class="form-control" rows="5" maxlength="4096"></textarea></label></section><p class="small mt-3" role="status" data-status></p></div><div class="ct-wa-preview"><div class="ct-wa-preview-title">WhatsApp preview</div><div data-preview class="ct-wa-bubble"></div></div></div>`, async(form,out,m)=>{
      if(sending||busy) return;
      const payload={channelAccountId:form.elements.channelAccountId.value,phone,displayName:contact.name,mode:form.elements.mode.value};
      if(payload.mode==='TEMPLATE') {
        if(!selected||!supported) throw new Error('Select a supported approved template.');
        payload.templateId=String(selected.id);payload.templateName=selected.name;payload.templateLanguage=selected.language;
        const groups=new Map();
        for(const f of fields){const value=f.input.value.trim();if(!value)throw new Error('Fill all template parameters.');if(f.media&&!/^https:\/\//i.test(value))throw new Error('Media requires a public HTTPS URL.');const key=f.type+':'+(f.index??'');if(!groups.has(key))groups.set(key,{type:f.type,...(f.type==='button'?{sub_type:'url',index:String(f.index)}:{}),parameters:[]});groups.get(key).parameters.push(f.media?{type:f.media,[f.media]:{link:value}}:{type:'text',text:value,...(f.named?{parameter_name:f.token}:{})});}
        payload.templateComponents=[...groups.values()];
      }else{payload.body=form.elements.body.value.trim();if(!payload.body)throw new Error('Message required.');}
      sending=true;sync();form.querySelectorAll('input,select,textarea,button').forEach(x=>x.disabled=true);
      try{const r=await window.apiRequest('/api/whatsapp/start-conversation',{method:'POST',body:JSON.stringify(payload)});m.hide();window.BevatelToast.success('Message accepted');location.href='/admin/conversations?conversationId='+encodeURIComponent(r.data.conversation.id);}catch(e){out.textContent=e.message;throw e;}finally{sending=false;form.querySelectorAll('input,select,textarea,button').forEach(x=>x.disabled=false);sync();}
    });
    el.classList.add('ct-wa-modal');el.querySelector('.modal-dialog').classList.add('modal-xl','modal-dialog-centered','modal-dialog-scrollable');
    const form=el.querySelector('form'), q=s=>form.querySelector(s), account=form.elements.channelAccountId, mode=form.elements.mode, select=form.elements.template, status=q('[data-status]'), submit=q('[type=submit]');submit.textContent='Send message';
    function sync(){const text=mode.value==='TEXT';q('[data-template-area]').hidden=text;q('[data-text-area]').hidden=!text;form.elements.body.required=text;select.required=!text;fields.forEach(f=>{f.input.required=!text;f.input.disabled=text;});submit.disabled=sending||(!text&&(busy||!selected||!supported));q('[data-prev]').disabled=busy||!stack.length;q('[data-next]').disabled=busy||!cursor;}
    function preview(){const box=q('[data-preview]');box.replaceChildren();if(mode.value==='TEXT'){box.textContent=form.elements.body.value||'Your message';return;}if(!selected){box.textContent='Select an approved template';return;}for(const c of selected.components??[]){const line=document.createElement('div');line.className='ct-wa-preview-'+String(c.type).toLowerCase();line.textContent=(c.text??'').replace(/\{\{\s*([^{}]+?)\s*\}\}/g,(m,k)=>fields.find(f=>f.type===c.type.toLowerCase()&&f.token===k.trim())?.input.value||m);if(c.type==='HEADER'&&c.format!=='TEXT')line.textContent='['+c.format+' header]';if(c.type==='BUTTONS')for(const b of c.buttons??[]){const button=document.createElement('div');button.className='ct-wa-preview-button';button.textContent=b.text??b.type;line.append(button);}box.append(line);}}
    function choose(){selected=templates.find(t=>String(t.id)===select.value)||null;fields=[];supported=!!selected;q('[data-fields]').replaceChildren();
      function add(type,token,opts={}){const label=document.createElement('label');label.className='form-label d-block mb-3';label.textContent=opts.media?`${opts.media} header URL`:type==='button'?`Button ${opts.index+1} URL suffix`:`${type} · ${token}`;const input=document.createElement('input');input.className='form-control';input.maxLength=opts.media?2048:1024;input.required=true;input.type=opts.media?'url':'text';label.append(input);q('[data-fields]').append(label);fields.push({type,token,input,...opts});input.oninput=preview;}
      for(const c of selected?.components??[]){const type=String(c.type).toLowerCase();if(type==='header'&&c.format!=='TEXT'){const media=String(c.format).toLowerCase();if(['image','video','document'].includes(media))add(type,'media',{media});else supported=false;continue;}if(type==='buttons'){for(const [index,b] of (c.buttons??[]).entries()){if(b.type==='URL'){const matches=[...(b.url??'').matchAll(/\{\{\s*(\d+)\s*\}\}/g)];if(matches.length===1&&matches[0][1]==='1'&&/\{\{\s*1\s*\}\}$/.test(b.url??''))add('button','1',{index});else if(/\{\{/.test(b.url??''))supported=false;}else if(!['QUICK_REPLY','PHONE_NUMBER'].includes(b.type))supported=false;}continue;}
        if(!['header','body','footer'].includes(type)){supported=false;continue;}const text=c.text??'',named=selected.parameter_format==='NAMED';const re=/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g;let tokens=[...new Set([...text.matchAll(re)].map(m=>m[1]))];if(/\{\{/.test(text.replace(re,''))||(tokens.length&&type==='footer'))supported=false;if(!named){tokens.sort((a,b)=>Number(a)-Number(b));if(tokens.some((t,i)=>t!==String(i+1)))supported=false;}else if(tokens.some(t=>! /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(t)))supported=false;for(const token of tokens)add(type,token,{named});}
      status.textContent=selected?(supported?'Fill the required variables before sending.':'Unsupported template component. Sending is disabled.'):(cursor?'No approved templates on this page. Try Next.':'No approved template selected.');sync();preview();}
    async function load(after=null){const ticket=++generation;busy=true;templates=[];select.replaceChildren();choose();status.textContent='Loading approved templates…';try{const params=new URLSearchParams();if(after)params.set('after',after);if(form.elements.search.value.trim())params.set('name',form.elements.search.value.trim());const r=await window.apiRequest('/api/meta/template-management/send-accounts/'+encodeURIComponent(account.value)+'?'+params,{showErrors:false});if(ticket!==generation)return;templates=(r.data??[]).filter(t=>t.status==='APPROVED');cursor=r.after??null;select.add(new Option('Select template',''));for(const t of templates)select.add(new Option(`${t.name} · ${t.language}`,String(t.id)));}catch(e){if(ticket===generation){cursor=null;status.textContent=e.message;return;}}finally{if(ticket===generation){busy=false;sync();}}if(ticket===generation)choose();}
    function reset(){stack=[];cursor=null;load();}let currentCursor=null;function first(){currentCursor=null;reset();}account.onchange=first;q('[data-search]').onclick=first;q('[data-next]').onclick=()=>{if(cursor){stack.push(currentCursor);currentCursor=cursor;load(currentCursor);}};q('[data-prev]').onclick=()=>{if(stack.length){currentCursor=stack.pop();load(currentCursor);}};select.onchange=choose;mode.onchange=()=>{sync();preview();};form.elements.body.oninput=preview;el.addEventListener('hidden.bs.modal',()=>generation++,{once:true});first();
  }
  function actionDialog(title, content, submit) {
    const el=document.createElement('div');el.className='modal fade';el.tabIndex=-1;
    el.innerHTML=`<div class="modal-dialog"><form class="modal-content"><div class="modal-header"><h5 class="modal-title">${title}</h5><button type="button" class="btn-close" data-bs-dismiss="modal"></button></div><div class="modal-body">${content}<pre class="small mt-3" style="white-space:pre-wrap" data-result></pre></div><div class="modal-footer"><button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Close</button><button class="btn btn-primary" type="submit">Apply</button></div></form></div>`;
    document.body.append(el);const m=bootstrap.Modal.getOrCreateInstance(el);el.addEventListener('hidden.bs.modal',()=>{m.dispose();el.remove();},{once:true});
    el.querySelector('form').onsubmit=async e=>{e.preventDefault();const btn=e.submitter;btn.disabled=true;try{await submit(e.target,el.querySelector('[data-result]'),m); }catch(err){reportError(err);}finally{btn.disabled=false;}};m.show();return el;
  }
  async function manageAssignmentRules(){
    const base=API_URL+'/assignment-rules', caps=state.capabilities;let page=1;
    const el=actionDialog('Assignment rules','<div data-list></div><div class="d-flex gap-2 mt-3"><button type="button" class="btn btn-light" data-prev>Previous</button><button type="button" class="btn btn-light" data-next>Next</button><button type="button" class="btn btn-primary" data-new>Create rule</button></div>',async()=>{});
    el.querySelector('.modal-dialog').classList.add('modal-xl','modal-dialog-scrollable');el.querySelector('[type=submit]').remove();el.querySelector('[data-new]').hidden=!caps.assignmentRulesCreate;
    const q=s=>el.querySelector(s);const call=(path,body)=>window.apiRequest(base+path,{method:'POST',body:JSON.stringify(body)});
    async function refresh(){const r=await window.apiRequest(base+'?page='+page);q('[data-list]').replaceChildren();for(const rule of r.data){const row=document.createElement('div');row.className='border rounded p-3 mb-2';const title=document.createElement('strong');title.textContent=`${rule.priority} · ${rule.name} · ${rule.active?'Active':'Inactive'} · ${rule.configuration.strategy}`;row.append(title);const actions=document.createElement('div');actions.className='d-flex flex-wrap gap-2 mt-2';row.append(actions);function button(label,allowed,fn){if(!allowed)return;const b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-outline-secondary';b.textContent=label;b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){reportError(e);}finally{b.disabled=false;}};actions.append(b);}
    button('Edit',caps.assignmentRulesUpdate,()=>editor(rule));button(rule.active?'Deactivate':'Activate',caps.assignmentRulesActivate,async()=>{await call('/'+rule.id+'/activate',{revision:rule.revision,active:!rule.active});await refresh();});button('Archive',caps.assignmentRulesDelete,()=>{actionDialog('Archive rule','<p>Archive this rule? It will no longer be available for assignment.</p>',async(_f,_o,m)=>{await call('/'+rule.id+'/delete',{revision:rule.revision});m.hide();await refresh();});});button('History',caps.assignmentRulesHistory,async()=>{let hp=1;const h=actionDialog('Rule history','<div data-history></div><button type="button" class="btn btn-light" data-back>Previous</button><button type="button" class="btn btn-light" data-forward>Next</button>',async()=>{});h.querySelector('[type=submit]').remove();async function load(){const result=await window.apiRequest(base+'/'+rule.id+'/history?page='+hp);h.querySelector('[data-history]').textContent=JSON.stringify(result.data,null,2);h.querySelector('[data-history]').style.whiteSpace='pre-wrap';h.querySelector('[data-back]').disabled=hp===1;h.querySelector('[data-forward]').disabled=hp*result.pagination.perPage>=result.pagination.total;}h.querySelector('[data-back]').onclick=()=>{hp--;load().catch(reportError);};h.querySelector('[data-forward]').onclick=()=>{hp++;load().catch(reportError);};await load();});q('[data-list]').append(row);}q('[data-prev]').disabled=page===1;q('[data-next]').disabled=page*r.pagination.perPage>=r.pagination.total;}
    async function editor(rule){const c=rule?.configuration;const e=actionDialog(rule?'Edit assignment rule':'Create assignment rule','<label class="form-label d-block">Name<input class="form-control" name="name" required></label><label class="form-label d-block">Priority<input class="form-control" name="priority" type="number" min="0" required></label><label class="form-label d-block">Strategy<select class="form-select" name="strategy" required></select></label><div data-team></div><div data-agents></div><label class="form-label d-block">Capacity (blank = unlimited)<input class="form-control" name="capacity" type="number" min="1"></label><label class="form-label d-block">Fallback<select class="form-select" name="fallback"><option>KEEP_UNASSIGNED</option><option>TRY_NEXT</option><option>FALLBACK_TEAM</option></select></label><div data-fallback></div><label class="form-label d-block">Starts at (UTC ISO)<input class="form-control" name="startsAt"></label><label class="form-label d-block">Ends at (UTC ISO)<input class="form-control" name="endsAt"></label><label class="form-label d-block">Logic<select class="form-select" name="logic"><option>AND</option><option>OR</option></select></label><div data-conditions></div><button type="button" class="btn btn-light" data-add>Add condition</button><div data-simulation></div>',async(f,_out,m)=>{const values=collect();await call(rule?'/'+rule.id+'/update':'',rule?{revision:rule.revision,values}:values);m.hide();await refresh();});e.querySelector('.modal-dialog').classList.add('modal-xl','modal-dialog-scrollable');const f=e.querySelector('form'),root=s=>e.querySelector(s);let meta;
    async function picker(host,kind,initial=[],multiple=false,teamId=()=>null){let p=1;const selected=new Set(initial);host.replaceChildren();const label=document.createElement('label');label.textContent=kind;const search=document.createElement('input');search.className='form-control';search.placeholder='Search '+kind;const list=document.createElement('div');const nav=document.createElement('div');const status=document.createElement('small');const prev=document.createElement('button'),next=document.createElement('button');for(const [b,t] of [[prev,'Previous'],[next,'Next']]){b.type='button';b.className='btn btn-sm btn-light';b.textContent=t;nav.append(b);}host.append(label,search,list,nav,status);let ticket=0;async function load(){const n=++ticket;const params=new URLSearchParams({kind,page:String(p),search:search.value});if(kind==='agents'){if(!teamId()){list.replaceChildren();return;}params.set('teamId',teamId());}const r=await window.apiRequest(base+'/options?'+params);if(n!==ticket)return;meta=r.metadata;list.replaceChildren();for(const item of r.data){const b=document.createElement('button');b.type='button';b.className='btn btn-sm '+(selected.has(item.id)?'btn-primary':'btn-outline-secondary');b.textContent=item.name||item.label||item.displayName;b.onclick=()=>{if(selected.has(item.id))selected.delete(item.id);else{if(!multiple)selected.clear();selected.add(item.id);}host.dispatchEvent(new Event('selectionchange'));load().catch(reportError);};list.append(b);}status.textContent='Selected: '+[...selected].join(', ');prev.disabled=p===1;next.disabled=p*r.pagination.perPage>=r.pagination.total;}search.onchange=()=>{p=1;load().catch(reportError);};prev.onclick=()=>{p--;load().catch(reportError);};next.onclick=()=>{p++;load().catch(reportError);};await load();return {selected,load};}
    const team=await picker(root('[data-team]'),'teams',c?.teamId?[c.teamId]:[]);const agents=await picker(root('[data-agents]'),'agents',c?.agentIds||[],true,()=>[...team.selected][0]);root('[data-team]').addEventListener('selectionchange',()=>{agents.selected.clear();agents.load().catch(reportError);});const fallback=await picker(root('[data-fallback]'),'teams',c?.fallbackTeamId?[c.fallbackTeamId]:[]);for(const s of meta.strategies)f.elements.strategy.add(new Option(s,s));for(const k of ['name','priority'])f.elements[k].value=rule?.[k]??'';for(const k of ['strategy','capacity','fallback','startsAt','endsAt','logic'])if(c?.[k]!=null)f.elements[k].value=c[k];const weights=document.createElement('textarea');weights.className='form-control';weights.placeholder='Weights JSON keyed by selected agent ID (WEIGHTED only)';weights.value=c?.weights?JSON.stringify(c.weights):'';root('[data-agents]').after(weights);
    const conditions=[];async function add(x={}){const row=document.createElement('div');row.className='border rounded p-2 mb-2';const field=document.createElement('select'),op=document.createElement('select'),value=document.createElement('input'),options=document.createElement('div'),remove=document.createElement('button');for(const a of [field,op])a.className='form-select';value.className='form-control';for(const k of meta.conditionFields)field.add(new Option(k,k));for(const k of meta.operators)op.add(new Option(k,k));field.value=x.field||meta.conditionFields[0];op.value=x.operator||meta.operators[0];value.value=x.value||'';remove.type='button';remove.className='btn btn-light';remove.textContent='Remove';row.append(field,op,value,options,remove);root('[data-conditions]').append(row);const entry={field,op,value,pick:null};conditions.push(entry);async function change(initial=false){entry.pick=null;options.replaceChildren();if(field.value==='label'||field.value==='custom')entry.pick=await picker(options,field.value==='label'?'labels':'fields',initial?[field.value==='label'?x.value:x.fieldId].filter(Boolean):[]);value.hidden=field.value==='label';}field.onchange=()=>change().catch(reportError);remove.onclick=()=>{conditions.splice(conditions.indexOf(entry),1);row.remove();};await change(true);}
    for(const x of c?.conditions||[])await add(x);root('[data-add]').onclick=()=>add().catch(reportError);
    function collect(){return {name:f.elements.name.value,priority:Number(f.elements.priority.value),configuration:{logic:f.elements.logic.value,conditions:conditions.map(x=>({field:x.field.value,operator:x.op.value,value:x.field.value==='label'?[...x.pick.selected][0]:x.value.value,...(x.field.value==='custom'?{fieldId:[...x.pick.selected][0]}:{})})),strategy:f.elements.strategy.value,teamId:[...team.selected][0]||null,agentIds:[...agents.selected],...(weights.value.trim()?{weights:JSON.parse(weights.value)}:{}),capacity:f.elements.capacity.value?Number(f.elements.capacity.value):null,fallback:f.elements.fallback.value,fallbackTeamId:[...fallback.selected][0]||null,startsAt:f.elements.startsAt.value||null,endsAt:f.elements.endsAt.value||null}};}
    if(caps.assignmentRulesSimulate){const host=root('[data-simulation]');const pick=await picker(host,'contacts');const b=document.createElement('button');b.type='button';b.className='btn btn-outline-primary';b.textContent='Simulate conditions';b.onclick=async()=>{try{const r=await call('/simulate',{contactId:[...pick.selected][0],configuration:collect().configuration});e.querySelector('[data-result]').textContent=JSON.stringify(r.data,null,2);}catch(err){reportError(err);}};host.append(b);}}
    q('[data-new]').onclick=()=>editor(null).catch(reportError);q('[data-prev]').onclick=()=>{page--;refresh().catch(reportError);};q('[data-next]').onclick=()=>{page++;refresh().catch(reportError);};await refresh();
  }

  async function manageAssignmentMonitor(){
    const base=API_URL+'/assignment-monitor';let page=1;
    const el=actionDialog('Assignment monitoring','<div data-counts class="mb-3"></div><label>Records per page<input name="perPage" type="number" min="1" max="100" required class="form-control"></label><label>Status<select name="status" class="form-select"><option value="">All</option></select></label><div data-list class="mt-3"></div><button type="button" class="btn btn-light" data-prev>Previous</button><button type="button" class="btn btn-light" data-next>Next</button>',async()=>{page=1;await refresh();});
    el.querySelector('.modal-dialog').classList.add('modal-xl','modal-dialog-scrollable');
    const q=x=>el.querySelector(x), f=q('form').elements;
    const settings=await window.apiRequest(API_URL+'/crm-settings',{showErrors:false}).catch(()=>null);
    f.perPage.value=settings?.data?.ownershipHistoryPageSize??'';
    async function refresh(){
      if(!f.perPage.reportValidity())return;
      const params=new URLSearchParams({page:String(page),perPage:f.perPage.value});if(f.status.value)params.set('status',f.status.value);
      const r=await window.apiRequest(base+'?'+params);q('[data-counts]').textContent=r.counts.map(x=>x.status+': '+x.count).join(' | ');
      const selected=f.status.value;f.status.replaceChildren(new Option('All',''));for(const c of r.counts)f.status.add(new Option(c.status,c.status));f.status.value=selected;
      const root=q('[data-list]');root.replaceChildren();
      for(const row of r.data){const item=document.createElement('div');item.className='border rounded p-2 mb-2';const title=document.createElement('strong');title.textContent=(row.contactName||row.contactId)+' · '+row.status;const detail=document.createElement('pre');detail.className='small text-wrap';detail.textContent=JSON.stringify({attempts:row.attempts,nextAttemptAt:row.nextAttemptAt,result:row.result},null,2);item.append(title,detail);
      for(const action of ['retry','cancel']){if(action==='retry'?row.status!=='FAILED'||!state.capabilities.assignmentRetry:row.status!=='PENDING'||!state.capabilities.assignmentCancel)continue;const b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-outline-secondary';b.textContent=action;b.onclick=async()=>{if(!window.confirm(action+' this execution?'))return;b.disabled=true;try{await window.apiRequest(base+'/'+row.id+'/'+action,{method:'POST',body:'{}'});await refresh();}catch(e){reportError(e);}finally{b.disabled=false;}};item.append(b);}root.append(item);}
      q('[data-prev]').disabled=page===1;q('[data-next]').disabled=page*r.pagination.perPage>=r.pagination.total;
    }
    q('[data-prev]').onclick=()=>{page--;refresh().catch(reportError);};q('[data-next]').onclick=()=>{page++;refresh().catch(reportError);};if(f.perPage.value)await refresh();
  }

  async function manageAssignmentEngineSettings(){
    const base=API_URL+'/assignment-engine-settings';const {data}=await window.apiRequest(base);
    const el=actionDialog('Automatic assignment settings','<label class="d-block"><input name="enabled" type="checkbox"> Enable for newly created contacts</label><label class="form-label d-block">Automation audit actor<input name="actorId" class="form-control" required readonly></label><div data-actor-picker></div><label class="form-label d-block">Maximum attempts<input name="maxAttempts" type="number" min="1" max="100" required class="form-control"></label><label class="form-label d-block">Retry interval (seconds)<input name="retrySeconds" type="number" min="1" max="86400" required class="form-control"></label><label class="form-label d-block">Initial delay (seconds)<input name="initialDelaySeconds" type="number" min="0" max="3600" required class="form-control"></label>',async(form,out,m)=>{const f=form.elements;await window.apiRequest(base,{method:'PUT',body:JSON.stringify({enabled:f.enabled.checked,actorId:f.actorId.value,maxAttempts:Number(f.maxAttempts.value),retrySeconds:Number(f.retrySeconds.value),initialDelaySeconds:Number(f.initialDelaySeconds.value),expectedRevision:data?.revision??null})});m.hide();});
    const f=el.querySelector('form').elements;if(data){f.enabled.checked=data.enabled;for(const k of ['actorId','maxAttempts','retrySeconds','initialDelaySeconds'])f[k].value=data[k];}
    if(!state.capabilities.assignmentEngineSettingsManage){for(const field of f)field.disabled=true;return;}
    const root=el.querySelector('[data-actor-picker]');let page=1;const search=document.createElement('input');search.className='form-control';search.placeholder='Search active users';const list=document.createElement('div');const nav=document.createElement('div');root.append(search,list,nav);
    async function refresh(){const r=await window.apiRequest(base+'/actors?page='+page+'&search='+encodeURIComponent(search.value));list.replaceChildren();nav.replaceChildren();for(const u of r.data){const b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-outline-secondary m-1';b.textContent=u.name;b.onclick=()=>{f.actorId.value=u.id;};list.append(b);}for(const [label,delta,disabled] of [['Previous',-1,page===1],['Next',1,page*r.pagination.perPage>=r.pagination.total]]){const b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-light';b.textContent=label;b.disabled=disabled;b.onclick=()=>{page+=delta;refresh().catch(reportError);};nav.append(b);}}
    search.onchange=()=>{page=1;refresh().catch(reportError);};await refresh();
  }
  async function manageCrmSettings(){
    try {
      const {data}=await window.apiRequest(`${API_URL}/crm-settings`);
      const el=actionDialog('CRM settings','<p class="text-muted">Ownership policy for this organization</p><label class="form-label d-block">Require a team when assigning an owner<select name="requireTeam" class="form-select" required><option value="">Select policy</option><option value="true">Required</option><option value="false">Optional</option></select></label><label class="form-label d-block">Ownership history page size<input name="pageSize" type="number" min="1" max="100" required class="form-control"></label>',async(form,out,m)=>{
        await window.apiRequest(`${API_URL}/crm-settings`,{method:'PUT',body:JSON.stringify({requireTeamForOwner:form.elements.requireTeam.value==='true',ownershipHistoryPageSize:Number(form.elements.pageSize.value),expectedRevision:data?.revision??null})});
        window.BevatelToast.success('CRM settings saved');m.hide();
      });
      const form=el.querySelector('form');
      if(data){form.elements.requireTeam.value=String(data.requireTeamForOwner);form.elements.pageSize.value=data.ownershipHistoryPageSize;}
      if(!state.capabilities.crmSettingsManage){form.elements.requireTeam.disabled=true;form.elements.pageSize.disabled=true;form.querySelector('[type=submit]').remove();}
    }catch(e){reportError(e);}
  }
  function manageCustomFields(){
    const el=actionDialog('Custom field settings','<div data-definitions class="mb-4"></div><h6>Create field</h6><div class="row g-3"><label class="col-md-6">Field key<input name="fieldKey" class="form-control" pattern="[a-z][a-z0-9_]{0,63}" required></label><label class="col-md-6">Label<input name="label" class="form-control" maxlength="100" required></label><label class="col-md-6">Type<select name="kind" class="form-select"><option>TEXT</option><option>NUMBER</option><option>BOOLEAN</option><option>DATE</option><option>SELECT</option><option>MULTISELECT</option></select></label><label class="col-md-6">Position<input name="position" type="number" min="0" max="10000" value="0" class="form-control" required></label><label class="col-12">Options (one per line, select types only)<textarea name="options" class="form-control"></textarea></label><label class="col-12"><input name="required" type="checkbox"> Required when saving custom fields</label></div>',async(form)=>{const f=form.elements;await window.apiRequest(`${API_URL}/custom-fields`,{method:'POST',body:JSON.stringify({fieldKey:f.fieldKey.value,label:f.label.value,kind:f.kind.value,position:Number(f.position.value),required:f.required.checked,options:f.options.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)})});form.reset();await refresh();});
    el.querySelector('.modal-dialog').classList.add('modal-xl');
    async function refresh(){const r=await window.apiRequest(`${API_URL}/custom-fields`);const root=el.querySelector('[data-definitions]');root.replaceChildren();for(const f of r.data){const row=document.createElement('div');row.className='row g-2 align-items-center border-bottom py-2';row.innerHTML=`<div class="col-md-3"><strong>${escapeHtml(f.fieldKey)}</strong><small class="d-block">${escapeHtml(f.kind)}</small></div><div class="col-md-3"><input aria-label="Label" class="form-control" data-label maxlength="100" value="${escapeHtml(f.label)}"></div><div class="col-md-2"><input aria-label="Position" class="form-control" data-position type="number" min="0" max="10000" value="${f.position}"></div><label class="col-md-2"><input type="checkbox" data-required ${f.required?'checked':''}> Required</label><label class="col-md-1"><input type="checkbox" data-active ${f.active?'checked':''}> Active</label><div class="col-md-1"><button type="button" class="btn btn-sm btn-outline-primary">Save</button></div>`;const b=row.querySelector('button');b.onclick=async()=>{b.disabled=true;try{await window.apiRequest(`${API_URL}/custom-fields/${f.id}`,{method:'PATCH',body:JSON.stringify({label:row.querySelector('[data-label]').value,position:Number(row.querySelector('[data-position]').value),required:row.querySelector('[data-required]').checked,active:row.querySelector('[data-active]').checked})});await refresh();}catch(err){reportError(err);}finally{b.disabled=false;}};root.append(row);}}
    refresh().catch(reportError);
  }
  let segmentPage=1;
  function selectSegment(id){state.segmentId=id;state.currentPage=1;state.totalKnown=false;loadContacts();loadSegments();}
  async function loadSegments(){try{const r=await window.apiRequest(`${API_URL}/segments?page=${segmentPage}&perPage=10`);const root=$("tags-container");root.querySelectorAll('[data-segment-ui]').forEach(e=>e.remove());root.querySelector('[data-tag]').classList.toggle('active',!state.segmentId);for(const item of r.data){const row=document.createElement('div');row.dataset.segmentUi='1';row.className='d-flex gap-1';const b=document.createElement('button');b.className='contact-tag flex-grow-1'+(state.segmentId===item.id?' active':'');b.textContent=item.name;b.onclick=()=>selectSegment(item.id);row.append(b);if(state.capabilities.update){const edit=document.createElement('button');edit.className='btn btn-sm btn-light';edit.textContent='⋯';edit.title='Edit segment';edit.onclick=()=>segmentEditor(item);row.append(edit);}root.append(row);}const nav=document.createElement('div');nav.dataset.segmentUi='1';nav.className='d-flex gap-1';for(const [label,delta,disabled] of [['Previous',-1,segmentPage===1],['Next',1,segmentPage*10>=r.pagination.total]]){const b=document.createElement('button');b.className='btn btn-sm btn-light';b.textContent=label;b.disabled=disabled;b.onclick=()=>{segmentPage+=delta;loadSegments();};nav.append(b);}root.append(nav);}catch(e){reportError(e);}}
  function segmentEditor(item){if(!state.capabilities.update)return;const dialog=actionDialog(item?'Edit segment':'Add segment',`<label class="form-label">Name</label><input name="name" class="form-control" required maxlength="100" value="${escapeHtml(item?.name||'')}"><label class="form-label mt-2">Match</label><select name="mode" class="form-select"><option>AND</option><option ${item?.rules.mode==='OR'?'selected':''}>OR</option></select><div data-rules></div><button type="button" class="btn btn-light mt-2" data-add-rule>Add condition</button>${item?'<label class="d-block mt-3"><input type="checkbox" name="remove"> Delete this segment</label>':''}`,async(form,_out,m)=>{if(item&&form.elements.remove.checked){await window.apiRequest(`${API_URL}/segments/${item.id}`,{method:'DELETE'});if(state.segmentId===item.id)selectSegment('');}else{const conditions=[...form.querySelectorAll('[data-rule]')].map(row=>({field:row.querySelector('select').value,value:row.querySelector('input').value}));await window.apiRequest(`${API_URL}/segments${item?'/'+item.id:''}`,{method:item?'PATCH':'POST',body:JSON.stringify({name:form.elements.name.value,rules:{mode:form.elements.mode.value,conditions}})});}m.hide();segmentPage=1;await loadSegments();await loadContacts();});const form=dialog.querySelector('form');if(!form)return;const root=form.querySelector('[data-rules]');if(!root)return;function add(c={field:'status',value:'ACTIVE'}){if(root.children.length>=10)return;const row=document.createElement('div');row.dataset.rule='1';row.className='d-flex gap-2 mt-2';row.innerHTML=`<select class="form-select" aria-label="Field">${['status','displayName','company','phone','email','channel'].map(f=>`<option ${f===c.field?'selected':''}>${f}</option>`).join('')}</select><input class="form-control" aria-label="Value" required maxlength="150" value="${escapeHtml(c.value)}"><button type="button" class="btn btn-light" aria-label="Remove condition">×</button>`;row.querySelector('button').onclick=()=>{if(root.children.length>1)row.remove();};root.append(row);}for(const c of item?.rules.conditions||[{field:'status',value:'ACTIVE'}])add(c);form.querySelector('[data-add-rule]').onclick=()=>add();}
  function exportContacts(){actionDialog('Export contacts','<label class="form-label">Scope</label><select name="scope" class="form-select"><option value="filtered">All matching filters</option><option value="selected">Selected contacts</option></select>',async(form,_out,m)=>{
    if(state.segmentId&&form.elements.scope.value!=='selected')throw new Error('Select contacts or return to All Contacts before exporting');
    const selected=form.elements.scope.value==='selected';if(selected&&!state.selectedIds.size)throw new Error('Select contacts first');
    const body=selected?{contactIds:[...state.selectedIds]}:{search:state.search||undefined,status:state.status||undefined};
    const blob=await window.apiRequest(`${API_URL}/export-csv`,{method:'POST',body:JSON.stringify(body),responseType:'blob'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='contacts.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);m.hide();
  });}
  function parseCsv(text){const rows=[];let row=[],field='',quoted=false; text=text.replace(/^\uFEFF/,'');for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){field+='"';i++;}else if(quoted||!field)quoted=!quoted;else throw new Error('Invalid CSV quote');}else if(!quoted&&(c===','||c==='\n'||c==='\r')){row.push(field);field='';if(c!==','){if(c==='\r'&&text[i+1]==='\n')i++;if(row.some(x=>x.trim()))rows.push(row);row=[];}}else field+=c;}if(quoted)throw new Error('Unclosed CSV quote');row.push(field);if(row.some(x=>x.trim()))rows.push(row);return rows;}
  function importContacts(){let rows=null;actionDialog('Advanced import','<p>CSV or XLSX, maximum 2,000 rows. Select column mapping after reading the file.</p><input class="form-control" name="file" type="file" accept=".csv,.xlsx" required><div data-map></div>',async(form,out,m)=>{
    if(!rows){const file=form.elements.file.files[0];if(!file||file.size>1000000)throw new Error('Maximum 1 MB');let header,data;if(/\.xlsx$/i.test(file.name)){const payload=new FormData();payload.append("file",file);const r=await window.apiRequest(`${API_URL}/imports/preview-xlsx`,{method:"POST",body:payload});({header,rows:data}=r.data);}else{[header,...data]=parseCsv(await file.text());}if(!header||!data.length||data.length>2000||data.some(r=>r.length!==header.length))throw new Error('Invalid CSV');rows=data;for(const key of ['displayName','phone','email','company']){const label=document.createElement('label');label.className='form-label d-block mt-2';label.textContent=key;const select=document.createElement('select');select.className='form-select';select.name=key;select.add(new Option('Ignore','-1'));header.forEach((h,i)=>select.add(new Option(h,String(i))));select.value=String(header.indexOf(key));label.append(select);form.querySelector('[data-map]').append(label);}form.elements.file.disabled=true;out.textContent='Choose mapping, then Apply again';return;}
    const mapped=rows.map(r=>Object.fromEntries(['displayName','phone','email','company'].map(k=>[k,r[Number(form.elements[k].value)]?.trim()||null])));await window.apiRequest(`${API_URL}/imports`,{method:'POST',body:JSON.stringify({rows:mapped})});m.hide();window.BevatelToast.success('Import queued');
  });}
  function importHistory(){let page=1;const el=actionDialog('Import history','<div data-history></div><button type="button" class="btn btn-light" data-prev>Previous</button> <button type="button" class="btn btn-light" data-next>Next</button>',async()=>refresh());async function refresh(){const r=await window.apiRequest(`${API_URL}/imports?page=${page}&perPage=10`);const root=el.querySelector('[data-history]');root.replaceChildren();for(const job of r.data){const line=document.createElement('div');line.className='border-bottom py-2';line.textContent=`${job.status}: ${job.processed}/${job.total} • Created ${job.created}`;const b=document.createElement('button');b.type='button';b.className='btn btn-sm btn-light ms-2';b.textContent='Errors';b.onclick=async()=>{try{const blob=await window.apiRequest(`${API_URL}/imports/${job.id}/errors`,{responseType:'blob'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='import-errors.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){reportError(e);}};line.append(b);root.append(line);}el.querySelector('[data-prev]').disabled=page===1;el.querySelector('[data-next]').disabled=page*10>=r.pagination.total;}el.querySelector('[data-prev]').onclick=()=>{page--;refresh().catch(reportError);};el.querySelector('[data-next]').onclick=()=>{page++;refresh().catch(reportError);};refresh().catch(reportError);const timer=setInterval(()=>refresh().catch(reportError),5000);el.addEventListener('hidden.bs.modal',()=>clearInterval(timer),{once:true});}
  function bulkStatus(){actionDialog('Update selected contacts','<p>Apply status to selected contacts.</p><select class="form-select" name="status"><option value="ARCHIVED">Archive</option><option value="ACTIVE">Restore</option></select>',async(form,_out,m)=>{const r=await window.apiRequest(`${API_URL}/bulk-status`,{method:'POST',body:JSON.stringify({contactIds:[...state.selectedIds],status:form.elements.status.value})});window.BevatelToast.success(`${r.data.updated} contacts updated`);m.hide();await loadContacts();});}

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

    $("filter-button").addEventListener("click", () => modal("crm-filter-modal").show());
    $("crm-filter-form").addEventListener("submit",e=>{e.preventDefault();state.status=$("crm-status-filter").value;state.sort=$("crm-sort-filter").value;state.currentPage=1;modal("crm-filter-modal").hide();loadContacts();});
    $("import-button").addEventListener("click", importContacts);
    $("delete-selected-button").addEventListener("click", bulkStatus);
    $("add-segment-button").addEventListener("click", () => segmentEditor());
    $("tags-container").querySelector("[data-tag]").onclick=()=>selectSegment("");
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
  $("delete-selected-button").title =
    "Archive or restore selected contacts";
  initializeEvents();
  render();
  window.apiRequest(`${API_URL}/capabilities`,{showErrors:false}).then(r=>{state.capabilities=r.data;if(r.data.assignmentMonitorView){const b=document.createElement("button");b.type="button";b.className="btn btn-outline-secondary";b.textContent="Assignment monitoring";b.onclick=()=>manageAssignmentMonitor().catch(reportError);$("import-button").after(b);}if(r.data.assignmentEngineSettingsView){const b=document.createElement("button");b.type="button";b.className="btn btn-outline-secondary";b.textContent="Automatic assignment";b.onclick=()=>manageAssignmentEngineSettings().catch(reportError);$("import-button").after(b);}if(r.data.assignmentRulesView){const b=document.createElement("button");b.type="button";b.className="btn btn-outline-secondary";b.textContent="Assignment rules";b.onclick=()=>manageAssignmentRules().catch(reportError);$("import-button").after(b);}if(r.data.crmSettingsView){const b=document.createElement("button");b.type="button";b.className="btn btn-outline-secondary";b.textContent="CRM settings";b.onclick=manageCrmSettings;$("import-button").after(b);}if(r.data.customFieldsManage){const b=document.createElement("button");b.type="button";b.className="btn btn-outline-secondary";b.textContent="Custom fields";b.onclick=manageCustomFields;$("import-button").after(b);}$("add-segment-button").disabled=!r.data.update;loadSegments();$("new-contact-button").disabled=!r.data.create;$("import-button").disabled=!r.data.importCreate; if(r.data.importView){const b=document.createElement("button");b.className="btn btn-outline-secondary";b.textContent="Import history";b.onclick=importHistory;$("import-button").after(b);}render();}).catch(reportError);
  loadContacts();
})();
