(() => {
  "use strict";

  if (window.__bevatelNotificationsInitialized) {
    console.warn(
      "[Notifications] Already initialized; check duplicate script tags.",
    );
    return;
  }
  window.__bevatelNotificationsInitialized = true;

  const API = "/api/notifications";
  const token = () => localStorage.getItem("bevatel_token");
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

  let drawerOpen = false;
  let loading = false;
  let countRequestId = 0;

  let pendingNotificationRefresh = false;

  async function request(path, options = {}) {
    const authToken = token();
    if (!authToken) throw new Error("Please sign in to view notifications.");

    const response = await fetch(`${API}${path}`, {
      ...options,
      cache: "no-store",
      credentials: "same-origin",
      headers: {
        Authorization: `Bearer ${authToken}`,
        ...(options.headers || {}),
      },
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.success === false) {
      throw new Error(
        payload.message || `Notification request failed (${response.status})`,
      );
    }
    return payload.data ?? {};
  }

  function initializeRealtimeNotifications() {
    if (typeof window.io !== "function") {
      console.error("[Notifications] Socket.IO client library is not loaded");
      return;
    }

    let socket = window.bevatelSocket;
    if (!socket) {
      const authToken = token();
      if (!authToken) {
        console.warn("[Notifications] No authentication token");
        return;
      }

      socket = window.io({
        auth: {
          token: authToken,
        },
        transports: ["websocket", "polling"],
        reconnection: true,
        reconnectionAttempts: Infinity,
      });

      window.bevatelSocket = socket;
    }

    socket.on("connect", () => {
      // console.log('[Notifications] Socket connected:', socket.id);
      refreshCount();
      if (drawerOpen) {
        loadNotifications();
      }
    });

    socket.on("notification.created", (notification) => {
      // console.log('🔔 REALTIME NOTIFICATION RECEIVED:',notification);
      refreshCount();
      if (drawerOpen) {
        loadNotifications();
      }
    });

    socket.on("connect_error", (error) => {
      console.error("[Notifications] Socket connection failed:", error.message);
    });

    socket.on("disconnect", (reason) => {
      console.warn("[Notifications] Socket disconnected:", reason);
    });
  }

  function ensureDrawer() {
    if ($("notificationDrawer") && $("notificationOverlay")) return;

    const wrapper = document.createElement("div");
    wrapper.innerHTML = `
      <div id="notificationOverlay" class="notification-overlay" hidden></div>
      <aside id="notificationDrawer" class="notification-drawer"
        role="dialog" aria-modal="true" aria-labelledby="notificationDrawerTitle" hidden>
        <header class="notification-header">
          <h2 id="notificationDrawerTitle">Unread Notifications</h2>
          <div class="notification-header-actions">
            <button id="notificationClose" type="button" aria-label="Close notifications">×</button>
          </div>
        </header>
        <div class="notification-toolbar">
          <span id="notificationUnreadLabel">Loading...</span>
          <button id="notificationMarkAll" type="button">Mark all as read</button>
        </div>
        <div id="notificationList" class="notification-list" aria-live="polite"></div>
        <footer class="notification-footer">
          <a href="/admin/notifications">View all notifications</a>
        </footer>
      </aside>`;

    while (wrapper.firstChild) document.body.appendChild(wrapper.firstChild);
  }

  function setCount(count) {
    const n = Math.max(0, Number(count) || 0);
    document.querySelectorAll("#notificationBadge").forEach((badge) => {
      badge.textContent = n > 99 ? "99+" : String(n);
      badge.hidden = n === 0;
    });
    const label = $("notificationUnreadLabel");
    if (label)
      label.textContent = `${n} unread notification${n === 1 ? "" : "s"}`;
    // console.debug('[Notifications] Count:', n, 'badges:', document.querySelectorAll('#notificationBadge').length);
  }

  async function refreshCount() {
    if (!token()) {
      setCount(0);
      return;
    }
    const requestId = ++countRequestId;
    try {
      const data = await request("/unread-count");
      if (requestId === countRequestId) setCount(data.unreadCount ?? 0);
    } catch (error) {
      console.error("[Notifications] Unable to fetch count:", error);
    }
  }

  const icons = {
    NEW_MESSAGE: "💬",
    CONVERSATION_ASSIGNED: "👤",
    CONVERSATION_MENTIONED: "📣",
    CONVERSATION_RESOLVED: "✅",
    CONVERSATION_REOPENED: "🔄",
    SYSTEM: "🔔",
  };

  function render(items) {
    const list = $("notificationList");
    if (!list) return;
    if (!Array.isArray(items) || items.length === 0) {
      list.innerHTML =
        '<div class="notification-empty">You have no unread notifications</div>';
      return;
    }
    list.innerHTML = items
      .map(
        (item) => `
      <button type="button" class="notification-item"
        data-id="${escapeHtml(item.id)}"
        data-conversation-id="${escapeHtml(item.conversationId || "")}">
        <span class="notification-icon">${icons[item.type] || "🔔"}</span>
        <span class="notification-content">
          <strong class="notification-title">${escapeHtml(item.title)}</strong>
          <span class="notification-body">${escapeHtml(item.body)}</span>
          <small class="notification-time">${escapeHtml(new Date(item.createdAt).toLocaleString())}</small>
        </span>
        <span class="notification-dot"></span>
      </button>
    `,
      )
      .join("");
  }

  async function loadNotifications() {
    if (!drawerOpen) return;
    if (loading) {
      pendingNotificationRefresh = true;
      return;
    }

    loading = true;
    const list = $("notificationList");
    if (list) {
      list.innerHTML =
        '<div class="notification-empty">Loading notifications...</div>';
    }

    try {
      const data = await request("/?unreadOnly=true&limit=50");
      if (!drawerOpen) return;
      render(data.notifications || []);
      setCount(data.unreadCount ?? 0);
    } catch (error) {
      console.error("[Notifications] Unable to load:", error);
      if (list && drawerOpen) {
        list.textContent = error.message;
      }
    } finally {
      loading = false;

      if (pendingNotificationRefresh) {
        pendingNotificationRefresh = false;
        loadNotifications();
      }
    }
  }

  function closeDrawer() {
    drawerOpen = false;
    if ($("notificationDrawer")) $("notificationDrawer").hidden = true;
    if ($("notificationOverlay")) $("notificationOverlay").hidden = true;
    document.querySelectorAll("#notificationBell").forEach((bell) => {
      bell.setAttribute("aria-expanded", "false");
    });
  }

  function openDrawer() {
    ensureDrawer();
    drawerOpen = true;
    $("notificationDrawer").hidden = false;
    $("notificationOverlay").hidden = false;
    document.querySelectorAll("#notificationBell").forEach((bell) => {
      bell.setAttribute("aria-expanded", "true");
    });
    console.info("[Notifications] Drawer opened");
    loadNotifications();
  }

  document.addEventListener("click", async (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    if (target.closest("#notificationBell")) {
      event.preventDefault();
      event.stopPropagation();
      console.info("[Notifications] Bell clicked");
      drawerOpen ? closeDrawer() : openDrawer();
      return;
    }

    if (target.closest("#notificationClose, #notificationOverlay")) {
      closeDrawer();
      return;
    }

    if (target.closest("#notificationMarkAll")) {
      try {
        await request("/read-all", { method: "POST" });
        setCount(0);
        render([]);
        window.dispatchEvent(new Event("notifications:updated"));
        await refreshCount();
      } catch (error) {
        console.error("[Notifications] Mark all failed:", error);
        alert(error.message);
      }
      return;
    }

    const item = target.closest(
      "#notificationDrawer .notification-item[data-id]",
    );
    if (!item) return;

    try {
      await request(`/${encodeURIComponent(item.dataset.id)}/read`, {
        method: "POST",
      });
      const conversationId = item.dataset.conversationId;
      await refreshCount();
      if (conversationId) {
        closeDrawer();
        window.location.href = `/admin/conversations?conversationId=${encodeURIComponent(conversationId)}`;
      } else {
        await loadNotifications();
      }
    } catch (error) {
      console.error("[Notifications] Mark read failed:", error);
      alert(error.message);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && drawerOpen) closeDrawer();
  });

  window.addEventListener("notification:new", () => {
    refreshCount();
    if (drawerOpen) loadNotifications();
  });
  window.addEventListener("notifications:updated", refreshCount);

  function initializeNotifications() {
    ensureDrawer();

    console.info("[Notifications] Initialized", {
      bell: !!$("notificationBell"),
      badge: !!$("notificationBadge"),
      drawer: !!$("notificationDrawer"),
      tokenExists: !!token(),
    });

    refreshCount();
    initializeRealtimeNotifications();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializeNotifications, {
      once: true,
    });
  } else {
    initializeNotifications();
  }

  async function handleNotificationClick(notification) {
    if (!notification || !notification.id) {
      console.error("[Notifications] Invalid notification:", notification);
      return;
    }

    const notificationId = notification.id;
    const conversationId =
      notification.conversationId ?? notification.conversation_id;
    const notificationType = String(notification.type || "").toUpperCase();

    try {
      if (!notification.isRead && !notification.readAt) {
        const response = await fetch(
          `/api/notifications/${encodeURIComponent(notificationId)}/read`,
          {
            method: "PATCH",
            credentials: "include",
            headers: {
              Accept: "application/json",
            },
          },
        );

        if (!response.ok) {
          console.warn(
            "[Notifications] Failed to mark as read:",
            response.status,
          );
        }
      }
    } catch (error) {
      console.error(
        "[Notifications] Error marking notification as read:",
        error,
      );
    }

    if (typeof refreshCount === "function") {
      try {
        await refreshCount();
      } catch (error) {
        console.error("[Notifications] Failed to refresh count:", error);
      }
    }

    if (notificationType === "NEW_MESSAGE") {
      if (!conversationId) {
        console.warn(
          "[Notifications] NEW_MESSAGE notification has no conversationId:",
          notificationId,
        );
        return;
      }

      const inboxUrl = new URL("/admin/inbox", window.location.origin);
      inboxUrl.searchParams.set("conversationId", String(conversationId));
      window.location.assign(inboxUrl.toString());
      return;
    }
    // console.log('[Notifications] No navigation configured for notification type:', notificationType);
  }

  setInterval(() => {
    if (document.hidden || !token()) return;
    refreshCount();
    if (drawerOpen) loadNotifications();
  }, 30000);
})();
