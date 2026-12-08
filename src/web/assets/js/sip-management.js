(() => {
  "use strict";
  const $ = (id) => document.getElementById("sip-" + id),
    api = "/api/sip",
    esc = (v) =>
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

  const request = async (path, method = "GET", body) =>
    (
      await window.apiRequest(api + path, {
        method,
        showErrors: false,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    ).data;
  let connections = [],
    users = [],
    assignments = [],
    page = 1,
    busy = false,
    ready = false,
    pending = null,
    agentPage = 1;
  let canManage = false, canAssign = false;
  const modal = new bootstrap.Modal($("modal"));
  const user = (id) => users.find((u) => u.id === id) || {};
  const assigned = (id) => assignments.filter((a) => a.sipConnectionId === id);
  const pill = (label, cls = "") =>
    `<span class="sip-pill ${cls}">${esc(label)}</span>`;
  const btn = (action, id, label, cls = "outline-secondary") =>
    ((["edit", "delete"].includes(action) && !canManage) ||
     (["assign", "edit-agent", "toggle", "unassign"].includes(action) && !canAssign)) ? "" :
    `<button type="button" class="btn btn-sm btn-${cls}" data-action="${action}" data-id="${esc(id)}">${esc(label)}</button>`;
  function message(text, kind = "secondary") {
    $("message").className = "alert alert-" + kind;
    $("message").textContent = text;
  }
  function render() {
    const q = $("search").value.toLowerCase(),
      size = Number($("size").value);
    const rows = connections.filter((c) =>
      [
        c.name,
        c.provider,
        c.sipDomain,
        ...assigned(c.id).map((a) => user(a.userId).name),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
    page = Math.max(1, Math.min(page, Math.ceil(rows.length / size)));
    $("rows").innerHTML =
      rows
        .slice((page - 1) * size, page * size)
        .map(
          (c) =>
            `<tr><td><strong>${esc(c.name)}</strong><br><small class="text-secondary">${esc(c.extension || "No default extension")}</small></td><td>${pill(c.provider)}</td><td>${esc(c.sipDomain)}</td><td>${btn("agents", c.id, assigned(c.id).length + " users", "outline-primary")}</td><td>${pill(c.hasSipPassword ? "Stored" : "Not set", c.hasSipPassword ? "good" : "")}</td><td><div class="d-flex flex-wrap gap-1">${btn("details", c.id, "Details")}${btn("edit", c.id, "Edit")}${btn("delete", c.id, "Delete", "outline-danger")}</div></td></tr>`,
        )
        .join("") ||
      '<tr><td colspan="6" class="text-center py-5 text-secondary">No connections found</td></tr>';
    $("range").textContent =
      `Showing ${rows.length ? (page - 1) * size + 1 : 0}–${Math.min(page * size, rows.length)} of ${rows.length}`;
    $("prev").disabled = page <= 1;
    $("next").disabled = page * size >= rows.length;
  }
  async function load() {
    ready = false;
    $("add").disabled = true;
    $("refresh").disabled = true;
    message("Loading SIP configuration…");
    $("rows").innerHTML = Array.from(
      { length: 5 },
      () =>
        "<tr>" +
        Array.from(
          { length: 6 },
          () => '<td><div class="sip-skeleton"></div></td>',
        ).join("") +
        "</tr>",
    ).join("");
    try {
      const authorization = await window.apiRequest("/api/auth/me/permissions", { showErrors: false });
      const permissions = authorization?.data?.permissions || [];
      canManage = permissions.includes("sip.manage");
      canAssign = permissions.includes("sip.assign");
      if (!canManage && !canAssign) throw new Error("Insufficient SIP permissions");
      const [c, m] = await Promise.all([
        request("/connections"),
        request("/agent/management"),
      ]);
      connections = c;
      users = m.users;
      assignments = m.assignments;
      const stats = [
        ["Connections", c.length, "hdd-network"],
        ["Assigned agents", assignments.length, "people"],
        [
          "Enabled assignments",
          assignments.filter((a) => a.enabled).length,
          "check-circle",
        ],
        [
          "Disabled assignments",
          assignments.filter((a) => !a.enabled).length,
          "person-x",
        ],
      ];
      $("stats").innerHTML = stats
        .map(
          ([label, n, icon]) =>
            `<div class="col-sm-6 col-xl-3"><div class="sip-card sip-stat"><div><small class="text-secondary">${label}</small><strong>${n}</strong></div><i class="bi bi-${icon}"></i></div></div>`,
        )
        .join("");
      ready = true;
      $("add").disabled = !canManage;
      render();
      message(
        "Configuration loaded. Registration status is not monitored.",
        "success",
      );
    } catch (e) {
      connections = [];
      users = [];
      assignments = [];
      $("stats").innerHTML = "";
      $("rows").innerHTML = "";
      $("range").textContent = "";
      message(e.message, "danger");
    } finally {
      $("refresh").disabled = false;
    }
  }

  function reset(title, subtitle = "") {
    if (busy) return false;
    pending = null;
    $("title").textContent = title;
    $("subtitle").textContent = subtitle;
    $("error").hidden = true;
    $("confirm-box").hidden = true;
    $("content").innerHTML = "";
    $("form").innerHTML = "";
    $("form").hidden = true;
    modal.show();
    return true;
  }

  function confirm(text, fn, danger = false) {
    pending = fn;
    $("confirm-text").textContent = text;
    $("confirm").className =
      "btn btn-sm btn-" + (danger ? "danger" : "primary");
    $("confirm-box").hidden = false;
  }

  function field(
    name,
    label,
    value = "",
    type = "text",
    required = false,
    max = 500,
  ) {
    return `<div class="col-md-6"><label class="form-label" for="sip-f-${name}">${label}</label><input class="form-control" id="sip-f-${name}" name="${name}" type="${type}" value="${esc(value)}" maxlength="${max}" ${required ? "required" : ""} ${type === "password" ? 'autocomplete="new-password"' : ""}></div>`;
  }

  function form(html, handler) {
    const f = $("form");
    f.hidden = false;
    f.innerHTML = `<div class="row g-3">${html}</div><button class="btn btn-primary mt-3" type="submit">Review changes</button>`;
    f.onsubmit = (e) => {
      e.preventDefault();
      if (!busy) handler(Object.fromEntries(new FormData(f)));
    };
  }

  function edit(c) {
    if (!reset(c ? "Edit connection" : "New connection", "SIP configuration"))
      return;
    form(
      field("name", "Connection name", c?.name, "text", true, 120) +
        `<div class="col-md-6"><label for="sip-provider" class="form-label">Provider</label><select id="sip-provider" name="provider" class="form-select">${["GRANDSTREAM", "ASTERISK"].map((p) => `<option ${c?.provider === p ? "selected" : ""}>${p}</option>`).join("")}</select></div>` +
        field("sipDomain", "SIP domain", c?.sipDomain, "text", true, 255) +
        field(
          "websocketUrl",
          "Secure WebSocket URL",
          c?.websocketUrl,
          "url",
          true,
        ) +
        field(
          "extension",
          "Default extension",
          c?.extension,
          "text",
          false,
          50,
        ) +
        field(
          "authUsername",
          "Default auth username",
          c?.authUsername,
          "text",
          false,
          100,
        ) +
        field(
          "sipPassword",
          c ? "New password (blank keeps existing)" : "Optional SIP password",
          "",
          "password",
        ),
      (data) => {
        if (!data.sipPassword) delete data.sipPassword;
        for (const k of ["extension", "authUsername"])
          if (!data[k]) {
            if (c) data[k] = null;
            else delete data[k];
          }
        confirm(
          `Save ${data.name}? Existing softphone configuration may be affected.`,
          () =>
            request(
              "/connections" + (c ? "/" + c.id : ""),
              c ? "PATCH" : "POST",
              data,
            ),
        );
      },
    );
  }

  function details(c) {
    if (!reset("Connection details", c.name)) return;
    $("content").innerHTML = `<div class="row g-3">${[
      ["Provider", c.provider],
      ["SIP domain", c.sipDomain],
      ["WebSocket URL", c.websocketUrl],
      ["Default extension", c.extension],
      ["Auth username", c.authUsername],
      ["Password", c.hasSipPassword ? "Stored securely" : "Not set"],
      ["Assigned agents", assigned(c.id).length],
      ["Registration status", "Not monitored"],
    ]
      .map(
        ([k, v]) =>
          `<div class="col-md-6"><div class="sip-detail"><small>${k}</small><strong>${esc(v ?? "—")}</strong></div></div>`,
      )
      .join(
        "",
      )}</div><div class="mt-3">${btn("agents", c.id, "Manage assigned agents", "primary")}</div>`;
  }

  function agents(c) {
    if (!reset("Assigned agents", c.name)) return;
    agentPage = 1;
    $("content").innerHTML =
      `<div class="d-flex gap-2 mb-3"><input id="sip-agent-search" class="form-control" placeholder="Search name, email or extension" aria-label="Search agents">${btn("assign", c.id, "+ Assign agent", "primary")}</div><div id="sip-agent-list"></div>`;
    const draw = () => {
      const q = $("agent-search").value.toLowerCase();
      const rows = assigned(c.id).filter((a) =>
        [user(a.userId).name, user(a.userId).email, a.extension]
          .join(" ")
          .toLowerCase()
          .includes(q),
      );
      agentPage = Math.max(1, Math.min(agentPage, Math.ceil(rows.length / 10)));
      $("agent-list").innerHTML =
        `<div class="table-responsive"><table class="table align-middle"><thead><tr><th>User</th><th>Extension</th><th>Assignment</th><th>Actions</th></tr></thead><tbody>${
          rows
            .slice((agentPage - 1) * 10, agentPage * 10)
            .map((a) => {
              const u = user(a.userId);
              return `<tr><td><span class="sip-avatar">${esc((u.name || "?").slice(0, 2).toUpperCase())}</span><strong>${esc(u.name)}</strong><br><small>${esc(u.email)} · ${esc(u.status)}</small></td><td>${esc(a.extension)}<br><small>${esc(a.authUsername)}</small></td><td>${pill(a.enabled ? "Enabled" : "Disabled", a.enabled ? "good" : "bad")}</td><td><div class="d-flex flex-wrap gap-1">${btn("edit-agent", a.id, "Edit")}${btn("toggle", a.id, a.enabled ? "Disable" : "Enable")}${btn("unassign", a.id, "Unassign", "outline-danger")}</div></td></tr>`;
            })
            .join("") ||
          '<tr><td colspan="4" class="text-center py-4">No assigned agents</td></tr>'
        }</tbody></table></div><div class="sip-pagination"><span>${rows.length} users · Page ${agentPage}</span><div><button id="sip-agent-prev" class="btn btn-sm btn-outline-secondary" ${agentPage === 1 ? "disabled" : ""}>Previous</button> <button id="sip-agent-next" class="btn btn-sm btn-outline-secondary" ${agentPage * 10 >= rows.length ? "disabled" : ""}>Next</button></div></div>`;
      $("agent-prev").onclick = () => {
        agentPage--;
        draw();
      };
      $("agent-next").onclick = () => {
        agentPage++;
        draw();
      };
    };
    $("agent-search").oninput = () => {
      agentPage = 1;
      draw();
    };
    draw();
  }

  function assign(c, a) {
    if (!reset(a ? "Edit agent assignment" : "Assign agent", c.name)) return;
    const options = users.filter(
      (u) => u.status === "ACTIVE" && (!a || u.id === a.userId),
    );
    form(
      `<div class="col-12"><label for="sip-user" class="form-label">User</label><select id="sip-user" name="userId" class="form-select" required><option value="">Choose user</option>${options.map((u) => `<option value="${esc(u.id)}" ${a?.userId === u.id ? "selected" : ""}>${esc(u.name)} · ${esc(u.email)}${assignments.some((x) => x.userId === u.id) ? " (already assigned)" : ""}</option>`).join("")}</select></div>` +
        field("extension", "Extension", a?.extension, "text", true, 50) +
        field(
          "authUsername",
          "Authentication username",
          a?.authUsername,
          "text",
          true,
          100,
        ) +
        field("sipPassword", "SIP password", "", "password", true, 512),
      (data) => {
        const old = assignments.find((x) => x.userId === data.userId);
        confirm(
          `Assign ${user(data.userId).name} to ${c.name}, extension ${data.extension}? ${old ? "This replaces the existing assignment and enables it." : ""}`,
          () =>
            request("/agent/assign", "POST", {
              ...data,
              sipConnectionId: c.id,
            }),
        );
      },
    );
  }
  $("modal").addEventListener("hide.bs.modal", (e) => {
    if (busy) e.preventDefault();
  });
  $("modal").addEventListener("hidden.bs.modal", () => {
    pending = null;
    $("form").innerHTML = "";
  });
  $("form").addEventListener("input", () => {
    pending = null;
    $("confirm-box").hidden = true;
  });
  $("cancel-confirm").onclick = () => {
    pending = null;
    $("confirm-box").hidden = true;
  };
  $("confirm").onclick = async () => {
    if (!pending || busy) return;
    busy = true;
    const action = pending;
    $("confirm").disabled = true;
    $("confirm").innerHTML =
      '<span class="spinner-border spinner-border-sm"></span> Saving…';
    $("error").hidden = true;
    try {
      await action();
      pending = null;
      busy = false;
      modal.hide();
      await load();
    } catch (e) {
      $("error").textContent = e.message;
      $("error").hidden = false;
      pending = null;
      $("confirm-box").hidden = true;
    } finally {
      busy = false;
      $("confirm").disabled = false;
      $("confirm").textContent = "Confirm";
    }
  };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-action]");
    if (!b || busy || !ready) return;
    const id = b.dataset.id,
      action = b.dataset.action,
      c = connections.find((x) => x.id === id),
      a = assignments.find((x) => x.id === id);
    if (action === "details" && c) details(c);
    if (action === "agents" && c) agents(c);
    if (action === "edit" && c) edit(c);
    if (action === "assign" && c) assign(c);
    if (action === "edit-agent" && a) {
      const conn = connections.find((x) => x.id === a.sipConnectionId);
      if (conn) assign(conn, a);
    }
    if (action === "delete" && c) {
      reset("Delete connection", c.name);
      confirm(
        `Delete ${c.name}? This also deletes all ${assigned(c.id).length} linked assignments due to the database cascade.`,
        () => request("/connections/" + c.id, "DELETE"),
        true,
      );
    }
    if (a && ["toggle", "unassign"].includes(action)) {
      reset(
        action === "toggle" ? "Change assignment status" : "Unassign agent",
        user(a.userId).name,
      );
      confirm(
        `${action === "toggle" ? (a.enabled ? "Disable" : "Enable") : "Remove"} extension ${a.extension} for ${user(a.userId).name}? This changes Tiara Group configuration, not the PBX account.`,
        () =>
          request(
            "/agent/assignments/" + a.id,
            action === "toggle" ? "PATCH" : "DELETE",
            action === "toggle" ? { enabled: !a.enabled } : undefined,
          ),
        action === "unassign" || a.enabled,
      );
    }
  });
  $("add").onclick = () => { if (canManage) edit(); };
  $("refresh").onclick = load;
  $("search").oninput = () => {
    if (ready) {
      page = 1;
      render();
    }
  };
  $("size").onchange = () => {
    if (ready) {
      page = 1;
      render();
    }
  };
  $("prev").onclick = () => {
    if (ready) {
      page--;
      render();
    }
  };
  $("next").onclick = () => {
    if (ready) {
      page++;
      render();
    }
  };
  load();
})();
