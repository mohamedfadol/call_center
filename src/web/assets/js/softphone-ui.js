(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const requiredIds = [
    "sip-status",
    "sip-notice",
    "sip-websocket",
    "sip-domain",
    "sip-extension",
    "sip-password",
    "sip-number",
    "sip-audio",
    "sip-connect",
    "sip-disconnect",
    "sip-call",
    "sip-clear",
    "sip-answer",
    "sip-reject",
    "sip-hangup",
    "sip-mute",
    "sip-incoming",
    "sip-dialer",
    "sip-audio-enable",
    "sip-notify",
    "sip-hold",
  ];

  const missing = requiredIds.filter((id) => !$(id));
  if (missing.length) {
    console.error("[Fadol Softphone] Missing HTML elements:", missing);
    return;
  }

  if (
    !window.BevatelSoftphone ||
    typeof window.BevatelSoftphone.create !== "function"
  ) {
    console.error("[Fadol Softphone] Service bundle not available.");
    $("sip-notice").textContent = "Softphone service failed to load.";
    return;
  }

  const phone = window.BevatelSoftphone.create();
  const statusEl = $("sip-status");
  const noticeEl = $("sip-notice");
  const numberEl = $("sip-number");
  const passwordEl = $("sip-password");
  const audioEl = $("sip-audio");

  let ringtoneContext = null;
  let ringtoneTimer = null;
  let ringtoneActive = false;

  async function playIncomingRingtone() {
    if (ringtoneActive) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      console.warn("[Softphone] Web Audio API unsupported");
      return;
    }
    ringtoneActive = true;
    try {
      if (!ringtoneContext || ringtoneContext.state === "closed") {
        ringtoneContext = new AudioContextClass();
      }
      await ringtoneContext.resume();
      if (ringtoneContext.state !== "running") {
        ringtoneActive = false;
        notice("Enable sound to hear incoming calls.", true);
        return;
      }
      if (!ringtoneActive) return;
      function ring() {
        if (!ringtoneActive || ringtoneContext.state !== "running") {
          return;
        }
        const ctx = ringtoneContext;
        const now = ctx.currentTime;
        [440, 480].forEach((frequency) => {
          const oscillator = ctx.createOscillator();
          const gain = ctx.createGain();
          oscillator.type = "sine";
          oscillator.frequency.value = frequency;
          gain.gain.setValueAtTime(0.0001, now);
          gain.gain.exponentialRampToValueAtTime(0.12, now + 0.03);
          gain.gain.setValueAtTime(0.12, now + 0.7);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.8);
          oscillator.connect(gain);
          gain.connect(ctx.destination);
          oscillator.start(now);
          oscillator.stop(now + 0.82);
        });
      }

      ring();
      ringtoneTimer = window.setInterval(ring, 3000);
      // console.log("[Softphone] Incoming ringtone started");
    } catch (error) {
      ringtoneActive = false;
      console.error("[Softphone] Ringtone error:", error);
    }
  }

  async function unlockRingtoneAudio() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      if (!ringtoneContext || ringtoneContext.state === "closed") {
        ringtoneContext = new AudioContextClass();
      }

      await ringtoneContext.resume();
      // console.log("[Softphone] Audio state:",ringtoneContext.state);
    } catch (error) {
      console.warn("[Softphone] Audio unlock failed:", error);
    }
  }
  document.addEventListener("pointerdown", unlockRingtoneAudio, { once: true });

  function stopIncomingRingtone() {
    ringtoneActive = false;
    if (ringtoneTimer !== null) {
      clearInterval(ringtoneTimer);
      ringtoneTimer = null;
    }

    if (ringtoneContext) {
      void ringtoneContext.close().catch(() => {});
      ringtoneContext = null;
    }
  }

  let busy = false;

  let currentState = {
    status: "DISCONNECTED",
    remoteNumber: "",
    remoteName: null,
    ringGroupName: null,
    muted: false,
    held: false,
    error: null,
  };

  let incomingCallDetails = null;
  let incomingLookupVersion = 0;
  const incomingDetailsEl = document.createElement("div");
  incomingDetailsEl.id = "sip-incoming-details";
  incomingDetailsEl.className = "sip-incoming-details";
  incomingDetailsEl.hidden = true;
  incomingDetailsEl.innerHTML = `
    <div class="sip-caller-name" id="sip-caller-name"></div>
    <div class="sip-caller-number" id="sip-caller-number"></div>
    <div class="sip-ring-group" id="sip-ring-group"></div>
  `;

  $("sip-incoming").prepend(incomingDetailsEl);

  function renderIncomingDetails() {
    const incoming = currentState.status === "INCOMING";
    incomingDetailsEl.hidden = !incoming;
    if (!incoming) return;

    const callerNumber = String(
      currentState.remoteNumber || incomingCallDetails?.caller?.number || "",
    ).trim();
    const isPrivate = /^(private caller|anonymous|restricted)$/i.test(
      callerNumber,
    );
    const contactName = String(incomingCallDetails?.caller?.name || "").trim();
    const sipName = String(currentState.remoteName || "").trim();
    const displayName = isPrivate
      ? "Private Caller"
      : contactName || sipName || callerNumber || "Unknown Caller";

    $("sip-caller-name").textContent = displayName;
    $("sip-caller-number").textContent = isPrivate
      ? "Private caller"
      : callerNumber
        ? `Extension ${callerNumber}`
        : "Unknown Number";
    const group = incomingCallDetails?.ringGroup;
    const groupName = group?.name || currentState.ringGroupName || null;
    const groupExtension = group?.extension || "";
    $("sip-ring-group").textContent = groupName
      ? `Ring Group: ${groupName}${groupExtension ? ` (${groupExtension})` : ""}`
      : "Direct call";
  }

  async function loadIncomingCallDetails(
    callerNumber,
    agentExtension,
    ringGroupName = "",
  ) {
    const version = ++incomingLookupVersion;
    const connectionId = new URLSearchParams(window.location.search).get(
      "connectionId",
    );
    if (!connectionId || !agentExtension) return;
    const caller = String(callerNumber || "").trim();
    const params = new URLSearchParams({
      connectionId,
      extension: agentExtension,
      caller,
      ringGroupName,
    });

    try {
      const result = await window.apiRequest(
        `/api/pbx/incoming-calls/lookup?${params.toString()}`,
      );
      if (version !== incomingLookupVersion) return;
      if (currentState.status !== "INCOMING") return;

      incomingCallDetails = result.data ?? null;
      renderIncomingDetails();
    } catch (error) {
      if (version !== incomingLookupVersion) return;
      console.warn("[Softphone] Incoming call lookup failed:", error);
    }
  }

  let lastStatus = "DISCONNECTED";
  let callStartedAt = null;
  let callTimerInterval = null;

  const callUi = document.createElement("section");
  callUi.id = "sip-live-call-ui";
  callUi.className = "sip-live-call-ui";
  callUi.hidden = true;
  callUi.innerHTML = `
    <div class="sip-live-heading"><span id="sip-live-label">Calling...</span>
      <strong id="sip-call-timer" role="timer">00:00</strong></div>
    <div class="sip-live-progress" aria-hidden="true"><span></span></div>
    <canvas id="sip-waveform" width="420" height="64" aria-label="Remote audio activity"></canvas>
    <small id="sip-waveform-label">Remote audio activity</small>`;
  statusEl.insertAdjacentElement("afterend", callUi);
  const callTimerEl = $("sip-call-timer");
  const liveLabelEl = $("sip-live-label");
  const waveCanvas = $("sip-waveform");
  const waveContext = waveCanvas.getContext("2d");
  let audioContext = null;
  let analyser = null;
  let waveFrame = null;
  let sourceCreated = false;

  function notice(message, isError = false) {
    noticeEl.textContent = message || "";
    noticeEl.classList.toggle("error", isError);
    noticeEl.classList.toggle("success", Boolean(message) && !isError);
  }

  function formatCallDuration(totalSeconds) {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (value) => String(value).padStart(2, "0");
    return hours > 0
      ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
      : `${pad(minutes)}:${pad(seconds)}`;
  }

  function updateCallTimer() {
    if (callStartedAt === null) return;
    callTimerEl.textContent = formatCallDuration(
      Math.floor((performance.now() - callStartedAt) / 1000),
    );
  }

  function startCallTimer() {
    if (callStartedAt !== null) return;
    callStartedAt = performance.now();
    callTimerEl.textContent = "00:00";
    callTimerInterval = window.setInterval(updateCallTimer, 250);
  }

  function stopCallTimer() {
    if (callTimerInterval !== null) window.clearInterval(callTimerInterval);
    callTimerInterval = null;
    callStartedAt = null;
    callTimerEl.textContent = "00:00";
  }

  async function startWaveform() {
    if (!waveContext || !window.AudioContext) return;
    try {
      if (!audioContext) audioContext = new AudioContext();
      if (!sourceCreated) {
        const source = audioContext.createMediaElementSource(audioEl);
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        analyser.connect(audioContext.destination);
        sourceCreated = true;
      }
      await audioContext.resume();
      if (waveFrame !== null) return;
      const samples = new Uint8Array(analyser.frequencyBinCount);
      const draw = () => {
        waveFrame = requestAnimationFrame(draw);
        analyser.getByteTimeDomainData(samples);
        const w = waveCanvas.width,
          h = waveCanvas.height;
        waveContext.clearRect(0, 0, w, h);
        waveContext.strokeStyle = "#10b981";
        waveContext.lineWidth = 2;
        waveContext.beginPath();
        for (let i = 0; i < samples.length; i++) {
          const x = (i / (samples.length - 1)) * w;
          const y = (samples[i] / 255) * h;
          if (i === 0) waveContext.moveTo(x, y);
          else waveContext.lineTo(x, y);
        }
        waveContext.stroke();
      };
      draw();
    } catch (error) {
      console.warn("[Fadol Softphone] Audio visualization unavailable:", error);
    }
  }

  function stopWaveform() {
    if (waveFrame !== null) cancelAnimationFrame(waveFrame);
    waveFrame = null;
    waveContext?.clearRect(0, 0, waveCanvas.width, waveCanvas.height);
  }

  function setStatusBadge(status) {
    const labels = {
      DISCONNECTED: "Disconnected",
      CONNECTING: "Connecting",
      REGISTERING: "Registering",
      REGISTERED: "Registered",
      INCOMING: "Incoming Call",
      OUTGOING: "Calling",
      IN_CALL: "In Call",
      ERROR: "Error",
    };

    const colors = {
      DISCONNECTED: "secondary",
      CONNECTING: "warning",
      REGISTERING: "warning",
      REGISTERED: "success",
      INCOMING: "info",
      OUTGOING: "primary",
      IN_CALL: "success",
      ERROR: "danger",
    };
    statusEl.textContent = labels[status] || status;
    statusEl.className =
      "badge rounded-pill px-3 py-2 text-bg-" + (colors[status] || "secondary");
  }

  function render() {
    const status = currentState.status;
    const registered = status === "REGISTERED";
    const incoming = status === "INCOMING";
    const outgoing = status === "OUTGOING";
    const inCall = status === "IN_CALL";
    const disconnected = status === "DISCONNECTED" || status === "ERROR";
    const connecting = status === "CONNECTING" || status === "REGISTERING";
    const hasCall = incoming || outgoing || inCall;
    setStatusBadge(status);
    $("sip-connect").disabled =
      busy ||
      !disconnected ||
      (new URLSearchParams(window.location.search).has("connectionId") &&
        $("sip-connect").dataset.provisioning !== "ready");
    $("sip-disconnect").disabled = busy || disconnected || connecting;
    $("sip-call").disabled = busy || !registered;
    $("sip-answer").hidden = !incoming;
    $("sip-reject").hidden = !incoming;
    $("sip-answer").disabled = busy;
    $("sip-reject").disabled = busy;
    $("sip-hangup").hidden = !(outgoing || inCall);
    $("sip-hangup").disabled = busy;
    $("sip-mute").hidden = !inCall;
    $("sip-mute").disabled = busy;
    $("sip-mute").textContent = currentState.muted ? "Unmute" : "Mute";

    $("sip-hold").hidden = !inCall;
    $("sip-hold").disabled = busy;
    $("sip-hold").textContent = currentState.held ? "Resume" : "Hold";
    $("sip-hold").classList.toggle("btn-warning", currentState.held);
    $("sip-hold").classList.toggle("btn-outline-warning", !currentState.held);

    const transferToggle = $("sip-transfer-toggle");
    const transferPanel = $("sip-transfer-panel");
    const transferConfirm = $("sip-transfer-confirm");

    if (transferToggle) {
      transferToggle.hidden = !inCall;
      transferToggle.disabled = busy;
    }

    if (transferPanel && !inCall) {
      transferPanel.hidden = true;
    }

    if (transferConfirm) {
      transferConfirm.disabled = busy || !inCall;
    }

    numberEl.disabled = busy || !(registered || inCall);
    $("sip-clear").disabled = busy || !registered;
    $("sip-incoming").hidden = !incoming;
    renderIncomingDetails();
    $("sip-dialer").hidden = incoming;

    document.querySelectorAll("[data-sip-digit]").forEach((button) => {
      button.disabled =
        busy || !(registered || inCall) || (inCall && currentState.held);
    });

    $("sip-websocket").disabled = busy || !disconnected;
    $("sip-domain").disabled = busy || !disconnected;
    $("sip-extension").disabled = busy || !disconnected;
    passwordEl.disabled = busy || !disconnected;
  }

  async function run(task) {
    if (busy) return;
    busy = true;
    render();
    try {
      await task();
    } catch (error) {
      const readableMessage =
        window.BevatelError?.getMessage(
          error,
          "Unable to complete the operation.",
        ) || "Unable to complete the operation.";
      notice(readableMessage, true);
      window.BevatelToast?.error(readableMessage);
      console.error("[Fadol Softphone]", error);
    } finally {
      busy = false;
      render();
    }
  }

  function notifyIncomingCall() {
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        new Notification("Fadol Incoming Call", {
          body: `Incoming call from ${currentState.remoteNumber || "Unknown caller"}`,
        });
      } catch (error) {
        console.warn("[Fadol Softphone] Notification failed:", error);
      }
    }
  }

  function notifyGlobalSoftphone(state) {
    if (window.parent === window) return;
    const connectionId = new URLSearchParams(location.search).get(
      "connectionId",
    );
    window.parent.postMessage(
      {
        type: "BEVATEL_SOFTPHONE_STATE",
        connectionId,
        status: state.status,
        remoteNumber: state.remoteNumber || "",
        remoteName: state.remoteName || null,
        ringGroupName: state.ringGroupName || null,
        muted: Boolean(state.muted),
        held: Boolean(state.held),
        error: state.error || null,
      },
      location.origin,
    );
  }

  function handleStateChange(state) {
    notifyGlobalSoftphone(state);
    const previousStatus = lastStatus;

    if (state.status === "INCOMING") {
      if (previousStatus !== "INCOMING") {
        playIncomingRingtone();
      }
    } else {
      stopIncomingRingtone();
    }

    const previousHeld = currentState.held;

    const previousRemoteNumber = currentState.remoteNumber;
    const previousRingGroupName = currentState.ringGroupName || "";

    currentState = { ...state };
    lastStatus = state.status;

    const previousNumber =
      previousStatus === "INCOMING" ? previousRemoteNumber : "";
    if (state.status === "INCOMING") {
      const isNewIncomingCall =
        previousStatus !== "INCOMING" ||
        previousNumber !== state.remoteNumber ||
        previousRingGroupName !== (state.ringGroupName || "");
      if (isNewIncomingCall) {
        incomingCallDetails = null;
        const agentExtension = $("sip-extension").value.trim();
        void loadIncomingCallDetails(
          currentState.remoteNumber,
          agentExtension,
          currentState.ringGroupName || "",
        );
      }
    } else if (previousStatus === "INCOMING") {
      incomingCallDetails = null;
      incomingLookupVersion++;
    }

    if (
      state.status === "IN_CALL" &&
      previousStatus === "IN_CALL" &&
      state.held !== previousHeld
    ) {
      notice(state.held ? "Call placed on hold." : "Call resumed.");
    }

    const activeCall = ["OUTGOING", "INCOMING", "IN_CALL"].includes(
      state.status,
    );
    callUi.hidden = !activeCall;
    callUi.classList.toggle("is-connecting", state.status === "OUTGOING");
    liveLabelEl.textContent =
      state.status === "IN_CALL"
        ? state.held
          ? "On hold"
          : "Live call"
        : state.status === "INCOMING"
          ? "Incoming call"
          : "Calling...";
    if (state.status === "IN_CALL") {
      startCallTimer();
      void startWaveform();
    } else {
      stopCallTimer();
      stopWaveform();
    }
    // console.log("[Fadol Softphone State]", state);
    if (state.error) {
      const readableMessage =
        window.BevatelError?.getMessage(
          state.error,
          "Unable to complete the call.",
        ) || "Unable to complete the call.";
      notice(readableMessage, true);
    } else if (state.status !== previousStatus) {
      switch (state.status) {
        case "CONNECTING":
          notice("Connecting to Grandstream PBX...");
          break;
        case "REGISTERING":
          notice("Registering SIP extension...");
          break;
        case "REGISTERED":
          if (previousStatus === "REGISTERING") {
            passwordEl.value = "";
            notice("");
            // notice("SIP extension registered successfully.");
          } else if (
            previousStatus === "IN_CALL" ||
            previousStatus === "OUTGOING" ||
            previousStatus === "INCOMING"
          ) {
            notice("Call ended.");
          } else {
            notice("Softphone ready.");
          }
          break;
        case "INCOMING":
          notice(
            `Incoming call from ${state.remoteNumber || "Unknown caller"}. Answer or Reject.`,
          );
          notifyIncomingCall();
          break;
        case "OUTGOING":
          notice("Calling " + (state.remoteNumber || "destination") + "...");
          break;
        case "IN_CALL":
          notice("Call connected.");
          break;
        case "DISCONNECTED":
          notice("Softphone disconnected.");
          break;
        case "ERROR":
          notice(
            window.BevatelError?.getMessage(
              state.error,
              "Softphone connection failed.",
            ) || "Softphone connection failed.",
            true,
          );
          break;
      }
    }
    render();
  }

  window.BevatelSoftphoneUIStateHandler = handleStateChange;
  phone.subscribe(handleStateChange);

  $("sip-connect").addEventListener("click", () => {
    run(async () => {
      const websocketUrl = $("sip-websocket").value.trim();
      const domain = $("sip-domain").value.trim();
      const extension = $("sip-extension").value.trim();
      const credentials = window.BevatelSipCredentials;
      const authUsername = credentials?.authUsername || extension;
      const password = credentials?.authorizationPassword || passwordEl.value;
      if (!websocketUrl.startsWith("wss://")) {
        throw new Error("A secure WSS WebSocket URL is required.");
      }

      if (!domain || !extension || !password) {
        throw new Error("PBX domain, extension and SIP password are required.");
      }

      await phone.connect(
        {
          websocketUrl,
          sipUri: `sip:${extension}@${domain}`,
          authorizationUsername: authUsername,
          authorizationPassword: password,
          displayName: `Tiara Group Agent ${extension}`,
        },
        audioEl,
      );
    });
  });

  $("sip-disconnect").addEventListener("click", () => {
    run(async () => {
      await phone.disconnect();
      notice("Disconnected from Grandstream PBX.");
    });
  });

  $("sip-call").addEventListener("click", () => {
    run(async () => {
      const destination = numberEl.value.trim();
      const domain = $("sip-domain").value.trim();

      if (!destination) {
        throw new Error("Enter a number to call.");
      }

      if (!domain) {
        throw new Error("SIP domain is required.");
      }

      const uri = destination.startsWith("sip:")
        ? destination
        : `sip:${destination}@${domain}`;
      await phone.call(uri);
    });
  });

  $("sip-answer").addEventListener("click", () => {
    stopIncomingRingtone();
    run(() => phone.answer());
  });

  $("sip-reject").addEventListener("click", () => {
    stopIncomingRingtone();
    run(() => phone.reject());
  });

  $("sip-hangup").addEventListener("click", () => {
    stopIncomingRingtone();
    run(() => phone.hangup());
  });

  $("sip-mute").addEventListener("click", () => {
    run(() => phone.toggleMute());
  });

  $("sip-hold").addEventListener("click", () => {
    run(async () => {
      await phone.toggleHold();
    });
  });

  $("sip-transfer-toggle")?.addEventListener("click", () => {
    const panel = $("sip-transfer-panel");
    if (!panel || currentState.status !== "IN_CALL") return;

    panel.hidden = !panel.hidden;

    if (!panel.hidden) {
      $("sip-transfer-extension")?.focus();
    }
  });

  $("sip-transfer-confirm")?.addEventListener("click", () => {
    run(async () => {
      const extension = $("sip-transfer-extension").value.trim();
      const domain = $("sip-domain").value.trim();
      const ownExtension = $("sip-extension").value.trim();
      if (!extension) {
        throw new Error("Enter destination extension.");
      }
      if (extension === ownExtension) {
        throw new Error("Cannot transfer a call to your own extension.");
      }
      if (currentState.status !== "IN_CALL") {
        throw new Error("No active call to transfer.");
      }
      await phone.blindTransfer(extension, domain);
      notice(`Transfer requested to extension ${extension}.`);
      $("sip-transfer-panel").hidden = true;
      $("sip-transfer-extension").value = "";
    });
  });

  $("sip-clear").addEventListener("click", () => {
    numberEl.value = "";
    numberEl.focus();
  });

  document.querySelectorAll("[data-sip-digit]").forEach((button) => {
    button.addEventListener("click", () => {
      const digit = button.dataset.sipDigit;
      if (!digit || busy) return;
      if (currentState.status === "REGISTERED") {
        numberEl.value += digit;
        numberEl.focus();
        return;
      }
      if (currentState.status === "IN_CALL") {
        run(async () => {
          await phone.sendDTMF(digit);
          notice(`DTMF ${digit} sent.`);
        });
      }
    });
  });

  $("sip-audio-enable").addEventListener("click", () => {
    run(async () => {
      try {
        await audioEl.play();
        notice("Speaker enabled.");
      } catch (error) {
        throw new Error(
          "Audio playback could not start. Check browser permissions.",
        );
      }
    });
  });

  $("sip-notify").addEventListener("click", async () => {
    if (!("Notification" in window)) {
      notice("This browser does not support notifications.", true);
      return;
    }

    try {
      const permission = await Notification.requestPermission();
      notice(
        permission === "granted"
          ? "Notifications enabled."
          : "Notification permission: " + permission,
        permission !== "granted",
      );
    } catch (error) {
      notice("Could not enable notifications.", true);
    }
  });

  $("sip-enable-ringtone")?.addEventListener("click", async () => {
    await unlockRingtoneAudio();
    if (ringtoneContext?.state === "running") {
      notice("Incoming ringtone enabled.");
    } else {
      notice("Browser blocked ringtone audio.", true);
    }
  });

  window.addEventListener("pagehide", () => {
    stopCallTimer();
    stopWaveform();
    stopIncomingRingtone();
    void audioContext?.close().catch(() => {});
    void phone.disconnect().catch(() => {});
    void ringtoneContext?.close().catch(() => {});
  });

  window.BevatelSoftphone.phone = phone;
  render();
  console.info("[Fadol Softphone] Bootstrap UI initialized");
})();
