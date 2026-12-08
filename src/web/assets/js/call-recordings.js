(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const escapeHtml = (value) =>
    String(value ?? "").replace(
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
  const state = {
    page: 1,
    limit: 20,
    totalPages: 1,
    recordings: [],
    total: 0,
    loading: false,
    selected: null,
    audioUrl: null,
    playController: null,
    loadSequence: 0,
  };

  const notify = (type, message) => {
    if (typeof window.BevatelToast?.[type] === "function")
      window.BevatelToast[type](message);
    else console[type === "error" ? "error" : "info"](message);
  };

  const notifyError = (error) => {
    if (!error?.toastShown) notify("error", error?.message || "Request failed");
  };

  const duration = (seconds) => {
    const n = Math.max(0, Math.floor(Number(seconds) || 0));
    return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
  };

  const date = (value) => {
    const d = new Date(value);
    return value && !Number.isNaN(d.getTime()) ? d.toLocaleString() : "—";
  };

  function api(path, options = {}) {
    if (typeof window.apiRequest !== "function")
      throw new Error("Shared API client is unavailable");
    return window.apiRequest(path, {
      auth: true,
      showErrors: true,
      redirectOnUnauthorized: true,
      ...options,
    });
  }

  async function wavApi(id, mode, signal) {
    if (!["stream", "download"].includes(mode))
      throw new Error("Invalid recording mode");
    const blob = await api(
      `/api/grandstream/recordings/${encodeURIComponent(id)}/${mode}`,
      {
        method: "GET",
        responseType: "blob",
        credentials: "same-origin",
        cache: "no-store",
        signal,
        headers: { Accept: "audio/wav,application/octet-stream" },
      },
    );
    const type = (blob.type || "").toLowerCase();
    if (
      !type.includes("audio/wav") &&
      !type.includes("audio/x-wav") &&
      !type.includes("application/octet-stream")
    ) {
      throw new Error("Server returned an unexpected audio format");
    }
    if (!blob.size) throw new Error("Recording is empty");
    return blob;
  }

  function clearAudio() {
    if (state.playController) {
      state.playController.abort();
      state.playController = null;
    }
    const audio = $("recordingAudio");
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    if (state.audioUrl) {
      URL.revokeObjectURL(state.audioUrl);
      state.audioUrl = null;
    }
  }

  function render() {
    const query = $("recordingSearch").value.trim().toLowerCase();
    const rows = state.recordings.filter((r) =>
      [r.fileName, r.cdrId, r.call?.caller, r.call?.callee].some((v) =>
        String(v ?? "")
          .toLowerCase()
          .includes(query),
      ),
    );
    $("recordingTotal").textContent = state.total.toLocaleString();
    $("recordingAvailable").textContent = state.recordings.filter(
      (r) => r.status === "AVAILABLE",
    ).length;
    $("recordingDuration").textContent = duration(
      state.recordings.reduce(
        (sum, r) => sum + (Number(r.durationSeconds) || 0),
        0,
      ),
    );
    $("recordingCount").textContent = rows.length;
    $("recordingsPageInfo").textContent =
      `Page ${state.page} of ${state.totalPages}`;
    $("recordingsPrev").disabled = state.loading || state.page <= 1;
    $("recordingsNext").disabled =
      state.loading || state.page >= state.totalPages;
    $("refreshRecordings").disabled = state.loading;
    $("recordingStatus").disabled = state.loading;
    $("recordingsTable").innerHTML = rows.length
      ? rows
          .map(
            (r) => `<tr>
      <td>${escapeHtml(date(r.recordedAt))}</td><td><span class="rec-phone">${escapeHtml(r.call?.caller || "—")}</span></td>
      <td><span class="rec-phone">${escapeHtml(r.call?.callee || "—")}</span></td>
      <td>${escapeHtml(duration(r.durationSeconds))}</td><td>${escapeHtml(r.cdrId || "—")}</td>
      <td><span class="rec-badge ${escapeHtml(String(r.status || "").toLowerCase())}">${escapeHtml(r.status || "—")}</span></td>
      <td><div class="rec-row-actions"><button class="rec-action" type="button" data-play="${escapeHtml(r.id)}"><i class="bi bi-play-fill"></i> Play</button><button class="rec-action" type="button" data-download="${escapeHtml(r.id)}"><i class="bi bi-download"></i> Download</button></div></td>
    </tr>`,
          )
          .join("")
      : `<tr><td colspan="7" class="rec-empty">${state.loading ? "Loading recordings..." : "No recordings found for this selection."}</td></tr>`;
  }

  async function loadRecordings() {
    const seq = ++state.loadSequence;
    state.loading = true;
    state.recordings = [];
    render();
    try {
      const params = new URLSearchParams({
        page: String(state.page),
        limit: String(state.limit),
      });
      if ($("recordingStatus").value)
        params.set("status", $("recordingStatus").value);
      const result = await api(`/api/grandstream/recordings?${params}`);
      if (seq !== state.loadSequence) return;
      state.recordings = Array.isArray(result?.data?.recordings)
        ? result.data.recordings
        : [];
      state.total = Number(result?.data?.pagination?.total) || 0;
      state.totalPages = Math.max(
        1,
        Number(result?.data?.pagination?.totalPages) || 1,
      );
    } catch (error) {
      if (seq === state.loadSequence) {
        state.total = 0;
        state.totalPages = 1;
        notifyError(error);
      }
    } finally {
      if (seq === state.loadSequence) {
        state.loading = false;
        render();
      }
    }
  }

  function selectedById(id) {
    return state.recordings.find((r) => r.id === id);
  }

  async function playRecording(recording) {
    if (!recording) return;
    clearAudio();
    state.selected = recording;
    $("recordingPlayerTitle").textContent =
      `${recording.call?.caller || "Unknown"} → ${recording.call?.callee || "Unknown"}`;
    $("recordingPlayerMeta").textContent =
      `${date(recording.recordedAt)} · ${duration(recording.durationSeconds)} · CDR ${recording.cdrId || "—"}`;
    $("recordingPlayerMessage").textContent = "Loading recording...";
    bootstrap.Modal.getOrCreateInstance($("recordingPlayerModal")).show();
    const controller = new AbortController();
    state.playController = controller;
    try {
      const blob = await wavApi(recording.id, "stream", controller.signal);
      if (controller.signal.aborted || state.playController !== controller)
        return;
      state.audioUrl = URL.createObjectURL(blob);
      $("recordingAudio").src = state.audioUrl;
      $("recordingPlayerMessage").textContent = "Ready to play";
      try {
        await $("recordingAudio").play();
      } catch (_error) {
        if (!controller.signal.aborted && state.playController === controller) {
          $("recordingPlayerMessage").textContent =
            "Press Play to start listening";
        }
      }
    } catch (error) {
      if (
        error.name !== "AbortError" &&
        !controller.signal.aborted &&
        state.playController === controller
      ) {
        $("recordingPlayerMessage").textContent = error.message;
        notifyError(error);
      }
    } finally {
      if (state.playController === controller) state.playController = null;
    }
  }

  async function downloadRecording(recording) {
    if (!recording) return;
    try {
      const blob = await wavApi(recording.id, "download");
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = String(recording.fileName || `${recording.id}.wav`)
        .split("/")
        .pop();
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      notify("success", "Recording download started");
    } catch (error) {
      notifyError(error);
    }
  }

  document.addEventListener("click", (event) => {
    const target =
      event.target instanceof Element
        ? event.target
        : event.target?.parentElement;
    if (!target) return;
    const play = target.closest("[data-play]");
    if (play) {
      void playRecording(selectedById(play.dataset.play));
      return;
    }
    const download = target.closest("[data-download]");
    if (download)
      void downloadRecording(selectedById(download.dataset.download));
  });
  $("recordingModalDownload").addEventListener(
    "click",
    () => void downloadRecording(state.selected),
  );
  $("recordingPlayerModal").addEventListener("hidden.bs.modal", () => {
    clearAudio();
    state.selected = null;
  });
  $("refreshRecordings").addEventListener("click", () => void loadRecordings());
  $("recordingSearch").addEventListener("input", render);
  $("recordingStatus").addEventListener("change", () => {
    state.page = 1;
    void loadRecordings();
  });
  $("recordingsPrev").addEventListener("click", () => {
    if (!state.loading && state.page > 1) {
      state.page--;
      void loadRecordings();
    }
  });
  $("recordingsNext").addEventListener("click", () => {
    if (!state.loading && state.page < state.totalPages) {
      state.page++;
      void loadRecordings();
    }
  });
  window.addEventListener("pagehide", clearAudio);
  void loadRecordings();
})();
