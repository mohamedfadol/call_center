(() => {
  const $ = (id) => document.getElementById(id);
  let id = null,
    state = null,
    deadline = 0,
    seq = 0,
    templates = [],
    fields = [],
    sending = false,
    refreshTimer;
  const current = () =>
    typeof selectedConversation === "undefined" ? null : selectedConversation;
  const whatsapp = () =>
    String(
      current()?.channel ?? current()?.channelAccount?.channel ?? "",
    ).toUpperCase() === "WHATSAPP";
  const blocked = () =>
    whatsapp() &&
    (id !== String(current()?.id) ||
      !state?.canSendText ||
      Date.now() >= deadline);
  const locked = new Map();
  function render() {
    const active = whatsapp(),
      lock = blocked(),
      note = $("message-form")?.dataset.mode === "note";
    const status = $("wa-window-status"),
      notice = $("wa-window-notice"),
      button = $("wa-template-open");
    if (!status || !notice || !button) return;
    status.hidden = !active;
    button.hidden = !active;
    button.disabled = sending || composerSending;
    notice.hidden = !active || !lock || note;
    const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    status.dataset.state = lock ? "closed" : seconds < 3600 ? "soon" : "open";
    status.textContent = !state
      ? "Checking / unavailable"
      : lock
        ? "Window expired"
        : "Reply window · " +
          [
            Math.floor(seconds / 3600),
            Math.floor(seconds / 60) % 60,
            seconds % 60,
          ]
            .map((n) => String(n).padStart(2, "0"))
            .join(":");
    notice.textContent = state
      ? "Regular replies are unavailable. Select an approved template; wait for the customer to reply."
      : "Unable to confirm the messaging window. Regular replies are temporarily disabled.";
    const shouldLock = active && lock && !note;
    $("message-form")?.classList.toggle("wa-locked", shouldLock);
    for (const key of [
      "send-message-button",
      "follow-up-message-button",
      "attachment-button",
      "voice-button",
      "emoji-button",
      "voice-send-button",
    ]) {
      const el = $(key);
      if (!el) continue;
      if (shouldLock) {
        if (!locked.has(el)) locked.set(el, el.disabled);
        el.disabled = true;
      } else if (locked.has(el)) {
        if (!composerSending) el.disabled = locked.get(el);
        locked.delete(el);
      }
    }
    const editor = $("message-editor")?.querySelector(".ql-editor");
    if (editor && shouldLock) {
      if (!locked.has(editor))
        locked.set(editor, editor.getAttribute("contenteditable"));
      editor.setAttribute("contenteditable", "false");
    } else if (editor && locked.has(editor)) {
      if (!composerSending)
        editor.setAttribute("contenteditable", locked.get(editor) ?? "true");
      locked.delete(editor);
    }
  }
  async function refresh() {
    const next = String(current()?.id ?? "");
    const ticket = ++seq;
    if (id !== next) {
      id = next;
      state = null;
      deadline = 0;
      if (!sending) $("wa-template-dialog")?.close();
    }
    if (!whatsapp()) {
      state = null;
      render();
      return;
    }
    render();
    try {
      const started = Date.now();
      const result = await api(
        `/meta/conversations/${encodeURIComponent(next)}/messaging-window`,
      );
      if (ticket !== seq || next !== String(current()?.id)) return;
      state = result.data;
      deadline =
        started + Math.max(0, Number(state.remainingSeconds) - 60) * 1000;
    } catch (e) {
      if (ticket === seq) {
        state = null;
        deadline = 0;
      }
    }
    render();
  }
  function schedule() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(refresh, 200);
  }
  function templateFields() {
    const t = templates[Number($("wa-template-select").value)];
    fields = [];
    $("wa-template-fields").replaceChildren();
    $("wa-template-send").disabled = true;
    if (!t) {
      $("wa-template-preview").textContent = "";
      return;
    }
    let supported = t.parameter_format !== "NAMED";
    for (const c of t.components ?? []) {
      if (c.type === "HEADER" && c.format !== "TEXT") supported = false;
      if (
        c.type === "BUTTONS" &&
        (c.buttons ?? []).some(
          (b) =>
            !["QUICK_REPLY", "URL", "PHONE_NUMBER"].includes(b.type) ||
            /\{\{/.test(b.url ?? ""),
        )
      )
        supported = false;
      if (!["HEADER", "BODY", "FOOTER", "BUTTONS"].includes(c.type))
        supported = false;
      const text = c.text ?? "";
      const matches = [...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) =>
        Number(m[1]),
      );
      if (/\{\{/.test(text.replace(/\{\{\s*\d+\s*\}\}/g, "")))
        supported = false;
      if (matches.length && !["HEADER", "BODY"].includes(c.type))
        supported = false;
      const nums = [...new Set(matches)].sort((a, b) => a - b);
      if (nums.some((n, i) => n !== i + 1)) supported = false;
      for (const n of nums) {
        const label = document.createElement("label");
        label.textContent = `${c.type} variable ${n}`;
        const input = document.createElement("input");
        input.className = "form-control";
        input.required = true;
        input.maxLength = 1024;
        label.append(input);
        $("wa-template-fields").append(label);
        fields.push({ type: c.type.toLowerCase(), n, input });
        input.addEventListener("input", preview);
      }
    }
    $("wa-template-status").textContent = supported
      ? ""
      : "This template requires unsupported media, named variables or dynamic buttons.";
    $("wa-template-send").disabled = !supported;
    preview();
  }
  function preview() {
    const t = templates[Number($("wa-template-select").value)];
    $("wa-template-preview").textContent = (t?.components ?? [])
      .map((c) =>
        (c.text ?? "").replace(
          /\{\{\s*(\d+)\s*\}\}/g,
          (m, n) =>
            fields.find(
              (f) => f.type === c.type.toLowerCase() && f.n === Number(n),
            )?.input.value || m,
        ),
      )
      .filter(Boolean)
      .join("\n\n");
  }

  async function open() {
    if (!whatsapp() || composerSending || sending) return;
    const selected = String(current().id);
    const dialog = $("wa-template-dialog");
    dialog.dataset.conversationId = selected;
    dialog.showModal();
    templates = [];
    $("wa-template-select").replaceChildren();
    $("wa-template-fields").replaceChildren();
    $("wa-template-preview").textContent = "";
    $("wa-template-send").disabled = true;
    $("wa-template-status").textContent = "Loading approved templates…";
    try {
      const result = await api(
        `/meta/conversations/${encodeURIComponent(selected)}/templates`,
      );
      if (
        !dialog.open ||
        dialog.dataset.conversationId !== selected ||
        String(current()?.id) !== selected
      )
        return;
      templates = result.data ?? [];
      templates.forEach((t, i) =>
        $("wa-template-select").add(
          new Option(`${t.name} (${t.language})`, String(i)),
        ),
      );
      templateFields();
      if (!templates.length)
        $("wa-template-status").textContent = "No approved templates found.";
    } catch (e) {
      $("wa-template-status").textContent = e.message;
    }
  }

  async function send(event) {
    event.preventDefault();
    const dialog = $("wa-template-dialog"),
      c = current(),
      t = templates[Number($("wa-template-select").value)];
    if (
      sending ||
      composerSending ||
      !t ||
      $("wa-template-send").disabled ||
      String(c?.id) !== dialog.dataset.conversationId
    )
      return;
    if (!c.contact?.phone || !c.channelAccountId) {
      $("wa-template-status").textContent =
        "Conversation has no phone or channel account.";
      return;
    }
    const components = ["header", "body"]
      .map((type) => ({
        type,
        parameters: fields
          .filter((f) => f.type === type)
          .map((f) => ({ type: "text", text: f.input.value.trim() })),
      }))
      .filter((c) => c.parameters.length);
    if (components.some((c) => c.parameters.some((p) => !p.text))) return;
    sending = true;
    composerSending = true;
    $("wa-template-send").disabled = true;
    $("wa-template-close").disabled = true;
    try {
      await api("/whatsapp/start-conversation", {
        method: "POST",
        body: JSON.stringify({
          conversationId: c.id,
          channelAccountId: c.channelAccountId,
          phone: c.contact.phone,
          mode: "TEMPLATE",
          templateName: t.name,
          templateLanguage: t.language,
          templateComponents: components,
        }),
      });
      dialog.close();
      toast("Template sent. Waiting for customer reply.", "success");
      await openConversation(c.id);
      await loadConversations();
    } catch (e) {
      $("wa-template-status").textContent = e.message;
    } finally {
      sending = false;
      composerSending = false;
      $("wa-template-close").disabled = false;
      $("wa-template-send").disabled = false;
      refresh();
    }
  }

  function init() {
    if (!$("wa-template-dialog")) return;
    $("wa-template-open").addEventListener("click", open);
    $("wa-template-close").addEventListener("click", () => {
      if (!sending) $("wa-template-dialog").close();
    });
    $("wa-template-dialog").addEventListener("cancel", (e) => {
      if (sending) e.preventDefault();
    });
    $("wa-template-select").addEventListener("change", templateFields);
    $("wa-template-form").addEventListener("submit", send);
    window.addEventListener("bevatel:conversation-selected", refresh);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) schedule();
    });
    document.addEventListener("click", (e) => {
      if (e.target.closest(".composer-mode")) queueMicrotask(render);
    });
    setInterval(render, 1000);
    refresh();
  }

  window.BevatelWhatsAppWindow = { refresh: schedule, blocked };
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", init);
  else init();
})();
