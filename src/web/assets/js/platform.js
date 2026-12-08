(() => {
  "use strict";

  const API_BASE = "/api/v1/platform";
  const TOKEN_KEY = "bevatel_platform_token";

  const $ = (id) => document.getElementById(id);

  const navigation = [
    {
      label: "Dashboard",
      icon: "layout-dashboard",
      permission: "platform.dashboard.view",
      path: "/platform/dashboard",
    },
    {
      label: "Organizations",
      icon: "building-2",
      permission: "platform.organizations.view",
      path: "/platform/organizations",
    },
    {
      label: "Registrations",
      icon: "clipboard-check",
      permission: "platform.registrations.view",
      path: "/platform/registrations",
    },
    {
      label: "Packages",
      icon: "package",
      permission: "platform.plans.view",
      path: "/platform/plans",
    },
    {
      label: "Subscriptions",
      icon: "credit-card",
      permission: "platform.subscriptions.view",
      path: "/platform/subscriptions",
    },
    {
      label: "Billing",
      icon: "wallet",
      permission: "platform.billing.view",
      path: "/platform/billing",
    },
    {
      label: "Landing Page",
      icon: "globe",
      permission: "platform.landing.view",
      path: "/platform/landing",
    },
    {
      label: "Email Templates",
      icon: "mail",
      permission: "platform.email.manage",
    },
    {
      label: "Platform Users",
      icon: "users",
      permission: "platform.users.view",
      path: "/platform/users",
    },
    {
      label: "Roles",
      icon: "shield",
      permission: "platform.permissions.view",
      path: "/platform/roles",
    },
    {
      label: "Permissions",
      icon: "shield-check",
      permission: "platform.permissions.view",
      path: "/platform/permissions",
    },
    {
      label: "Audit Logs",
      icon: "scroll-text",
      permission: "platform.audit.view",
    },
    {
      label: "Settings",
      icon: "settings",
      permission: "platform.settings.manage",
    },
  ];

  function refreshIcons() {
    window.lucide?.createIcons();
  }

  function getToken() {
    return sessionStorage.getItem(TOKEN_KEY);
  }

  function clearToken() {
    sessionStorage.removeItem(TOKEN_KEY);
  }

  function redirectToLogin() {
    clearToken();
    window.location.replace("/platform/login");
  }

  async function apiRequest(path, options = {}) {
    const { auth = true, method = "GET", body } = options;

    const headers = {
      Accept: "application/json",
    };

    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    if (auth) {
      const token = getToken();

      if (!token) {
        redirectToLogin();
        throw new Error("Authentication required.");
      }

      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      cache: "no-store",
      body: body === undefined ? undefined : JSON.stringify(body),
    });

    const result = await response.json().catch(() => ({}));

    if (response.status === 401 && auth) {
      redirectToLogin();
      throw new Error("Session expired.");
    }

    if (!response.ok || result.success === false) {
      throw new Error(
        result.message || result.code || `Request failed (${response.status})`,
      );
    }

    return result.data;
  }

  function showError(id, message) {
    const element = $(id);

    if (!element) return;

    element.textContent = message;
    element.classList.remove("d-none");
  }

  function hideError(id) {
    $(id)?.classList.add("d-none");
  }

  function initializeLogin() {
    const form = $("platformLoginForm");

    if (!form) return;

    form.addEventListener("submit", async (event) => {
      event.preventDefault();

      hideError("loginError");

      const button = $("loginButton");

      button.disabled = true;
      button.textContent = "Signing in...";

      try {
        const result = await apiRequest("/auth/login", {
          method: "POST",
          auth: false,
          body: {
            email: $("email").value.trim(),
            password: $("password").value,
          },
        });

        if (!result?.accessToken) {
          throw new Error("Invalid authentication response.");
        }

        sessionStorage.setItem(TOKEN_KEY, result.accessToken);

        window.location.replace("/platform/dashboard");
      } catch (error) {
        showError("loginError", error.message);
      } finally {
        button.disabled = false;
        button.textContent = "Sign in";
      }
    });
  }

  function renderNavigation(permissions) {
    const container = $("platformNavigation");

    container.replaceChildren();

    for (const item of navigation) {
      if (!permissions.includes(item.permission)) {
        continue;
      }

      const link = document.createElement("a");

      link.className = "sidebar-link";

      if (item.path) {
        link.href = item.path;

        if (location.pathname === item.path) {
          link.classList.add("active");
        }
      } else {
        link.classList.add("disabled");
        link.setAttribute("aria-disabled", "true");
        link.title = "Module not available yet";
      }

      const icon = document.createElement("i");
      icon.setAttribute("data-lucide", item.icon);

      const label = document.createElement("span");
      label.textContent = item.label;

      link.append(icon, label);
      container.appendChild(link);
    }

    refreshIcons();
  }

  function renderOrganizationCards(data) {
    const cards = [
      {
        label: "Organizations",
        value: data.total,
        icon: "building-2",
        color: "indigo",
      },
      {
        label: "Active",
        value: data.active,
        icon: "circle-check",
        color: "green",
      },
      {
        label: "Pending",
        value: data.pending,
        icon: "clock",
        color: "orange",
      },
      {
        label: "Suspended",
        value: data.suspended,
        icon: "shield-alert",
        color: "red",
      },
      {
        label: "Rejected",
        value: data.rejected,
        icon: "circle-x",
        color: "gray",
      },
    ];

    const container = $("organizationCards");

    container.replaceChildren();

    for (const item of cards) {
      const column = document.createElement("div");

      column.className = "col-6 col-lg";

      column.innerHTML = `
                <div class="platform-card h-100">
                    <div class="stat-icon stat-${item.color}">
                        <i data-lucide="${item.icon}"></i>
                    </div>

                    <div class="stat-value mt-3"></div>
                    <div class="stat-label"></div>
                </div>
            `;

      column.querySelector(".stat-value").textContent = Number(
        item.value ?? 0,
      ).toLocaleString();

      column.querySelector(".stat-label").textContent = item.label;

      container.appendChild(column);
    }

    refreshIcons();
  }

  function renderDistribution(data) {
    const items = [
      ["Active", data.active, "bg-success"],
      ["Pending", data.pending, "bg-warning"],
      ["Suspended", data.suspended, "bg-danger"],
      ["Rejected", data.rejected, "bg-secondary"],
    ];

    const container = $("organizationDistribution");

    container.replaceChildren();

    for (const [label, count, color] of items) {
      const total = Number(data.total) || 0;
      const value = Number(count) || 0;

      const percentage = total
        ? Math.min(100, Math.max(0, (value / total) * 100))
        : 0;

      const element = document.createElement("div");

      element.className = "mb-4";

      element.innerHTML = `
                <div class="d-flex
                            justify-content-between mb-2">
                    <span class="distribution-label"></span>
                    <strong class="distribution-value"></strong>
                </div>

                <div class="progress"
                     role="progressbar"
                     aria-valuemin="0"
                     aria-valuemax="100">
                    <div class="progress-bar ${color}"></div>
                </div>
            `;

      element.querySelector(".distribution-label").textContent = label;

      element.querySelector(".distribution-value").textContent =
        `${value} (${percentage.toFixed(1)}%)`;

      const progress = element.querySelector(".progress");

      progress.setAttribute("aria-label", label);
      progress.setAttribute("aria-valuenow", String(percentage));

      element.querySelector(".progress-bar").style.width = `${percentage}%`;

      container.appendChild(element);
    }
  }

  async function initializeDashboard() {
    if (!$("platformApp")) return;

    if (!getToken()) {
      redirectToLogin();
      return;
    }

    try {
      const user = await apiRequest("/auth/me");

      const permissions = Array.isArray(user.permissions)
        ? user.permissions
        : [];

      $("platformUserName").textContent = user.name;
      $("platformUserRole").textContent = user.role;

      renderNavigation(user.role === "OWNER" ? permissions : permissions.filter(p => !["platform.users.view", "platform.permissions.view"].includes(p)));

      $("platformApp").classList.remove("d-none");

      if ($("accessContent")) {
        await window.initializePlatformAccess(apiRequest, permissions, user);
        return;
      }
      if ($("registrationContent")) {
        await window.initializeRegistrations(apiRequest, permissions);
        return;
      }
      if ($("landingContent")) {
        await window.initializeLanding(apiRequest, permissions);
        return;
      }
      if ($("billingContent")) {
        await window.initializeBilling(apiRequest, permissions);
        return;
      }
      if ($("subscriptionContent")) {
        await window.initializeSubscriptions(apiRequest, permissions);
        return;
      }
      if ($("catalogContent")) {
        await window.initializePlatformCatalog(apiRequest, permissions);
        return;
      }
      if ($("organizationsContent")) {
        await initializeOrganizations(permissions);
        return;
      }

      if (!permissions.includes("platform.dashboard.view")) {
        showError(
          "dashboardError",
          "You do not have permission to view this dashboard.",
        );
        return;
      }

      const data = await apiRequest("/dashboard");

      renderOrganizationCards(data.organizations);
      renderDistribution(data.organizations);

      $("totalUsers").textContent = data.users.total;

      $("activeUsers").textContent = data.users.active;

      $("dashboardContent").classList.remove("d-none");
    } catch (error) {
      $("platformApp").classList.remove("d-none");

      showError("dashboardError", error.message);
    } finally {
      $("platformLoading").classList.add("d-none");
      refreshIcons();
    }
  }

  async function initializeOrganizations(permissions) {
    if (!permissions.includes("platform.organizations.view"))
      throw new Error("Permission denied.");
    let page = 1,
      total = 0,
      busy = false;
    const button = (label, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-sm btn-outline-primary me-1";
      b.textContent = label;
      PlatformUI.icon(
        b,
        { Details: "eye", Edit: "edit", Users: "users", Audit: "scroll-text" }[
          label
        ] || "check",
      );
      b.addEventListener("click", async () => {
        if (busy) return;
        try {
          await fn();
        } catch (e) {
          showError("dashboardError", e.message);
        }
      });
      return b;
    };
    function showDetails(title, ...nodes) {
      $("orgDetailTitle").textContent = title;
      $("orgDetails").replaceChildren(...nodes);
      bootstrap.Modal.getOrCreateInstance($("orgDetailModal")).show();
    }
    let editing = null;
    const editor = $("orgEditor");
    function openEditor(item) {
      editing = item?.id ?? null;
      editor.reset();
      $("orgEditorTitle").textContent = editing
        ? "Edit organization"
        : "Create organization";
      $("orgName").value = item?.name ?? "";
      $("orgSlug").value = item?.slug ?? "";
      $("orgAdminFields").classList.toggle("d-none", !!editing);
      for (const id of ["orgAdminName", "orgAdminEmail", "orgAdminPassword"])
        $(id).required = !editing;
      editor.classList.remove("d-none");
      $("orgName").focus();
    }
    if (permissions.includes("platform.organizations.create"))
      $("orgCreate").classList.remove("d-none");
    $("orgCreate").addEventListener("click", () => openEditor(null));
    $("orgCancel").addEventListener("click", () => {
      editor.reset();
      editor.classList.add("d-none");
    });
    editor.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (busy) return;
      busy = true;
      try {
        const body = { name: $("orgName").value, slug: $("orgSlug").value };
        if (!editing)
          body.admin = {
            name: $("orgAdminName").value,
            email: $("orgAdminEmail").value,
            password: $("orgAdminPassword").value,
          };
        await apiRequest("/organizations" + (editing ? "/" + editing : ""), {
          method: editing ? "PATCH" : "POST",
          body,
        });
        editor.reset();
        editor.classList.add("d-none");
        page = 1;
      } catch (e) {
        showError("dashboardError", e.message);
        return;
      } finally {
        busy = false;
      }
      await load().catch((e) => showError("dashboardError", e.message));
    });
    async function load() {
      if (busy) return;
      busy = true;
      try {
        const q = new URLSearchParams({
          page: String(page),
          perPage: "20",
          search: $("orgSearch").value.trim(),
        });
        if ($("orgStatus").value) q.set("status", $("orgStatus").value);
        const data = await apiRequest("/organizations?" + q);
        total = data.total;
        $("orgRows").replaceChildren();
        $("orgStats").replaceChildren();
        for (const status of ["ACTIVE", "PENDING", "SUSPENDED", "REJECTED"]) {
          const col = document.createElement("div");
          col.className = "col-6 col-lg";
          const card = document.createElement("div");
          card.className = "platform-card";
          card.textContent =
            status +
            ": " +
            (data.groups.find((g) => g.status === status)?._count._all ?? 0);
          col.append(card);
          $("orgStats").append(col);
        }
        for (const item of data.items) {
          const tr = document.createElement("tr");
          for (const value of [
            item.name,
            item.status,
            item._count.users,
            item._count.channelAccounts,
          ]) {
            const td = document.createElement("td");
            td.textContent = value;
            tr.append(td);
          }
          const actions = document.createElement("td");
          actions.append(
            button("Details", async () => {
              const d = await apiRequest("/organizations/" + item.id);
              showDetails(
                d.name,
                PlatformUI.summary([
                  ["Name", d.name],
                  ["Slug", d.slug],
                  ["Status", d.status],
                  ["Created", new Date(d.createdAt).toLocaleString()],
                ]),
              );
            }),
          );
          if (permissions.includes("platform.organizations.update"))
            actions.append(button("Edit", async () => openEditor(item)));
          if (permissions.includes("platform.organizations.users.view"))
            actions.append(
              button("Users", async () => {
                const d = await apiRequest(
                  "/organizations/" + item.id + "/users?perPage=100",
                );
                showDetails(
                  item.name + " · Users",
                  PlatformUI.table(
                    ["Name", "Email", "Role", "Status"],
                    d.items.map((u) => [u.name, u.email, u.role, u.status]),
                  ),
                  PlatformUI.node(
                    "p",
                    "Showing " + d.items.length + " of " + d.total,
                    "small text-secondary",
                  ),
                );
              }),
            );
          if (permissions.includes("platform.audit.view"))
            actions.append(
              button("Audit", async () => {
                const logs = await apiRequest(
                  "/organizations/" + item.id + "/audit-logs",
                );
                showDetails(
                  item.name + " · Audit",
                  PlatformUI.table(
                    ["Date", "Action", "Actor", "Metadata"],
                    logs.map((l) => [
                      new Date(l.createdAt).toLocaleString(),
                      l.action,
                      l.platformUser?.name ?? "Unknown",
                      JSON.stringify(l.metadata),
                    ]),
                  ),
                );
              }),
            );
          const options = {
            PENDING: ["approve", "reject"],
            ACTIVE: ["suspend"],
            SUSPENDED: ["activate"],
            REJECTED: [],
          };
          for (const action of options[item.status] ?? []) {
            if (!permissions.includes("platform.organizations." + action))
              continue;
            actions.append(
              button(action, async () => {
                const reason = window.prompt(
                  "Reason for " + action + " " + item.name,
                );
                if (!reason || reason.trim().length < 3) return;
                if (!window.confirm("Confirm " + action + "?")) return;
                busy = true;
                try {
                  await apiRequest("/organizations/" + item.id + "/" + action, {
                    method: "POST",
                    body: { reason },
                  });
                } finally {
                  busy = false;
                }
                await load();
              }),
            );
          }
          tr.append(actions);
          $("orgRows").append(tr);
        }
        $("orgPage").textContent =
          "Page " +
          page +
          " / " +
          Math.max(1, Math.ceil(total / 20)) +
          " (" +
          total +
          " results)";
        $("orgPrev").disabled = page <= 1;
        $("orgNext").disabled = page * 20 >= total;
        $("organizationsContent").classList.remove("d-none");
      } finally {
        busy = false;
      }
    }
    const run = () =>
      load().catch((e) => showError("dashboardError", e.message));
    $("orgFilter").addEventListener("submit", (e) => {
      e.preventDefault();
      if (busy) return;
      page = 1;
      run();
    });
    $("orgPrev").addEventListener("click", () => {
      if (!busy && page > 1) {
        page--;
        run();
      }
    });
    $("orgNext").addEventListener("click", () => {
      if (!busy && page * 20 < total) {
        page++;
        run();
      }
    });
    await load();
  }

  function initializeActions() {
    $("sidebarToggle")?.addEventListener("click", () => {
      const className =
        window.innerWidth < 992 ? "sidebar-open" : "sidebar-collapsed";

      document.body.classList.toggle(className);
    });

    $("logoutButton")?.addEventListener("click", async () => {
      try {
        await apiRequest("/auth/logout", {
          method: "POST",
        });

        redirectToLogin();
      } catch (error) {
        showError("dashboardError", error.message);
      }
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    refreshIcons();
    initializeLogin();
    initializeActions();
    initializeDashboard();
  });
})();
