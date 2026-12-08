(() => {
  "use strict";
  const $ = (id) => document.getElementById("pbxr-" + id);
  const base = "/api/grandstream/routing";
  const modal = bootstrap.Modal.getOrCreateInstance($("modal"), {
    backdrop: "static",
    keyboard: false,
  });
  let direction = "inbound",
    rows = { inbound: [], outbound: [] },
    status = null,
    ready = false,
    busy = false,
    loading = false,
    operation = null,
    plan = null;
  let page = 1,
    pageSize = 10;
  const request = async (path, method = "GET", body) =>
    (
      await window.apiRequest(base + path, {
        method,
        showErrors: false,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    ).data;
  const errorText = (e) =>
    e.message +
    (e.data?.errors ? "\n" + JSON.stringify(e.data.errors, null, 2) : "");
  function message(text, error = false) {
    $("message").textContent = text;
    $("message").className = "alert alert-" + (error ? "danger" : "secondary");
  }
  function controls() {
    $("add").disabled = !ready || busy || loading;
    $("apply").disabled =
      !ready ||
      busy ||
      loading ||
      !status?.enabled ||
      !status?.routeWritesDisabled ||
      status?.inProgress;
    $("refresh").disabled = busy || loading;
    $("mode").textContent = status
      ? `Controlled testing only. Route writes: ${status.routeWritesDisabled ? "disabled" : "not explicitly disabled (server validates)"}. Apply: ${status.enabled ? "enabled" : "disabled"}. Existing production routes are read-only.`
      : "Configuration status unavailable.";
  }
  function cell(tr, value) {
    const td = tr.insertCell();
    td.textContent = value == null ? "—" : String(value);
    return td;
  }
  function button(parent, label, fn) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-sm btn-outline-secondary me-1 mb-1";
    b.textContent = label;
    b.addEventListener("click", fn);
    parent.append(b);
  }
  function statusPill(value) {
    const el = document.createElement("span");
    const state =
      value === "yes" ? "disabled" : value === "no" ? "enabled" : "unknown";
    el.className = "pbxr-status pbxr-" + state;
    el.textContent = state[0].toUpperCase() + state.slice(1);
    return el;
  }
  function loadingView(parent, label) {
    const wrap = document.createElement("div");
    wrap.className = "pbxr-loading";
    wrap.setAttribute("role", "status");
    const spin = document.createElement("span");
    spin.className = "spinner-border spinner-border-sm text-primary";
    spin.setAttribute("aria-hidden", "true");
    wrap.append(spin, document.createTextNode(label));
    parent.append(wrap);
  }
  function render() {
    const inbound = direction === "inbound";
    $("in").className =
      "btn " + (inbound ? "btn-primary" : "btn-outline-primary");
    $("out").className =
      "btn " + (!inbound ? "btn-primary" : "btn-outline-primary");
    $("rows").replaceChildren();
    $("pages").replaceChildren();
    if (loading) {
      const td = cell($("rows").insertRow(), "");
      td.colSpan = 7;
      loadingView(td, "Loading routes from Grandstream…");
      for (let i = 0; i < 5; i++) {
        const tr = $("rows").insertRow();
        for (let j = 0; j < 7; j++) {
          const c = cell(tr, "");
          const sk = document.createElement("span");
          sk.className = "pbxr-skeleton";
          c.append(sk);
        }
      }
      $("range").textContent = "Loading…";
      $("size").disabled = true;
      return;
    }
    $("size").disabled = false;
    const q = $("search").value.trim().toLowerCase();
    const filtered = rows[direction].filter((r) =>
      JSON.stringify(r).toLowerCase().includes(q),
    );
    const total = filtered.length;
    const count = Math.max(1, Math.ceil(total / pageSize));
    page = Math.min(Math.max(1, page), count);
    const start = (page - 1) * pageSize;
    for (const r of filtered.slice(start, start + pageSize)) {
      const id = r[inbound ? "inbound_rt_index" : "outbound_rt_index"];
      const name = r[inbound ? "inbound_rt_name" : "outbound_rt_name"];
      const tr = $("rows").insertRow();
      cell(tr, id);
      cell(tr, name);
      cell(tr, r[inbound ? "trunk_index" : "default_trunk_index"]);
      cell(
        tr,
        inbound ? r.did_pattern_match_list || r.did_pattern_match : r.pattern,
      );
      cell(tr, inbound ? r.ringgroup || r.destination_type : r.permission);
      cell(tr, "").append(statusPill(r.out_of_service));
      const actions = cell(tr, "");
      button(actions, "Details", () => open("details", id, name));
      if (
        r.out_of_service === "yes" &&
        name === (inbound ? "Bevatel-Inbound-API-Test" : "Bevatel-Out-Test-02")
      ) {
        button(actions, "Recording", () => open("edit", id, name));
        button(actions, "Delete", () => open("delete", id, name));
      }
    }
    if (!total) {
      const td = cell(
        $("rows").insertRow(),
        ready ? "No matching routes" : "No verified snapshot",
      );
      td.colSpan = 7;
      td.className = "text-center py-5 text-secondary";
    }
    $("range").textContent = total
      ? `Showing ${start + 1}–${Math.min(start + pageSize, total)} of ${total} routes`
      : "0 routes";
    function nav(label, target, disabled, active = false) {
      const b = document.createElement("button");
      b.type = "button";
      b.className =
        "btn btn-sm " + (active ? "btn-primary" : "btn-outline-secondary");
      b.textContent = label;
      b.disabled = disabled;
      if (active) b.setAttribute("aria-current", "page");
      b.onclick = () => {
        page = target;
        render();
      };
      $("pages").append(b);
    }
    nav("Previous", page - 1, page === 1);
    for (let i = Math.max(1, page - 2); i <= Math.min(count, page + 2); i++)
      nav(String(i), i, false, i === page);
    nav("Next", page + 1, page === count);
  }
  function showDetails(data, d) {
    const host = $("details");
    host.replaceChildren();
    const inbound = d === "inbound";
    const r = data;
    const heading = document.createElement("div");
    heading.className = "pbxr-detail-heading";
    const title = document.createElement("h4");
    title.textContent =
      r[inbound ? "inbound_rt_name" : "outbound_rt_name"] ||
      operation.name ||
      "Route details";
    heading.append(title, statusPill(r.out_of_service));
    host.append(heading);
    const grid = document.createElement("div");
    grid.className = "pbxr-detail-grid";
    const fields = [
      [
        "Route ID",
        r[inbound ? "inbound_rt_index" : "outbound_rt_index"] ?? operation.id,
      ],
      ["Direction", d],
      ["Trunk index", r[inbound ? "trunk_index" : "default_trunk_index"]],
      [
        "Call recording",
        r.auto_recording === "yes"
          ? "Enabled"
          : r.auto_recording === "no"
            ? "Disabled"
            : "Unknown",
      ],
      [
        "Destination",
        inbound ? r.ringgroup || r.destination_type : r.permission,
      ],
      ["Permission", r.permission],
    ];
    for (const [label, value] of fields) {
      const card = document.createElement("div");
      card.className = "pbxr-detail-card";
      const l = document.createElement("small");
      l.textContent = label;
      const v = document.createElement("strong");
      v.textContent = value ?? "—";
      card.append(l, v);
      grid.append(card);
    }
    host.append(grid);
    const patterns = document.createElement("div");
    patterns.className = "pbxr-detail-card mt-3";
    const l = document.createElement("small");
    l.textContent = "Dial patterns";
    patterns.append(l);
    const raw = inbound
      ? r.did_pattern_match_list || r.did_pattern_match
      : r.pattern;
    const values = Array.isArray(raw)
      ? raw.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x)))
      : String(raw ?? "—").split(",");
    for (const value of values) {
      const chip = document.createElement("code");
      chip.className = "pbxr-pattern";
      chip.textContent = value;
      patterns.append(chip);
    }
    host.append(patterns);
    const disclosure = document.createElement("details");
    disclosure.className = "mt-3";
    const summary = document.createElement("summary");
    summary.textContent = "Technical configuration (JSON)";
    const pre = document.createElement("pre");
    pre.className = "pbxr-result mt-2";
    pre.textContent = JSON.stringify(data, null, 2);
    disclosure.append(summary, pre);
    host.append(disclosure);
  }
  async function refresh() {
    if (loading || busy) return;
    loading = true;
    ready = false;
    controls();
    render();
    try {
      status = await request("/apply/status");
      const inbound = await request("/inbound");
      const outbound = await request("/outbound");
      if (!Array.isArray(inbound) || !Array.isArray(outbound))
        throw Error("Invalid route snapshot");
      rows = { inbound, outbound };
      ready = true;
      $("in-count").textContent = inbound.length;
      $("out-count").textContent = outbound.length;
      $("pending").textContent = status.pendingChanges || "UNKNOWN";
      message("Route snapshot loaded. Pending apply state is not verified.");
    } catch (e) {
      rows = { inbound: [], outbound: [] };
      status = null;
      $("in-count").textContent = $("out-count").textContent = "—";
      $("pending").textContent = "Unknown";
      message(errorText(e), true);
    } finally {
      loading = false;
      controls();
      render();
    }
  }
  function invalidate() {
    plan = null;
    $("confirm").disabled = true;
    $("ack").checked = false;
    $("ack-wrap").hidden = true;
  }
  function field(label, name, type, value, opts) {
    const wrap = document.createElement("div");
    wrap.className = "mb-3";
    const l = document.createElement("label");
    l.className = "form-label";
    l.textContent = label;
    l.htmlFor = "pbxr-field-" + name;
    const el = document.createElement(
      opts ? "select" : type === "textarea" ? "textarea" : "input",
    );
    el.id = l.htmlFor;
    el.name = name;
    el.className = opts ? "form-select" : "form-control";
    if (opts) {
      for (const v of opts) {
        const o = document.createElement("option");
        o.value = v;
        o.textContent = v;
        el.append(o);
      }
    } else if (type !== "textarea") el.type = type;
    el.value = value;
    el.required = true;
    wrap.append(l, el);
    $("fields").append(wrap);
  }
  async function open(kind, id, name) {
    if (!ready || busy || loading) return;
    operation = { kind, id, name, direction };
    invalidate();
    $("fields").replaceChildren();
    $("details").replaceChildren();
    $("details").hidden = kind !== "details";
    $("confirm").hidden = kind === "details";
    $("result").textContent = "";
    $("preview").hidden = kind === "details";
    $("title").textContent =
      kind === "apply"
        ? "Review all PBX changes"
        : `${kind === "create" ? "New" : kind} ${direction} route`;
    if (kind === "create") {
      field("Route name", "name", "text", "");
      field("SIP trunk name", "trunkName", "text", "STC_SIP");
      if (direction === "inbound") {
        field("Authorized DID (+96611…)", "did", "text", "");
        field("Ring group extension", "ringGroup", "text", "");
      } else {
        field("Patterns (one per line)", "patterns", "textarea", "");
        field("Permission", "permission", "text", "national", [
          "internal",
          "local",
          "national",
          "international",
        ]);
      }
      field("Record calls", "autoRecording", "text", "true", ["true", "false"]);
    }
    if (kind === "edit")
      field("Record calls", "autoRecording", "text", "true", ["true", "false"]);
    if (kind === "delete")
      $("result").textContent = "Delete disabled test fixture: " + name;
    if (kind === "apply")
      $("result").textContent =
        "Global operation. Review PBX console and active calls first.";
    modal.show();
    if (kind === "details") {
      modalBusy(true);
      loadingView($("details"), "Loading route details…");
      try {
        showDetails(
          await request(`/${operation.direction}/${encodeURIComponent(id)}`),
          operation.direction,
        );
      } catch (e) {
        $("details").replaceChildren();
        $("result").textContent = errorText(e);
      } finally {
        modalBusy(false);
      }
    }
  }
  function build() {
    const { kind, id, name, direction: d } = operation;
    const root = "/" + d;
    const f = Object.fromEntries(new FormData($("form")));
    if (kind === "apply")
      return {
        preview: "/apply/preview",
        path: "/apply",
        method: "POST",
        body: { confirmation: "APPLY_ALL_PBX_CHANGES" },
      };
    if (kind === "create") {
      const body = {
        name: f.name.trim(),
        trunkName: f.trunkName.trim(),
        disabled: true,
        autoRecording: f.autoRecording === "true",
        ...(d === "inbound"
          ? { did: f.did.trim(), ringGroup: f.ringGroup.trim() }
          : {
              patterns: f.patterns
                .split(/\n/)
                .map((x) => x.trim())
                .filter(Boolean),
              permission: f.permission,
            }),
      };
      return { preview: root + "/preview", path: root, method: "POST", body };
    }
    const path = root + "/" + encodeURIComponent(id);
    return {
      preview: path + (kind === "delete" ? "/delete/preview" : "/preview"),
      path,
      method: kind === "delete" ? "DELETE" : "PATCH",
      body: {
        expectedName: name,
        ...(kind === "edit"
          ? { autoRecording: f.autoRecording === "true" }
          : {}),
      },
    };
  }
  function modalBusy(value) {
    busy = value;
    $("preview").disabled = value;
    for (const el of $("fields").querySelectorAll("input,select,textarea"))
      el.disabled = value;
    for (const el of $("modal").querySelectorAll("[data-bs-dismiss]"))
      el.disabled = value;
    controls();
  }
  $("form").addEventListener("input", () => {
    invalidate();
    $("result").textContent = "Preview required after changes.";
  });
  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy || !operation || operation.kind === "details") return;
    invalidate();
    const p = build();
    modalBusy(true);
    try {
      const result = await request(
        p.preview,
        "POST",
        operation.kind === "apply" ? undefined : p.body,
      );
      $("result").textContent = JSON.stringify(result, null, 2);
      const allowed =
        operation.kind === "apply"
          ? result.enabled && result.routeWritesDisabled && !result.inProgress
          : operation.kind === "create"
            ? direction === "inbound"
              ? result.canCreate === true
              : true
            : result.status === "READY_FOR_REVIEW" && result.changed !== false;
      if (
        allowed &&
        (operation.kind === "apply" || status?.routeWritesDisabled === false)
      ) {
        plan = p;
        $("ack-wrap").hidden = false;
        $("ack-label").textContent =
          operation.kind === "apply"
            ? "I reviewed all pending PBX changes and active calls; authorize global apply."
            : "I reviewed the preview and authorize this controlled test on owned numbers only.";
      }
    } catch (err) {
      $("result").textContent = errorText(err);
    } finally {
      modalBusy(false);
    }
  });
  $("ack").addEventListener("change", () => {
    $("confirm").disabled = !plan || !$("ack").checked || busy;
  });
  $("confirm").addEventListener("click", async () => {
    if (!plan || busy || !$("ack").checked) return;
    const p = plan;
    invalidate();
    modalBusy(true);
    try {
      const result = await request(p.path, p.method, p.body);
      $("result").textContent =
        JSON.stringify(result, null, 2) +
        "\nReview PBX console before any further write.";
      message(
        "Operation response received. Verification / apply status must be reviewed.",
      );
    } catch (e) {
      $("result").textContent =
        errorText(e) +
        "\nDo not retry until the PBX configuration has been checked.";
      message("Operation failed or outcome unconfirmed. Inspect PBX.", true);
    } finally {
      modalBusy(false);
      ready = false;
      controls();
      $("preview").disabled = true;
    }
  });
  $("modal").addEventListener("hide.bs.modal", (e) => {
    if (busy) e.preventDefault();
  });
  $("modal").addEventListener("hidden.bs.modal", () => {
    operation = null;
    invalidate();
    $("preview").disabled = false;
    if (!ready) refresh();
  });
  $("in").onclick = () => {
    direction = "inbound";
    page = 1;
    render();
  };
  $("out").onclick = () => {
    direction = "outbound";
    page = 1;
    render();
  };
  $("search").oninput = () => {
    page = 1;
    render();
  };
  $("size").onchange = () => {
    pageSize = Number($("size").value);
    page = 1;
    render();
  };
  $("refresh").onclick = refresh;
  $("add").onclick = () => open("create");
  $("apply").onclick = () => open("apply");
  refresh();
})();
