(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (x) =>
    String(x ?? "").replace(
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
  const api = async (p, method = "GET", body) =>
    (
      await window.apiRequest("/api/v1/pbx" + p, {
        method,
        showErrors: false,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
    ).data;
  const modal = bootstrap.Modal.getOrCreateInstance($("editor"));
  let servers = [],
    orgs = [],
    page = 1,
    editing = null,
    busy = false,
    selected = null;
  function fail(e) {
    $("error").hidden = false;
    $("error").textContent = e.message || "Request failed";
  }
  async function run(fn) {
    if (busy) return;
    busy = true;
    $("error").hidden = true;
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      busy = false;
    }
  }
  function render() {
    const a = servers.filter((s) =>
      `${s.name} ${s.host}`
        .toLowerCase()
        .includes($("search").value.toLowerCase()),
    );
    page = Math.min(page, Math.max(1, Math.ceil(a.length / 20)));
    $("rows").innerHTML =
      a
        .slice((page - 1) * 20, page * 20)
        .map(
          (s) =>
            `<tr><td>${esc(s.name)}</td><td>${esc(s.host)}:${s.port}</td><td><button class="btn btn-outline-primary btn-sm" data-test="${esc(s.id)}">Test / Trunks</button> <button class="btn btn-outline-secondary btn-sm" data-edit="${esc(s.id)}">Edit</button></td></tr>`,
        )
        .join("") || '<tr><td colspan="3">No servers</td></tr>';
    $("page").textContent = `Page ${page} · ${a.length} servers`;
    $("prev").disabled = page === 1;
    $("next").disabled = page * 20 >= a.length;
  }
  async function load() {
    [servers, orgs] = await Promise.all([
      api("/servers"),
      api("/organizations"),
    ]);
    $("add").disabled = false;
    render();
  }
  function editor(s) {
    editing = s?.id || null;
    $("name").value = s?.name || "";
    $("host").value = s?.host || "";
    $("username").value = s?.username || "";
    $("host").disabled = $("username").disabled = !!s;
    $("password").value = "";
    $("password").required = !s;
    modal.show();
  }
  async function inventory(id) {
    selected = id;
    $("trunks").textContent = "Loading...";
    const a = await api("/servers/" + id + "/inventory", "POST");
    $("inventoryTitle").textContent =
      "Analog & SIP Trunks: " + servers.find((s) => s.id === id)?.name;
    $("trunks").innerHTML =
      a
        .map(
          (t) =>
            `<div class="border rounded p-3 mb-2"><strong>${esc(t.name)}</strong> <span class="badge text-bg-secondary">${esc(t.trunkType)}</span> <span class="text-secondary">#${esc(t.externalTrunkId)}</span>${t.mapping ? `<div>${esc(t.mapping.organization.name)} · ${t.mapping.enabled ? "Assigned" : "Disabled mapping"}</div>` : `<div class="d-flex gap-2 mt-2"><select class="form-select"><option value="">Select organization</option>${orgs.map((o) => `<option value="${esc(o.id)}">${esc(o.name)} (${esc(o.slug)})</option>`).join("")}</select><button class="btn btn-primary" data-assign="${esc(t.externalTrunkId)}" data-type="${esc(t.trunkType)}">Assign</button></div>`}</div>`,
        )
        .join("") || "No trunks";
  }
  $("add").onclick = () => editor();
  $("refresh").onclick = () => run(load);
  $("search").oninput = () => {
    page = 1;
    render();
  };
  $("prev").onclick = () => {
    page--;
    render();
  };
  $("next").onclick = () => {
    page++;
    render();
  };
  $("rows").onclick = (e) => {
    const b = e.target.closest("button");
    if (!b || busy) return;
    if (b.dataset.edit) editor(servers.find((s) => s.id === b.dataset.edit));
    if (b.dataset.test) run(() => inventory(b.dataset.test));
  };
  $("form").onsubmit = (e) => {
    e.preventDefault();
    run(async () => {
      $("save").disabled = true;
      try {
        const x = {
          name: $("name").value,
          ...($("password").value ? { password: $("password").value } : {}),
        };
        if (!editing)
          Object.assign(x, {
            host: $("host").value,
            port: 18089,
            username: $("username").value,
          });
        await api(
          "/servers" + (editing ? "/" + editing : ""),
          editing ? "PATCH" : "POST",
          x,
        );
        $("password").value = "";
        modal.hide();
        await load();
      } finally {
        $("save").disabled = false;
      }
    });
  };
  $("trunks").onclick = (e) => {
    const b = e.target.closest("[data-assign]");
    if (!b || busy) return;
    const organizationId = b.parentElement.querySelector("select").value;
    if (
      !organizationId ||
      !confirm("Assign this trunk permanently to the selected organization?")
    )
      return;
    run(async () => {
      await api("/servers/" + selected + "/assign", "POST", {
        organizationId,
        externalTrunkId: b.dataset.assign,
        trunkType: b.dataset.type,
      });
      await inventory(selected);
    });
  };
  run(load);
})();
