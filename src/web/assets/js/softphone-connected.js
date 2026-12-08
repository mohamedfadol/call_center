(() => {
  "use strict";
  const connectionId = new URLSearchParams(location.search).get("connectionId");
  if (!connectionId) return;
  const sessionToken = localStorage.getItem("bevatel_token");
  const sessionValid = () => Boolean(sessionToken && sessionToken === localStorage.getItem("bevatel_token"));
  const $ = (id) => document.getElementById(id);
  const phone = window.BevatelSoftphone?.phone;
  if (!phone) {
    console.error("[Tiara Group SIP] Phone unavailable");
    return;
  }
  let loading = false,
    connecting = false,
    manuallyDisconnected = false;
  let retryTimer = null,
    retryDelay = 5000;
  const MAX_RETRY_DELAY = 60000;
  function notice(message, error = false) {
    const el = $("sip-provisioning-notice");
    if (!el) return;
    el.textContent = message;
    el.style.color = error ? "#b91c1c" : "#475569";
  }
  function notifyParent(status) {
    if (window.parent === window) return;
    window.parent.postMessage(
      {
        type: "BEVATEL_SIP_STATUS",
        connectionId,
        status,
        extension: $("sip-extension")?.value || null,
      },
      location.origin,
    );
  }
  function clearRetry() {
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
  }
  function scheduleRetry() {
    if (
      !sessionValid() ||
      manuallyDisconnected ||
      !navigator.onLine ||
      loading ||
      connecting ||
      retryTimer !== null
    )
      return;
    const delay = retryDelay;
    notice(`SIP disconnected. Retrying in ${delay / 1000}s...`);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (!manuallyDisconnected && navigator.onLine) void provision();
    }, delay);
    retryDelay = Math.min(retryDelay * 2, MAX_RETRY_DELAY);
  }
  function updateStatusBadge(status) {
    const badge = $("sip-status");
    if (!badge) return;
    const normalized = String(status || "").toUpperCase();
    badge.classList.remove(
      "text-bg-secondary",
      "text-bg-success",
      "text-bg-warning",
      "text-bg-danger",
    );
    switch (normalized) {
      case "REGISTERED":
        badge.textContent = "Registered";
        badge.classList.add("text-bg-success");
        break;
      case "CONNECTING":
      case "REGISTERING":
        badge.textContent = "Connecting";
        badge.classList.add("text-bg-warning");
        break;
      case "ERROR":
        badge.textContent = "Error";
        badge.classList.add("text-bg-danger");
        break;
      default:
        badge.textContent = "Disconnected";
        badge.classList.add("text-bg-secondary");
    }
  }
  function handleProvisioningState(state) {
    const status = String(state?.status || "").toUpperCase();
    if (["INCOMING", "OUTGOING", "IN_CALL"].includes(status)) {
      connecting = false;
      clearRetry();
      notifyParent("registered");
      return;
    }
    updateStatusBadge(status);
    if (status === "REGISTERED") {
      connecting = false;
      retryDelay = 5000;
      clearRetry();
      notice("");
      // notice('SIP extension registered successfully.');
      notifyParent("registered");
    } else if (status === "DISCONNECTED" || status === "ERROR") {
      connecting = false;
      notifyParent("disconnected");
      scheduleRetry();
    }
  }

  phone.subscribe((state) => {
    try {
      window.BevatelSoftphoneUIStateHandler?.(state);
    } catch (error) {
      console.error("[Tiara Group SIP] UI listener failed", error);
    }
    handleProvisioningState(state);
  });
  async function provision() {
    if (!sessionValid() || loading || connecting || manuallyDisconnected || !navigator.onLine)
      return;
    if (phone.registered === true) {
      handleProvisioningState({ status: "REGISTERED" });
      return;
    }
    loading = true;
    const connectButton = $("sip-connect");
    if (!connectButton) {
      loading = false;
      return;
    }
    connectButton.dataset.provisioning = "loading";
    connectButton.disabled = true;
    notice("Loading your assigned SIP extension...");
    try {
      if (typeof window.apiRequest !== "function")
        throw new Error("Shared API client unavailable");
      let data = null;
      try {
        if (window.parent !== window)
          data = window.parent.BevatelTakeSipProvision?.(window, connectionId);
      } catch (_) { /* standalone or inaccessible parent */ }
      if (!data) {
        const response = await window.apiRequest(
          "/api/sip/agent/me?connectionId=" + encodeURIComponent(connectionId),
          { auth: true, showErrors: false, redirectOnUnauthorized: false, cache: "no-store" },
        );
        data = response?.data;
      }
      if (!sessionValid() || manuallyDisconnected) return;
      if (
        !data?.websocketUrl ||
        !data?.sipDomain ||
        !data?.extension ||
        !data?.authorizationPassword
      )
        throw new Error("Your SIP assignment is incomplete");
      $("sip-websocket").value = data.websocketUrl;
      $("sip-domain").value = data.sipDomain;
      $("sip-extension").value = data.extension;
      window.BevatelSipCredentials = {
        authUsername: data.authUsername || data.extension,
        authorizationPassword: data.authorizationPassword,
      };
      if ($("sip-password")) $("sip-password").value = "";
      if ($("sip-selected-connection"))
        $("sip-selected-connection").textContent =
          `${data.name || "PBX"} · ${data.extension}`;
      connectButton.dataset.provisioning = "ready";
      connectButton.disabled = false;
      notice("Registering SIP extension...");
      connecting = true;
      connectButton.click();
    } catch (error) {
      connecting = false;
      connectButton.dataset.provisioning = "error";
      connectButton.disabled = true;
      notice(
        "Could not load SIP assignment: " + (error?.message || error),
        true,
      );
      loading = false;
      if (
        error?.status !== 401 && error?.status !== 403 &&
        !/unauthorized|forbidden|not assigned|403|401/i.test(
          String(error?.message || ""),
        )
      )
        scheduleRetry();
    } finally {
      loading = false;
    }
  }
  window.addEventListener("storage", () => {
    if (sessionValid()) return;
    manuallyDisconnected = true;
    clearRetry();
    $("sip-disconnect")?.click();
    delete window.BevatelSipCredentials;
  });
  $("sip-disconnect")?.addEventListener("click", () => {
    manuallyDisconnected = true;
    connecting = false;
    clearRetry();
  });
  window.addEventListener("message", (event) => {
    if (event.origin !== location.origin || event.source !== window.parent)
      return;
    const data = event.data;
    if (
      !data ||
      data.type !== "BEVATEL_PHONE_ACTION" ||
      data.connectionId !== connectionId
    )
      return;
    if (data.action === "DISCONNECT") {
      manuallyDisconnected = true;
      connecting = false;
      clearRetry();
      $("sip-disconnect")?.click();
    } else if (data.action === "REGISTER") {
      manuallyDisconnected = false;
      clearRetry();
      retryDelay = 5000;
      void provision();
    }
  });
  if (window.parent !== window) {
    window.parent.postMessage(
      { type: "BEVATEL_PHONE_READY", connectionId },
      location.origin,
    );
  }
  $("sip-connect")?.addEventListener("click", () => {
    manuallyDisconnected = false;
  });
  window.addEventListener("online", () => {
    if (!manuallyDisconnected) {
      clearRetry();
      void provision();
    }
  });
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", () => void provision(), {
      once: true,
    });
  else void provision();
})();
