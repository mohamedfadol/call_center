(() => {
  "use strict";
  function init() {
    const inbox = document.querySelector("#app-screen > .inbox-sidebar");
    if (!inbox || inbox.dataset.option6Ready === "1") return;
    inbox.dataset.option6Ready = "1";
    inbox.classList.add("bv6-inbox");

    const channelPane = document.createElement("section");
    channelPane.className = "bv6-channels-pane";
    channelPane.setAttribute("aria-label", "Channels and labels");

    const conversationPane = document.createElement("section");
    conversationPane.className = "bv6-conversations-pane";
    conversationPane.setAttribute("aria-label", "Conversation list");

    const channelHeading = document.createElement("div");
    channelHeading.className = "bv6-pane-heading";
    channelHeading.innerHTML = "<span>Channels &amp; Labels</span>";
    const conversationHeading = document.createElement("div");
    conversationHeading.className = "bv6-pane-heading bv6-conversation-heading";
    conversationHeading.innerHTML = "<span>Conversations</span>";

    const pick = (selector, destination) => {
      const element = inbox.querySelector(selector);
      if (element) destination.appendChild(element);
    };

    pick(".inbox-sidebar-header", channelPane);
    pick(".conversation-search", channelPane);
    pick("#conversation-filters", channelPane);
    channelPane.appendChild(channelHeading);
    pick(".inbox-filter-list", channelPane);
    const sections = [...inbox.querySelectorAll(".inbox-section")];
    sections.forEach((section) => channelPane.appendChild(section));

    conversationPane.appendChild(conversationHeading);
    pick(".assignment-tabs", conversationPane);
    pick(".selected-channel", conversationPane);
    pick("#conversations-list", conversationPane);

    inbox.replaceChildren(channelPane, conversationPane);

    for (const section of sections) {
      const heading = section.querySelector(".inbox-section-title");
      if (!heading) continue;
      heading.setAttribute("role", "button");
      heading.setAttribute("tabindex", "0");
      heading.setAttribute("aria-expanded", "true");
      const toggle = () => {
        const collapsed = section.classList.toggle("bv6-collapsed");
        heading.setAttribute("aria-expanded", String(!collapsed));
      };
      heading.addEventListener("click", toggle);
      heading.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          toggle();
        }
      });
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else init();
})();
