(() => {
  "use strict";
  const owner = document.documentElement.dataset.phoneWindow === "true";
  const token = localStorage.getItem("bevatel_token");
  const valid = () =>
    Boolean(token && localStorage.getItem("bevatel_token") === token);
  const channel =
    typeof BroadcastChannel === "function"
      ? new BroadcastChannel("bevatel-phone-v10")
      : null;
  const statuses = new Set([
    "REGISTERED",
    "DISCONNECTED",
    "CONNECTING",
    "REGISTERING",
    "ERROR",
    "UNREGISTERED",
  ]);
  const calls = new Set(["", "INCOMING", "OUTGOING", "IN_CALL"]);
  let state = { status: "DISCONNECTED", call: "" };
  let held = false,
    stopped = false,
    lastSeen = 0;
  const send = (data) => {
    if (valid()) channel?.postMessage(data);
  };
  if (owner) {
    const notice = document.getElementById("bv-owner-notice");
    const publish = (status = state.status, call = state.call) => {
      if (!held || stopped || !valid()) return;
      state = {
        status: statuses.has(status) ? status : "DISCONNECTED",
        call: calls.has(call) ? call : "",
      };
      send({ type: "STATE", ...state });
    };
    function stop() {
      stopped = true;
      document.getElementById("bv-phone-frame")?.remove();
      document.getElementById("bv-global-phone-panel")?.remove();
      notice.hidden = false;
      notice.textContent =
        "Session ended. Close this window and sign in again.";
      channel?.close();
      if (window.BevatelDesktopPhone) window.BevatelDesktopPhone.stop();
      else window.close();
    }
    window.addEventListener("storage", () => {
      if (!valid()) stop();
    });
    channel?.addEventListener("message", (e) => {
      if (!held || stopped || !valid()) return;
      if (e.data?.type === "REQUEST_STATE") publish();
      if (e.data?.type === "SHOW_PHONE") window.BevatelShowPhone?.();
    });
    window.BevatelPhoneOwner = {
      authorized: () => held && !stopped && valid(),
      publish,
      start(init) {
        if (!valid() || !channel || !navigator.locks) {
          notice.textContent =
            "Sign in and use a browser supporting Web Locks and BroadcastChannel.";
          return;
        }
        navigator.locks
          .request(
            "bevatel-sip-owner-v10",
            { ifAvailable: true },
            async (lock) => {
              if (!lock) {
                notice.textContent =
                  "A softphone window is already running. Return to that window.";
                return;
              }
              if (!valid()) return;
              held = true;
              notice.hidden = true;
              init();
              publish();
              await new Promise(() => {});
            },
          )
          .catch(() => {
            notice.hidden = false;
            notice.textContent = "Unable to acquire phone ownership.";
          });
      },
    };
    setInterval(() => {
      if (!valid()) {
        if (!stopped) stop();
      } else publish();
    }, 2000);
    window.addEventListener("beforeunload", (e) => {
      if (state.call && !stopped) {
        e.preventDefault();
        e.returnValue = "";
      }
    });
    return;
  }
  if (!window.__bevatelPersistentShell) return;
  const trigger = document.createElement("button");
  trigger.id = "bv-global-phone-trigger";
  trigger.hidden = true;
  trigger.innerHTML = '<span id="bv-global-phone-label">Open softphone</span>';
  document.body.appendChild(trigger);
  function render() {
    trigger.dataset.status = state.status;
    trigger.dataset.call = state.call;
    trigger.firstElementChild.textContent =
      state.call === "INCOMING"
        ? "Incoming call!"
        : state.call === "IN_CALL"
          ? "On call"
          : state.call === "OUTGOING"
            ? "Calling..."
            : state.status === "REGISTERED"
              ? "Phone ready"
              : "Open softphone";
    window.BevatelPersistentPhone?.sync();
  }
  channel?.addEventListener("message", (e) => {
    const d = e.data;
    if (
      !valid() ||
      d?.type !== "STATE" ||
      !statuses.has(d.status) ||
      !calls.has(d.call)
    )
      return;
    lastSeen = Date.now();
    state = { status: d.status, call: d.call };
    render();
  });
  function open() {
    if (!valid()) return;
    if (!channel || !navigator.locks) {
      alert("This browser does not support independent softphone mode.");
      return;
    }
    const popup = window.open(
      "",
      "bevatel-independent-phone-v10",
      "popup=yes,width=360,height=620,toolbar=no,menubar=no,location=no,status=no,resizable=yes",
    );
    if (!popup) {
      send({ type: "SHOW_PHONE" });
      send({ type: "REQUEST_STATE" });
      if (Date.now() - lastSeen > 12000)
        alert("Allow popups for Bevatel, then click Softphone again.");
      return;
    }
    try {
      if (popup.location.href === "about:blank")
        popup.location.replace("/admin/softphone-window.html");
      popup.focus();
      popup.BevatelShowPhone?.();
    } catch (_) {
      alert("Open the existing softphone window manually.");
    }
    send({ type: "SHOW_PHONE" });
    send({ type: "REQUEST_STATE" });
  }
  window.BevatelIndependentPhone = { open };
  window.BevatelPersistentPhone.toggle = open;
  render();
  send({ type: "REQUEST_STATE" });
  setInterval(() => {
    if (!valid() || Date.now() - lastSeen > 12000) {
      state = { status: "DISCONNECTED", call: "" };
      render();
    }
    if (valid()) send({ type: "REQUEST_STATE" });
  }, 3000);
})();
