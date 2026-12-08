(() => {
  "use strict";
  const API = "/api/notifications";
  const $ = (id) => document.getElementById(id);
  let page = 1;
  let totalPages = 1;
  let unreadOnly = false;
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

  async function request(path, method = "GET") {
    const token = localStorage.getItem("bevatel_token");
    if (!token) throw new Error("Please sign in to view notifications.");
    const response = await fetch(`${API}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}` },
      credentials: "same-origin",
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success === false)
      throw new Error(result.message || `HTTP ${response.status}`);
    return result.data;
  }

  async function load() {
    $("allNotifications").textContent = "Loading notifications...";
    try {
      const data = await request(
        `/?page=${page}&limit=20&unreadOnly=${unreadOnly}`,
      );
      totalPages = Math.max(1, Number(data.pagination?.totalPages) || 1);
      $("pageInfo").textContent = `Page ${page} of ${totalPages}`;
      $("unreadCountText").textContent = `${data.unreadCount ?? 0} unread`;
      const notifications = data.notifications || [];
      $("allNotifications").innerHTML = notifications.length
        ? notifications
            .map(
              (item) => `
          <button type="button" class="notification-item ${item.isRead ? "" : "unread"}" data-id="${escapeHtml(item.id)}" data-conversation-id="${escapeHtml(item.conversationId || "")}">
            <span class="notification-icon">🔔</span>
            <span class="notification-content">
              <strong class="notification-title">${escapeHtml(item.title)}</strong>
              <span class="notification-body">${escapeHtml(item.body)}</span>
              <small class="notification-time">${escapeHtml(new Date(item.createdAt).toLocaleString())}</small>
            </span>
            ${item.isRead ? "" : '<span class="notification-dot"></span>'}
          </button>`,
            )
            .join("")
        : '<div class="notification-empty">No notifications found</div>';
      $("previousPage").disabled = page <= 1;
      $("nextPage").disabled = page >= totalPages;
    } catch (error) {
      $("allNotifications").textContent = error.message;
    }
  }

  function initializePage() {
    if (
      ![
        "allNotifications",
        "filterAll",
        "filterUnread",
        "previousPage",
        "nextPage",
        "markAll",
        "pageInfo",
        "unreadCountText",
      ].every((id) => $(id))
    )
      return;
    if (window.__bevatelNotificationsPageInitialized) return;
    window.__bevatelNotificationsPageInitialized = true;
    $("allNotifications").addEventListener("click", async (event) => {
      const button = event.target.closest("[data-id]");
      if (!button) return;
      button.disabled = true;
      try {
        await request(`/${encodeURIComponent(button.dataset.id)}/read`, "POST");
        if (button.dataset.conversationId) {
          window.location.href = `/admin/conversations?conversationId=${encodeURIComponent(button.dataset.conversationId)}`;
        } else {
          await load();
        }
      } catch (error) {
        alert(error.message);
        button.disabled = false;
      }
    });

    $("filterAll").onclick = () => {
      unreadOnly = false;
      page = 1;
      $("filterAll").classList.add("active");
      $("filterUnread").classList.remove("active");
      load();
    };
    $("filterUnread").onclick = () => {
      unreadOnly = true;
      page = 1;
      $("filterUnread").classList.add("active");
      $("filterAll").classList.remove("active");
      load();
    };
    $("previousPage").onclick = () => {
      if (page > 1) {
        page--;
        load();
      }
    };
    $("nextPage").onclick = () => {
      if (page < totalPages) {
        page++;
        load();
      }
    };
    $("markAll").onclick = async () => {
      try {
        await request("/read-all", "POST");
        page = 1;
        await load();
      } catch (error) {
        alert(error.message);
      }
    };
    load();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initializePage, {
      once: true,
    });
  } else {
    initializePage();
  }
})();
