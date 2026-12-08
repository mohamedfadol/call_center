(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (v) =>
    String(v ?? "").replace(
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
  const time = (date) =>
    new Date(date).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
  const now = Date.now();
  const ago = (minutes) => new Date(now - minutes * 60000).toISOString();

  const conversations = [
    {
      id: "demo-ig-101",
      name: "Mohamed Fadl El Bary",
      channel: "INSTAGRAM",
      account: "Prifit fitness",
      status: "OPEN",
      unread: 2,
      email: "",
      phone: "",
      messages: [
        { id: "m1", direction: "INBOUND", body: "Test", createdAt: ago(118) },
        {
          id: "m2",
          direction: "OUTBOUND",
          body: "Test received",
          createdAt: ago(107),
        },
        {
          id: "m3",
          direction: "INBOUND",
          body: "One test",
          createdAt: ago(102),
        },
        {
          id: "m4",
          direction: "INBOUND",
          body: "Ok just test",
          createdAt: ago(75),
        },
        { id: "m5", direction: "INBOUND", body: "Yes", createdAt: ago(74) },
        {
          id: "e1",
          kind: "event",
          body: "Conversation was marked resolved by saleh s",
          createdAt: ago(63),
        },
        { id: "m6", direction: "INBOUND", body: "Test", createdAt: ago(59) },
        {
          id: "e2",
          kind: "event",
          body: "System reopened the conversation due to a new incoming message.",
          createdAt: ago(59),
        },
        {
          id: "m7",
          direction: "OUTBOUND",
          body: "Test received",
          createdAt: ago(50),
        },
      ],
    },
    {
      id: "demo-wa-102",
      name: "Sarah Ahmed",
      channel: "WHATSAPP",
      account: "Support WhatsApp",
      status: "OPEN",
      unread: 1,
      email: "",
      phone: "+966 5X XXX XXXX",
      messages: [
        {
          id: "w1",
          direction: "INBOUND",
          body: "Hello, I need help with my order.",
          createdAt: ago(21),
        },
      ],
    },
    {
      id: "demo-fb-103",
      name: "Omar Hassan",
      channel: "FACEBOOK",
      account: "Facebook Page",
      status: "RESOLVED",
      unread: 0,
      email: "",
      phone: "",
      messages: [
        {
          id: "f1",
          direction: "INBOUND",
          body: "Thank you for your support!",
          createdAt: ago(185),
        },
      ],
    },
  ];

  let selectedId =
    new URLSearchParams(location.search).get("conversationId") ||
    conversations[0].id;

  let mode = "reply",
    files = [],
    activeFilter = "all",
    voiceRecorder = null,
    voiceChunks = [],
    toastTimer;
  const editor = $("messageEditor");
  const current = () => conversations.find((c) => c.id === selectedId);

  function toast(message) {
    const el = $("toast");
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
  }

  function initials(name) {
    return name
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => s[0])
      .join("")
      .toUpperCase();
  }

  function channelIcon(c) {
    return { INSTAGRAM: "📸", WHATSAPP: "🟢", FACEBOOK: "🔵" }[c] || "💬";
  }

  function safeMessageHtml(body) {
    return escapeHtml(body).replace(/\n/g, "<br>");
  }

  function renderConversations() {
    const q = $("conversationSearch").value.trim().toLowerCase();
    const list = conversations.filter(
      (c) =>
        (!q ||
          c.name.toLowerCase().includes(q) ||
          c.account.toLowerCase().includes(q)) &&
        (activeFilter === "all" ||
          (activeFilter === "unread" && c.unread > 0) ||
          (activeFilter === "open" && c.status === "OPEN")),
    );
    $("conversationCount").textContent = conversations.length;
    $("conversationList").innerHTML =
      list
        .map((c) => {
          const last = c.messages.filter((m) => !m.kind).at(-1);
          return `<button class="conversation-item ${c.id === selectedId ? "active" : ""}" data-id="${escapeHtml(c.id)}"><span class="avatar">${escapeHtml(initials(c.name))}</span><span class="preview"><strong>${escapeHtml(c.name)}</strong><p>${channelIcon(c.channel)} ${escapeHtml(last?.body || "No messages")}</p>${c.unread ? `<span class="unread">${c.unread} new</span>` : ""}</span><time>${last ? time(last.createdAt) : ""}</time></button>`;
        })
        .join("") ||
      '<p style="padding:16px;color:#889">No conversations found.</p>';
  }

  function renderMessages() {
    const c = current();
    if (!c) return;
    $("messageList").innerHTML = c.messages
      .map((m) => {
        const stamp = `<time>${time(m.createdAt)}</time>`;
        if (m.kind === "event")
          return `<div class="event-row"><div class="event-bubble">
        ${escapeHtml(m.body)}
         ${stamp}
        </div></div>`;
        if (m.kind === "note")
          return `<div class="note-row">
        <div class="note-bubble">🔒 ${safeMessageHtml(m.body)} ${stamp}
        </div></div>`;
        return `<div class="message-row ${m.direction === "OUTBOUND" ? "outbound" : "inbound"}"><div class="bubble"><div class="body">${safeMessageHtml(m.body)}</div>${stamp}</div>${m.direction === "OUTBOUND" ? '<span class="avatar">MS</span>' : ""}</div>`;
      })
      .join("");
    $("chatContent").scrollTop = $("chatContent").scrollHeight;
  }

  function selectConversation(id, updateUrl = true) {
    const c = conversations.find((x) => x.id === id);
    if (!c) {
      toast(
        "Conversation not found in this demo. Connect your conversation API to load it.",
      );
      return;
    }
    selectedId = id;

    window.dispatchEvent(
      new CustomEvent("bevatel:conversation-selected", {
        detail: {
          conversationId: id,
        },
      }),
    );
    c.unread = 0;
    $("headerName").textContent = c.name;
    $("headerAvatar").textContent = initials(c.name);
    $("headerChannel").textContent =
      `${channelIcon(c.channel)} ${c.channel === "FACEBOOK" ? "Messenger" : c.channel[0] + c.channel.slice(1).toLowerCase()}`;
    $("headerAccount").textContent = c.account;
    $("detailAvatar").textContent = initials(c.name);
    $("detailName").textContent = c.name;
    $("detailEmail").textContent = c.email || "Not Available";
    $("detailPhone").textContent = c.phone || "Not Available";
    updateResolveButton();
    renderConversations();
    renderMessages();
    $("inboxPanel").classList.remove("visible");
    if (updateUrl)
      history.replaceState(
        null,
        "",
        `?conversationId=${encodeURIComponent(id)}`,
      );
  }

  function updateResolveButton() {
    const resolved = current()?.status === "RESOLVED";
    $("resolveBtn").classList.toggle("resolved", resolved);
    $("resolveBtn").innerHTML = resolved
      ? "↺ <span>Reopen</span>"
      : "✓ <span>Resolve</span>";
  }
  function plainText() {
    return editor.innerText.replace(/\u00a0/g, " ").trim();
  }
  function updateSend() {
    $("sendButton").disabled = !plainText() && !files.length;
    $("attachmentLabel").textContent = files.length
      ? `${files.length} attachment${files.length === 1 ? "" : "s"}`
      : "";
  }
  function setMode(next) {
    mode = next;
    $("replyTab").classList.toggle("active", mode === "reply");
    $("noteTab").classList.toggle("active", mode === "note");
    document
      .querySelector(".composer")
      .classList.toggle("note-mode", mode === "note");
    $("sendButton").title =
      mode === "note" ? "Save private note" : "Send message";
    editor.focus();
  }
  function insertText(text) {
    editor.focus();
    document.execCommand("insertText", false, text);
    updateSend();
  }
  const canned = [
    {
      title: "Greeting",
      text: "Hello! Thank you for contacting us. How can I help you today?",
    },
    {
      title: "Follow up",
      text: "I am checking this for you and will update you shortly.",
    },
    {
      title: "Closing",
      text: "Is there anything else I can help you with today?",
    },
  ];
  function showCanned() {
    const menu = $("cannedMenu");
    menu.innerHTML = canned
      .map(
        (x, i) =>
          `<button data-canned="${i}"><strong>/${escapeHtml(x.title)}</strong><br><small>${escapeHtml(x.text)}</small></button>`,
      )
      .join("");
    menu.hidden = false;
    $("emojiMenu").hidden = true;
  }
  function hidePopups() {
    $("cannedMenu").hidden = true;
    $("emojiMenu").hidden = true;
  }
  function submitMessage() {
    const c = current();
    if (!c) return;
    const body = plainText();
    if (!body && !files.length) return;
    const attachmentNames = files.map((f) => f.name);
    const content = [body, ...attachmentNames.map((name) => `📎 ${name}`)]
      .filter(Boolean)
      .join("\n");
    const m = {
      id: `local-${Date.now()}`,
      direction: "OUTBOUND",
      kind: mode === "note" ? "note" : undefined,
      body: content,
      createdAt: new Date().toISOString(),
    };
    c.messages.push(m);
    editor.innerHTML = "";
    files = [];
    $("fileInput").value = "";
    $("attachmentPreview").hidden = true;
    updateSend();
    renderMessages();
    renderConversations();
    toast(
      mode === "note"
        ? "Private note saved locally"
        : "Demo message added. Connect the send API for delivery.",
    );
  }
  $("conversationList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-id]");
    if (b) selectConversation(b.dataset.id);
  });
  $("conversationSearch").addEventListener("input", renderConversations);
  document.querySelectorAll(".filter").forEach((b) =>
    b.addEventListener("click", () => {
      document
        .querySelectorAll(".filter")
        .forEach((x) => x.classList.remove("active"));
      b.classList.add("active");
      activeFilter = b.dataset.filter;
      renderConversations();
    }),
  );
  $("replyTab").addEventListener("click", () => setMode("reply"));
  $("noteTab").addEventListener("click", () => setMode("note"));
  $("sendButton").addEventListener("click", submitMessage);
  editor.addEventListener("input", () => {
    updateSend();
    if (plainText() === "/") showCanned();
    else if (!$("cannedMenu").hidden) $("cannedMenu").hidden = true;
  });
  editor.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submitMessage();
    }
    if (e.key === "Escape") hidePopups();
  });
  document.querySelectorAll("[data-command]").forEach((b) =>
    b.addEventListener("click", () => {
      editor.focus();
      document.execCommand(b.dataset.command, false, null);
      updateSend();
    }),
  );
  $("insertLink").addEventListener("click", () => {
    const url = prompt("Enter URL (https://...)");
    if (!url) return;
    try {
      const parsed = new URL(url);
      if (!["http:", "https:"].includes(parsed.protocol)) throw Error();
      editor.focus();
      document.execCommand("createLink", false, parsed.href);
    } catch {
      toast("Enter a valid http or https URL");
    }
  });
  $("clearFormatting").addEventListener("click", () => {
    editor.focus();
    document.execCommand("removeFormat", false, null);
  });
  $("expandComposer").addEventListener("click", () =>
    document.querySelector(".composer").classList.toggle("expanded"),
  );
  $("emojiButton").addEventListener("click", () => {
    const m = $("emojiMenu");
    m.innerHTML = ["😀", "😊", "👍", "❤️", "🎉", "🙏", "👋", "🔥", "💬", "✨"]
      .map((x) => `<button data-emoji="${x}">${x}</button>`)
      .join("");
    m.hidden = !m.hidden;
    $("cannedMenu").hidden = true;
  });
  $("emojiMenu").addEventListener("click", (e) => {
    const b = e.target.closest("[data-emoji]");
    if (b) {
      insertText(b.dataset.emoji);
      hidePopups();
    }
  });
  $("cannedButton").addEventListener("click", showCanned);
  $("cannedMenu").addEventListener("click", (e) => {
    const b = e.target.closest("[data-canned]");
    if (!b) return;
    editor.innerHTML = "";
    insertText(canned[Number(b.dataset.canned)].text);
    hidePopups();
  });
  $("attachButton").addEventListener("click", () => $("fileInput").click());
  $("fileInput").addEventListener("change", (e) => {
    files = [...e.target.files];
    $("attachmentPreview").hidden = !files.length;
    $("attachmentPreview").textContent = files.map((f) => f.name).join(" · ");
    updateSend();
    if (files.length)
      toast("Files selected. Upload requires your backend attachment API.");
  });
  $("magicButton").addEventListener("click", () =>
    insertText("Thank you for your message. I will be happy to help you."),
  );
  $("voiceButton").addEventListener("click", async () => {
    if (voiceRecorder && voiceRecorder.state === "recording") {
      voiceRecorder.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      toast("Voice recording is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceChunks = [];
      voiceRecorder = new MediaRecorder(stream);
      voiceRecorder.ondataavailable = (e) => {
        if (e.data.size) voiceChunks.push(e.data);
      };
      voiceRecorder.onstop = () => {
        const blob = new Blob(voiceChunks, { type: voiceRecorder.mimeType });
        const file = new File([blob], `voice-${Date.now()}.webm`, {
          type: blob.type,
        });
        files.push(file);
        $("attachmentPreview").hidden = false;
        $("attachmentPreview").textContent = files
          .map((f) => f.name)
          .join(" · ");
        updateSend();
        stream.getTracks().forEach((t) => t.stop());
        $("voiceButton").textContent = "🎙";
        toast("Voice recorded locally. Backend upload is required.");
      };
      voiceRecorder.start();
      $("voiceButton").textContent = "■";
      toast("Recording voice. Click microphone again to stop.");
    } catch (e) {
      toast(`Microphone unavailable: ${e.message}`);
    }
  });
  $("resolveBtn").addEventListener("click", () => {
    const c = current();
    c.status = c.status === "OPEN" ? "RESOLVED" : "OPEN";
    updateResolveButton();
    renderConversations();
    toast(
      `Conversation ${c.status.toLowerCase()} locally. Connect status API to persist.`,
    );
  });
  $("reopenButton").addEventListener("click", () => {
    current().status = "OPEN";
    updateResolveButton();
    toast("Conversation reopened locally.");
  });
  $("assignButton").addEventListener("click", () => {
    $("assignedAgent").textContent = "You";
    toast("Assigned locally. Connect assignment API to persist.");
  });
  $("editContact").addEventListener("click", () =>
    toast("Connect your contact edit modal here."),
  );
  $("deleteContact").addEventListener("click", () =>
    toast("Contact deletion is intentionally disabled in this demo."),
  );
  function toggleDetails() {
    $("detailsPanel").classList.toggle("visible");
    if (innerWidth > 1120) {
      const visible = $("detailsPanel").style.display !== "none";
      $("detailsPanel").style.display = visible ? "none" : "block";
      document.querySelector(".app").style.gridTemplateColumns = visible
        ? "292px minmax(360px,1fr)"
        : "292px minmax(360px,1fr) 285px";
    }
  }
  $("toggleDetails").addEventListener("click", toggleDetails);
  $("toggleDetailsInline").addEventListener("click", toggleDetails);
  $("toggleInbox").addEventListener("click", () =>
    $("inboxPanel").classList.toggle("visible"),
  );
  $("soundBtn").addEventListener("click", () =>
    toast("Sound preference can be connected to your app settings."),
  );
  window.bevatelConversationUI = {
    selectConversation,
    receiveMessage(message) {
      const c = conversations.find((x) => x.id === message.conversationId);
      if (!c) return;
      if (c.messages.some((m) => m.id === message.id)) return;
      c.messages.push(message);
      if (c.id !== selectedId) c.unread++;
      renderConversations();
      if (c.id === selectedId) renderMessages();
    },
    setConversations(data) {
      if (!Array.isArray(data)) return;
      conversations.splice(0, conversations.length, ...data);
      if (conversations.length)
        selectConversation(
          conversations.some((c) => c.id === selectedId)
            ? selectedId
            : conversations[0].id,
          false,
        );
    },
  };
  selectConversation(
    conversations.some((c) => c.id === selectedId)
      ? selectedId
      : conversations[0].id,
    false,
  );
  updateSend();
})();
