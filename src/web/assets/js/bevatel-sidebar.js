const BV_SIDEBAR_RULES = Object.freeze({
  dashboard: ["dashboard.view"],
  conversations: [
    "conversations.view.own",
    "conversations.view.team",
    "conversations.view.organization",
  ],
  contacts: ["contacts.view"],
  "whatsapp-templates": ["whatsapp.templates.view"],
  campaigns: ["campaigns.view"],
  teams: ["teams.view"],
  users: ["users.view"],
  roles: "platform",
  permissions: "platform",
  "user-role-assignments": "platform",
  channels: ["channels.view"],
  "sip-management": ["sip.manage", "sip.assign"],
  "pbx-servers": "platform",
  "pbx-routing": ["pbx.routing.view"],
  "ring-groups": ["ringgroups.view"],
  "call-recordings": ["recordings.play"],
  reports: ["reports.view"],
  settings: ["settings.view"],
  notifications: ["notifications.view"],
});

function bvSidebarStore() {
  let host = window;
  try {
    if (window.parent !== window && window.parent.__bevatelPersistentShell)
      host = window.parent;
  } catch (_) {}
  return (host.__bvSidebarPermissionStore ||= {
    token: null,
    data: null,
    until: 0,
    pending: null,
  });
}

async function bvSidebarPermissions() {
  const token = localStorage.getItem("bevatel_token");
  const store = bvSidebarStore();
  if (store.token !== token)
    Object.assign(store, { token, data: null, until: 0, pending: null });
  if (!token) return null;
  if (store.pending) return store.pending;
  if (Date.now() < store.until) return store.data;
  const task = (async () => {
    try {
      const result = await window.apiRequest("/api/auth/me/permissions", {
        showErrors: false,
        redirectOnUnauthorized: false,
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = result?.data;
      if (
        !result?.success ||
        !Array.isArray(data?.permissions) ||
        typeof data.platformAdmin !== "boolean"
      )
        throw new Error("Invalid permission response");
      if (store.token === token) {
        store.data = data;
        store.until = Date.now() + 60000;
      }
      return data;
    } catch (error) {
      if (store.token === token) {
        store.data = null;
        store.until = Date.now() + (error.status === 429 ? 60000 : 15000);
      }
      return null;
    }
  })();
  store.pending = task;
  try {
    return await task;
  } finally {
    if (store.pending === task) store.pending = null;
  }
}

class BevatelSidebar extends HTMLElement {
  connectedCallback() {
    if (this.dataset.initialized === "true") return;
    this.dataset.initialized = "true";
    const activePage = location.pathname.replace(/\/$/, "").split("/").pop();
    const currentPage = activePage === "admin" ? "dashboard" : activePage;
    const items = [
      ["dashboard", "/admin/dashboard", "Dashboard", "layout-dashboard"],
      [
        "conversations",
        "/admin/conversations",
        "Conversations",
        "messages-square",
      ],
      ["contacts", "/admin/contacts", "Contacts", "contact-round"],
      [
        "whatsapp-templates",
        "/admin/whatsapp-templates",
        "WhatsApp Templates",
        "file-text",
      ],
      ["campaigns", "/admin/campaigns", "Campaigns", "megaphone"],
      ["teams", "/admin/teams", "Teams", "users-round"],
      ["users", "/admin/users", "Users", "user-round"],
      ["roles", "/admin/roles", "Roles", "shield-check"],
      ["permissions", "/admin/permissions", "Permissions", "key-round"],
      [
        "user-role-assignments",
        "/admin/user-role-assignments",
        "User Role Assignments",
        "user-round-check",
      ],
      ["channels", "/admin/channels", "Channels", "radio-tower"],
      [
        "sip-management",
        "/admin/sip-management",
        "SIP Management",
        "phone-cog",
      ],
      ["pbx-servers", "/admin/pbx-servers", "PBX Servers", "server"],
      ["pbx-routing", "/admin/pbx-routing", "PBX Routing", "route"],
      ["ring-groups", "/admin/ring-groups", "Ring Groups", "phone-call"],
      [
        "call-recordings",
        "/admin/call-recordings",
        "Call Recordings",
        "audio-lines",
      ],
      ["reports", "/admin/reports", "Reports", "chart-column"],
    ];
    const groups = [
      ["Workspace", ["dashboard", "conversations", "contacts", "reports"]],
      ["Messaging", ["channels", "whatsapp-templates", "campaigns"]],
      ["Telephony", ["sip-management", "pbx-servers", "pbx-routing", "ring-groups", "call-recordings"]],
      ["Administration", ["teams", "users", "roles", "permissions", "user-role-assignments"]],
    ];
    this.innerHTML = `
      <aside class="app-sidebar" aria-label="Main sidebar">
        <a class="app-sidebar-logo" href="/admin/profile" aria-label="Rabit home">
          <span class="app-sidebar-logo-inner">R</span><span class="bv-sidebar-brand">Rabit<small>Contact Center</small></span>
        </a>
        <button type="button" class="bv-sidebar-close" aria-label="Collapse sidebar" title="Collapse sidebar">${this.icon("panel-left-close")}</button><div class="app-sidebar-divider"></div>
        <nav class="app-sidebar-navigation" aria-label="Main navigation">
          ${groups.map(([label, keys]) => `<section class="bv-sidebar-group" hidden><div class="bv-sidebar-group-title">${label}</div>${keys.map(key => items.find(item => item[0] === key)).filter(Boolean).map(([page, href, title, icon]) => this.createItem({ page, activePage: currentPage, href, title, icon })).join("")}</section>`).join("")}
        </nav>
        <div class="app-sidebar-bottom">
          ${this.createItem({ page: "settings", activePage: currentPage, href: "/admin/settings", title: "Settings", icon: "settings" })}
          <a href="/admin/notifications" id="sidebar-notifications-link" data-bv-permission="notifications" style="display:none!important" class="app-sidebar-item notification-bell ${currentPage === "notifications" ? "active" : ""}" title="Notifications" aria-label="Notifications" ${currentPage === "notifications" ? 'aria-current="page"' : ""}>
            ${this.icon("bell")}<span id="notificationBadge" class="notification-badge" hidden>0</span><span class="app-sidebar-tooltip">Notifications</span>
          </a>
          <button id="sidebar-logout-button" type="button" class="app-sidebar-item app-sidebar-button" title="Logout" aria-label="Logout">
            ${this.icon("log-out")}<span class="app-sidebar-tooltip">Logout</span>
          </button>
          <a id="sidebar-user-avatar" href="/admin/profile" class="app-sidebar-user-avatar ${currentPage === "profile" ? "active" : ""}" title="My Profile" aria-label="My Profile">
            <span id="sidebar-user-initials" class="app-sidebar-user-initials">U</span><span class="app-sidebar-tooltip">My Profile</span>
          </a>
        </div>
      </aside>`;
    this.querySelector(".bv-sidebar-close").addEventListener("click", () => this.toggle());
    this.media = window.matchMedia("(max-width: 900px)");
    this.onMedia = () => this.setCollapsed(this.media.matches || this.savedCollapsed());
    this.media.addEventListener("change", this.onMedia);
    this.onMedia();
    this.initializeUser();
    this.initializeLogout();
    this.onPermissionRefresh = () => {
      if (!document.hidden) void this.refreshPermissions();
    };

    this.onPermissionStorage = (event) => {
      if (event.key === "bevatel_token" || event.key === null) {
        this.applyPermissions(null);
        void this.refreshPermissions();
      }
    };

    document.addEventListener("visibilitychange", this.onPermissionRefresh);
    window.addEventListener("storage", this.onPermissionStorage);
    this.permissionInterval = setInterval(this.onPermissionRefresh, 60000);
    if (document.readyState === "loading")
      document.addEventListener("DOMContentLoaded", this.onPermissionRefresh, {
        once: true,
      });
    else void this.refreshPermissions();
  }

  disconnectedCallback() {
    this.media?.removeEventListener("change", this.onMedia);
    clearInterval(this.permissionInterval);
    document.removeEventListener("DOMContentLoaded", this.onPermissionRefresh);
    document.removeEventListener("visibilitychange", this.onPermissionRefresh);
    window.removeEventListener("storage", this.onPermissionStorage);
    delete this.dataset.initialized;
  }
  savedCollapsed() {
    try { return sessionStorage.getItem("rabit.sidebar.collapsed") === "1"; } catch (_) { return false; }
  }
  setCollapsed(collapsed) {
    document.documentElement.dataset.rabitSidebar = collapsed ? "collapsed" : "expanded";
    document.dispatchEvent(new CustomEvent("rabit:sidebar-state", { detail: { collapsed } }));
  }
  toggle() {
    const collapsed = document.documentElement.dataset.rabitSidebar !== "collapsed";
    try { sessionStorage.setItem("rabit.sidebar.collapsed", collapsed ? "1" : "0"); } catch (_) {}
    this.setCollapsed(collapsed);
  }
  async refreshPermissions() {
    const token = localStorage.getItem("bevatel_token");
    const sequence = (this.permissionSequence =
      (this.permissionSequence || 0) + 1);
    const data = await bvSidebarPermissions();
    if (
      !this.isConnected ||
      sequence !== this.permissionSequence ||
      token !== localStorage.getItem("bevatel_token")
    )
      return;
    this.applyPermissions(data);
  }
  applyPermissions(data) {
    const permissions = new Set(data?.permissions || []);
    let first = null;
    for (const item of this.querySelectorAll("[data-bv-permission]")) {
      const key = item.dataset.bvPermission;
      const rule = BV_SIDEBAR_RULES[key];
      // Settings has no registered page in this snapshot.
      const allowed =
        key !== "settings" &&
        !!data &&
        (rule === "platform"
          ? data.platformAdmin === true
          : Array.isArray(rule) && rule.some((p) => permissions.has(p)));
      if (allowed) {
        item.style.removeProperty("display");
        if (!first && item.tagName === "A") first = item;
      } else item.style.setProperty("display", "none", "important");
    }
    for (const group of this.querySelectorAll(".bv-sidebar-group")) {
      group.hidden = !Array.from(group.querySelectorAll("[data-bv-permission]")).some(item => item.style.display !== "none");
    }
    if (data && !this.activeMenuScrolled) {
      const active = this.querySelector(".app-sidebar-navigation .active:not([style*=\"display\"])");
      if (active) active.scrollIntoView({ block: "nearest", inline: "nearest" });
      this.activeMenuScrolled = true;
    }
    this.querySelector(".app-sidebar-logo").href =
      first?.href || "/admin/profile";
  }
  icon(name) {
    const paths = {
      "panel-left-close": '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18m7-13-4 4 4 4"/>',
      "file-text":
        '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h8"/>',
      "user-round":
        '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
      "user-round-check":
        '<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a7 7 0 0 1 11-5.7M15 18l2 2 5-5"/>',
      "phone-cog":
        '<path d="M13 20a18 18 0 0 1-11-16l4-2 4 5-3 3a13 13 0 0 0 5 5"/><circle cx="18" cy="17" r="3"/><path d="M18 12v2m0 6v2m-5-5h2m6 0h2m-8.5-3.5 1.4 1.4m4.2 4.2 1.4 1.4m0-7-1.4 1.4m-4.2 4.2-1.4 1.4"/>',
      server:
        '<rect x="3" y="3" width="18" height="7" rx="2"/><rect x="3" y="14" width="18" height="7" rx="2"/><path d="M7 6.5h.01M7 17.5h.01M11 6.5h6M11 17.5h6"/>',

      "shield-check":
        '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/>',
      "key-round":
        '<circle cx="8" cy="8" r="5"/><path d="m12 12 9 9m-4-4 3-3"/>',
      "contact-round":
        '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="12" cy="10" r="3"/><path d="M6 19v-1a6 6 0 0 1 12 0v1"/>',
      network:
        '<rect x="9" y="2" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="16" y="16" width="6" height="6" rx="1"/><path d="M12 8v4M5 16v-4h14v4"/>',
      route:
        '<circle cx="5" cy="5" r="2"/><circle cx="19" cy="19" r="2"/><path d="M7 5h10a4 4 0 0 1 0 8H7a3 3 0 0 0 0 6h10"/>',
      "audio-lines":
        '<path d="M2 10v4M6 6v12M10 3v18M14 8v8M18 5v14M22 10v4"/>',

      "layout-dashboard":
        '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
      "messages-square":
        '<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8A8.5 8.5 0 0 1 12.5 20a8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7A8.4 8.4 0 0 1 4 11.5 8.5 8.5 0 0 1 12.5 3H13a8.5 8.5 0 0 1 8 8.5Z"/>',
      "users-round":
        '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
      megaphone: '<path d="m3 11 18-5v12L3 13v-2ZM7 14l2 7h4l-2-6"/>',
      users:
        '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
      "user-round-cog":
        '<circle cx="10" cy="8" r="4"/><path d="M2 21a8 8 0 0 1 12-6.9"/><circle cx="18" cy="18" r="3"/><path d="M18 13v2m0 6v2m5-5h-2m-6 0h-2"/>',
      "radio-tower":
        '<circle cx="12" cy="12" r="2"/><path d="M16.24 7.76a6 6 0 0 1 0 8.48M7.76 7.76a6 6 0 0 0 0 8.48M19.07 4.93a10 10 0 0 1 0 14.14M4.93 4.93a10 10 0 0 0 0 14.14"/>',
      "chart-column":
        '<path d="M3 3v18h18"/><rect x="7" y="12" width="3" height="6" rx=".5"/><rect x="12" y="8" width="3" height="10" rx=".5"/><rect x="17" y="5" width="3" height="13" rx=".5"/>',
      "phone-call":
        '<path d="M22 16.92v3a2 2 0 0 1-2.18 2A19.79 19.79 0 0 1 11.19 18a19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.09 3.18 2 2 0 0 1 4.08 1h3a2 2 0 0 1 2 1.72l.48 2.81a2 2 0 0 1-.57 1.73L7.1 9.15a16 16 0 0 0 7.75 7.75l1.89-1.89a2 2 0 0 1 1.73-.57l2.81.48A2 2 0 0 1 22 16.92Z"/><path d="M15 2a7 7 0 0 1 7 7M15 6a3 3 0 0 1 3 3"/>',
      headphones:
        '<path d="M3 14v-3a9 9 0 0 1 18 0v3"/><path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-5ZM21 14h-3a2 2 0 0 0-2 2v3a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-5Z"/>',
      settings:
        '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.86 2.86-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.56V21H10v-.04a1.7 1.7 0 0 0-1-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06-2.86-2.86.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1H3v-4h.04A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.88L4.2 7.06 7.06 4.2l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.56V3h4v.04A1.7 1.7 0 0 0 15 4.6a1.7 1.7 0 0 0 1.88-.34l.06-.06 2.86 2.86-.06.06A1.7 1.7 0 0 0 19.4 9a1.7 1.7 0 0 0 1.56 1H21v4h-.04A1.7 1.7 0 0 0 19.4 15Z"/>',
      bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',
      "log-out":
        '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    };
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || ""}</svg>`;
  }
  createItem({ page, activePage, href, title, icon }) {
    const active = page === activePage;
    return `<a href="${href}" data-bv-permission="${page}" style="display:none!important" class="app-sidebar-item ${active ? "active" : ""}" title="${title}" aria-label="${title}" ${active ? 'aria-current="page"' : ""}>${this.icon(icon)}<span class="app-sidebar-tooltip">${title}</span></a>`;
  }
  initializeUser() {
    const avatar = this.querySelector("#sidebar-user-avatar");
    const initialsElement = this.querySelector("#sidebar-user-initials");
    let name = "",
      email = "";
    for (const key of ["bevatel_user", "user", "auth_user"]) {
      try {
        const user = JSON.parse(localStorage.getItem(key) || "null");
        if (user && typeof user === "object") {
          name = user.name || user.fullName || "";
          email = user.email || "";
          if (name || email) break;
        }
      } catch (error) {
        console.warn("Invalid stored user:", key, error);
      }
    }
    email ||= localStorage.getItem("bevatel_email") || "";
    const words = String(name || email || "User")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    initialsElement.textContent =
      words.length > 1
        ? (words[0][0] + words[1][0]).toUpperCase()
        : (words[0] || "U").slice(0, 2).toUpperCase();
    avatar.title = name ? `${name} - My Profile` : "My Profile";
  }

  initializeLogout() {
    this.querySelector("#sidebar-logout-button")?.addEventListener(
      "click",
      () => {
        const keys = [
          "bevatel_token",
          "bevatel_email",
          "bevatel_user",
          "bevatel_user_id",
          "user",
          "auth_user",
        ];
        for (const key of keys) {
          localStorage.removeItem(key);
        }
        const store = bvSidebarStore();
        Object.assign(store, {
          token: null,
          data: null,
          until: 0,
          pending: null,
        });
        let host = window;
        try {
          if (
            window.parent !== window &&
            window.parent.__bevatelPersistentShell
          ) {
            host = window.parent;
          }
        } catch (_) {}
        host.location.replace("/login");
      },
    );
  }
}

if (!customElements.get("bevatel-sidebar"))
  customElements.define("bevatel-sidebar", BevatelSidebar);

window.rabitSyncSidebarButton = function (button) {
  const expanded = document.documentElement.dataset.rabitSidebar !== "collapsed";
  button.setAttribute("aria-expanded", String(expanded));
  button.setAttribute("aria-label", expanded ? "Collapse sidebar" : "Expand sidebar");
  button.title = button.getAttribute("aria-label");
  button.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18 ${expanded ? "m7-13-4 4 4 4" : "m3-13 4 4-4 4"}"/></svg>`;
};
const bvInboxToggle = document.querySelector(".bv-inbox-sidebar-toggle");
if (bvInboxToggle) {
  const sync = () => window.rabitSyncSidebarButton(bvInboxToggle);
  bvInboxToggle.addEventListener("click", () => document.querySelector("bevatel-sidebar")?.toggle());
  document.addEventListener("rabit:sidebar-state", sync);
  sync();
}
