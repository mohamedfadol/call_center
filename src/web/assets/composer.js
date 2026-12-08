(() => {
  "use strict";
  let quill = null;
  let emojiPicker = null;
  const MAX_LENGTH = 4000;
  const emojis = [
    "😀",
    "😁",
    "😂",
    "🤣",
    "😊",
    "😍",
    "🥰",
    "😘",
    "😎",
    "🤔",
    "😢",
    "😭",
    "😡",
    "👍",
    "👎",
    "👏",
    "🙏",
    "❤️",
    "🔥",
    "🎉",
    "✅",
    "❌",
    "💯",
    "👋",
    "💬",
    "📞",
    "📧",
    "📦",
    "🚀",
    "⭐",
  ];
  const byId = (id) => document.getElementById(id);

  function showError(message) {
    if (window.BevatelToast?.error) {
      window.BevatelToast.error(message);
    } else {
      console.error(message);
    }
  }

  const escapeWhatsApp = (value) => value;

  function whatsappText(delta) {
    let output = "";
    let active = null;
    const markers = { bold: "*", italic: "_", strike: "~", code: "`" };
    const append = (text, attrs = {}) => {
      const styles = ["bold", "italic", "strike", "code"].filter(
        (k) => attrs[k],
      );
      const signature = styles.join("|");
      if (active?.signature !== signature) {
        if (active)
          output += [...active.styles]
            .reverse()
            .map((k) => markers[k])
            .join("");
        if (styles.length) output += styles.map((k) => markers[k]).join("");
        active = { signature, styles };
      }
      output += text;
    };
    for (const op of delta.ops ?? []) {
      if (typeof op.insert !== "string") continue;
      const parts = op.insert.split(/(\n)/);
      for (const part of parts) {
        if (!part) continue;
        if (part === "\n") {
          if (active?.styles?.length)
            output += [...active.styles]
              .reverse()
              .map((k) => markers[k])
              .join("");
          active = null;
          output += "\n";
        } else append(part, op.attributes || {});
      }
    }
    if (active?.styles?.length)
      output += [...active.styles]
        .reverse()
        .map((k) => markers[k])
        .join("");
    return output.replace(/\n$/, "");
  }

  function sync() {
    if (!quill) return;
    const plain = quill.getText().replace(/\n$/, "");
    const input = byId("message-input");
    if (input) {
      input.value = plain;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    const counter = byId("composer-character-count");
    if (counter) counter.textContent = `${plain.length} / ${MAX_LENGTH}`;
  }
  function insertEmoji(emoji) {
    if (!quill) return;
    const range = quill.getSelection(true);
    const index = range?.index ?? Math.max(0, quill.getLength() - 1);
    quill.insertText(index, emoji, "user");
    quill.setSelection(index + emoji.length, 0, "silent");
    quill.focus();
    sync();
  }
  function setupEmoji() {
    const button = byId("emoji-button");
    const form = byId("message-form");
    if (!button || !form) return;
    emojiPicker = document.createElement("div");
    emojiPicker.id = "bevatel-emoji-picker";
    emojiPicker.hidden = true;
    emojiPicker.setAttribute("aria-label", "Choose emoji");
    for (const emoji of emojis) {
      const option = document.createElement("button");
      option.type = "button";
      option.textContent = emoji;
      option.addEventListener("click", () => {
        insertEmoji(emoji);
        emojiPicker.hidden = true;
      });
      emojiPicker.appendChild(option);
    }
    const toolbar = form.querySelector(".composer-bottom-toolbar");
    (toolbar || form).appendChild(emojiPicker);
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      emojiPicker.hidden = !emojiPicker.hidden;
    });
    document.addEventListener("click", (event) => {
      if (!emojiPicker.contains(event.target) && !button.contains(event.target))
        emojiPicker.hidden = true;
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") emojiPicker.hidden = true;
    });
  }
  function setupModes() {
    const form = byId("message-form");
    const send = byId("send-message-button");
    const tabs = [...form.querySelectorAll(".composer-mode")];
    form.dataset.mode = "reply";
    tabs.forEach((button) =>
      button.addEventListener("click", () => {
        const note = button.dataset.mode === "note";
        form.dataset.mode = note ? "note" : "reply";
        tabs.forEach((tab) => tab.classList.toggle("active", tab === button));
        if (send) {
          send.disabled = note;
          send.title = note
            ? "Internal notes require a separate backend API"
            : "";
        }
        const followUp = byId("follow-up-message-button");
        if (followUp) followUp.disabled = note;
        quill.root.dataset.placeholder = note
          ? "Internal notes are not available yet"
          : "Type a message...";
        quill.focus();
      }),
    );
  }
  function initialize() {
    const form = byId("message-form");
    const editor = byId("message-editor");
    if (!form || !editor || form.dataset.quillInitialized) return;
    if (typeof Quill === "undefined") {
      showError("Message editor failed to load. Please refresh the page.");
      return;
    }
    form.dataset.quillInitialized = "true";
    quill = new Quill(editor, {
      theme: "snow",
      placeholder: "Type a message...",
      modules: {
        toolbar: { container: "#bevatel-quill-toolbar" },
        keyboard: {
          bindings: {
            sendMessage: {
              key: "Enter",
              shiftKey: false,
              handler: () => {
                if (!quill.isEnabled()) {
                  return false;
                }
                if (form.dataset.mode === "note") {
                  showError("Internal notes are not available yet");
                  return false;
                }
                const message = quill.getText().trim();
                if (!message) {
                  showError("Please enter a message");
                  return false;
                }
                sync();
                form.requestSubmit();
                return false;
              },
            },
          },
        },
      },
      formats: ["bold", "italic", "strike", "list", "link"],
    });
    let characterLimitNotified = false;
    quill.on("text-change", () => {
      const length = quill.getLength() - 1;
      if (length > MAX_LENGTH) {
        quill.deleteText(MAX_LENGTH, length - MAX_LENGTH, "silent");

        if (!characterLimitNotified) {
          showError(`Message cannot exceed ${MAX_LENGTH} characters`);
          characterLimitNotified = true;
        }
      } else {
        characterLimitNotified = false;
      }
      sync();
    });
    form.addEventListener("submit", sync, true);
    setupEmoji();
    setupModes();
    sync();
  }
  window.BevatelComposer = {
    init: initialize,
    getTextForChannel(channel) {
      if (!quill) return byId("message-input")?.value ?? "";
      const normalized = String(channel || "").toUpperCase();
      if (normalized === "WHATSAPP")
        return escapeWhatsApp(whatsappText(quill.getContents()));
      return quill.getText().replace(/\n$/, "");
    },
    clear() {
      if (quill) {
        quill.setText("");
        sync();
      }
    },
    focus() {
      quill?.focus();
    },
    setEnabled(enabled) {
      quill?.enable(Boolean(enabled));
    },
  };
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", initialize);
  else initialize();
})();
