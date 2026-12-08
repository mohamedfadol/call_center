(() => {
  "use strict";
  const $ = (id) => document.getElementById(id),
    base = "/api/meta/template-management/accounts";
  const modal = new bootstrap.Modal($("wtModal"));
  let rows = [],
    history = [],
    cursor = "",
    next = null,
    accountId = "",
    name = "",
    busy = false,
    canManage = false,
    editing = null,
    formAccount = "";
  const api = (url, opts = {}) =>
    window.apiRequest(url, { showErrors: false, ...opts });
  const endpoint = () => `${base}/${encodeURIComponent(accountId)}`;
  function notice(text) {
    $("wtNotice").textContent = text;
    $("wtNotice").hidden = !text;
  }
  function error(text) {
    $("wtFormError").textContent = text;
    $("wtFormError").hidden = !text;
  }
  function lock(value) {
    busy = value;
    for (const id of ["wtAccount", "wtFind", "wtSearch"])
      $(id).disabled = value;
    $("wtNew").disabled = value || !canManage || !accountId;
    $("wtPrev").disabled = value || !history.length;
    $("wtNext").disabled = value || !next;
    for (const b of $("wtRows").querySelectorAll("button")) b.disabled = value;
  }
  function action(text, fn) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-sm btn-outline-secondary me-1";
    b.textContent = text;
    b.onclick = fn;
    return b;
  }
  function supported(t) {
    return (
      ["MARKETING", "UTILITY"].includes(t.category) &&
      t.parameter_format !== "NAMED" &&
      Array.isArray(t.components) &&
      t.components.every(
        (c) =>
          ["BODY", "FOOTER"].includes(c.type) ||
          (c.type === "HEADER" &&
            c.format === "TEXT" &&
            !c.text?.includes("{{")) ||
          (c.type === "BUTTONS" &&
            c.buttons?.length <= 3 &&
            c.buttons.every(
              (b) =>
                ["QUICK_REPLY", "URL", "PHONE_NUMBER"].includes(b.type) &&
                !b.url?.includes("{{"),
            )),
      )
    );
  }
  function render() {
    const target = $("wtRows");
    target.replaceChildren();
    for (const t of rows) {
      const tr = document.createElement("tr");
      for (const v of [t.name, t.language, t.category, t.status]) {
        const td = document.createElement("td");
        td.textContent = v ?? "—";
        tr.append(td);
      }
      const td = document.createElement("td");
      td.append(action("View", () => open(t, "view")));
      if (canManage) {
        if (supported(t)) {
          td.append(action("Duplicate", () => open(t, "duplicate")));
          if (["APPROVED", "REJECTED", "PAUSED"].includes(t.status))
            td.append(action("Edit", () => open(t, "edit")));
        }
        td.append(action("Delete", () => remove(t)));
      }
      tr.append(td);
      target.append(tr);
    }
    $("wtCount").textContent = `${rows.length} templates on this page`;
  }
  async function load() {
    if (busy || !accountId) return;
    lock(true);
    notice("Loading templates…");
    try {
      const q = new URLSearchParams();
      if (cursor) q.set("after", cursor);
      if (name) q.set("name", name);
      const r = await api(`${endpoint()}?${q}`);
      rows = r.data;
      next = r.after;
      render();
      notice(rows.length ? "" : "No templates found.");
    } catch (e) {
      rows = [];
      next = null;
      render();
      notice(e.message);
    } finally {
      lock(false);
    }
  }
  function reset() {
    cursor = "";
    history = [];
    next = null;
    name = $("wtSearch").value.trim();
    accountId = $("wtAccount").value;
    load();
  }
  $("wtAccount").onchange = reset;
  $("wtFind").onclick = reset;
  $("wtNext").onclick = () => {
    if (next && !busy) {
      history.push(cursor);
      cursor = next;
      load();
    }
  };
  $("wtPrev").onclick = () => {
    if (history.length && !busy) {
      cursor = history.pop();
      load();
    }
  };
  function addButton(b = { type: "QUICK_REPLY", text: "" }) {
    if ($("wtButtons").children.length >= 3) return;
    const row = document.createElement("div");
    row.className = "wt-button-row";
    const type = document.createElement("select");
    type.className = "form-select";
    for (const x of ["QUICK_REPLY", "URL", "PHONE_NUMBER"])
      type.add(new Option(x, x));
    type.value = b.type;
    const text = document.createElement("input");
    text.className = "form-control";
    text.placeholder = "Button label";
    text.maxLength = 25;
    text.required = true;
    text.value = b.text ?? "";
    const value = document.createElement("input");
    value.className = "form-control";
    value.value = b.url ?? b.phone_number ?? "";
    const sync = () => {
      value.hidden = type.value === "QUICK_REPLY";
      value.required = !value.hidden;
      value.placeholder =
        type.value === "URL" ? "https://example.com" : "+966…";
      preview();
    };
    type.onchange = sync;
    row.append(
      type,
      text,
      value,
      action("×", () => {
        row.remove();
        preview();
      }),
    );
    $("wtButtons").append(row);
    sync();
  }
  function buttons() {
    return [...$("wtButtons").children].map((r) => {
      const [type, text, value] = r.children;
      return {
        type: type.value,
        text: text.value,
        ...(type.value === "URL"
          ? { url: value.value }
          : type.value === "PHONE_NUMBER"
            ? { phone_number: value.value }
            : {}),
      };
    });
  }
  function preview() {
    const samples = $("wtExamples").value.split("\n");
    $("wtPreviewHeader").textContent = $("wtHeader").value;
    $("wtPreviewBody").textContent = $("wtBody").value.replace(
      /\{\{(\d+)\}\}/g,
      (m, n) => samples[Number(n) - 1] || m,
    );
    $("wtPreviewFooter").textContent = $("wtFooter").value;
    $("wtPreviewButtons").replaceChildren();
    for (const b of buttons()) {
      const div = document.createElement("div");
      div.className = "wt-preview-button";
      div.textContent = b.text;
      $("wtPreviewButtons").append(div);
    }
  }
  $("wtForm").addEventListener("input", preview);
  $("wtAddButton").onclick = () => addButton();
  function open(t = null, mode = "new") {
    if (busy) return;
    editing = mode === "edit" ? t : null;
    formAccount = accountId;
    $("wtForm").reset();
    $("wtButtons").replaceChildren();
    error("");
    const c = (type) => t?.components?.find((x) => x.type === type);
    $("wtName").value =
      mode === "duplicate" ? `${t.name}_copy` : (t?.name ?? "");
    $("wtLanguage").value = t?.language ?? "ar";
    $("wtCategory").value = t?.category ?? "UTILITY";
    $("wtHeader").value = c("HEADER")?.text ?? "";
    $("wtBody").value = c("BODY")?.text ?? "";
    $("wtFooter").value = c("FOOTER")?.text ?? "";
    $("wtExamples").value = (c("BODY")?.example?.body_text?.[0] ?? []).join(
      "\n",
    );
    for (const b of c("BUTTONS")?.buttons ?? [])
      if (["QUICK_REPLY", "URL", "PHONE_NUMBER"].includes(b.type)) addButton(b);
    const view = mode === "view";
    for (const el of $("wtForm").querySelectorAll(
      "input,textarea,select,button",
    ))
      el.disabled = view;
    $("wtName").disabled = view || !!editing;
    $("wtLanguage").disabled = view || !!editing;
    $("wtSave").hidden = view;
    $("wtSave").disabled = false;
    $("wtRaw").hidden = !view;
    $("wtRaw").textContent = view ? JSON.stringify(t, null, 2) : "";
    $("wtTitle").textContent = view
      ? "Template details"
      : editing
        ? "Edit template"
        : "New template";
    preview();
    modal.show();
  }
  $("wtNew").onclick = () => open();
  $("wtForm").onsubmit = async (e) => {
    e.preventDefault();
    if (busy || !canManage || $("wtSave").disabled) return;
    const payload = {
      name: $("wtName").value,
      language: $("wtLanguage").value,
      category: $("wtCategory").value,
      header: $("wtHeader").value,
      body: $("wtBody").value,
      footer: $("wtFooter").value,
      examples: $("wtExamples").value.trim()
        ? $("wtExamples")
            .value.split("\n")
            .map((s) => s.trim())
        : [],
      buttons: buttons(),
    };
    $("wtSave").disabled = true;
    error("");
    lock(true);
    try {
      await api(
        `${base}/${encodeURIComponent(formAccount)}${editing ? "/" + encodeURIComponent(editing.id) : ""}`,
        { method: editing ? "PATCH" : "POST", body: JSON.stringify(payload) },
      );
      modal.hide();
      notice("Submitted to Meta. Refresh to check review status.");
      cursor = "";
      history = [];
    } catch (e) {
      error(e.message);
      return;
    } finally {
      $("wtSave").disabled = false;
      lock(false);
    }
    await load();
  };
  async function remove(t) {
    if (
      busy ||
      !canManage ||
      !confirm(
        `Delete ${t.name} (${t.language}) from Meta? This cannot be undone.`,
      )
    )
      return;
    lock(true);
    try {
      await api(
        `${endpoint()}/${encodeURIComponent(t.id)}?${new URLSearchParams({ name: t.name })}`,
        { method: "DELETE" },
      );
      cursor = "";
      history = [];
    } catch (e) {
      notice(e.message);
      return;
    } finally {
      lock(false);
    }
    await load();
  }
  (async () => {
    lock(true);
    try {
      const r = await api(base);
      canManage = r.canManage;
      for (const a of r.data) {
        const opt = new Option(
          `${a.name} · ${a.externalAccountId || "WABA missing"}`,
          a.id,
        );
        opt.disabled = !a.externalAccountId;
        $("wtAccount").add(opt);
      }
      const first = [...$("wtAccount").options].find((o) => !o.disabled);
      if (first) $("wtAccount").value = first.value;
      accountId = first?.value ?? "";
      if (!accountId)
        notice("Configure an active WhatsApp channel with WABA ID first.");
    } catch (e) {
      notice(e.message);
    } finally {
      lock(false);
    }
    if (accountId) load();
  })();
})();
