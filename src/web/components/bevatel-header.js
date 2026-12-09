(() => {
  "use strict";

  if (customElements.get("bevatel-header")) return;

  class BevatelHeader extends HTMLElement {
    static get observedAttributes() {
      return ["title", "subtitle", "eyebrow", "icon", "show-menu"];
    }

    connectedCallback() {
      if (this.dataset.headerReady === "1") return;
      this.dataset.headerReady = "1";
      this.render();
      this.onSidebarState = () => this.syncMenu();
      document.addEventListener("rabit:sidebar-state", this.onSidebarState);
    }

    disconnectedCallback() {
      document.removeEventListener("rabit:sidebar-state", this.onSidebarState);
      delete this.dataset.headerReady;
    }

    syncMenu() {
      const menu = this.shadowRoot?.querySelector(".bv-menu");
      if (menu) window.rabitSyncSidebarButton?.(menu);
    }

    attributeChangedCallback() {
      if (this.dataset.headerReady === "1") {
        this.render();
      }
    }

    render() {
      let actions = this.querySelector('[slot="actions"]');
      if (!actions) {
        actions = document.createElement("div");
        actions.setAttribute("slot", "actions");
      }

      const title = this.getAttribute("title") || "Workspace";
      const subtitle = this.getAttribute("subtitle") || "";
      const eyebrow = this.getAttribute("eyebrow") || "";
      const icon = this.getAttribute("icon") || "◈";
      const showMenu = this.getAttribute("show-menu") !== "false";

      if (!this.shadowRoot) {
        this.attachShadow({ mode: "open" });
      }

      this.shadowRoot.innerHTML = `
        <link rel="stylesheet"
          href="/admin/assets/css/bevatel-header.css?v=rabit-sidebar2">

        <header class="bv-header">
            <div class="bv-header-left">
                ${
                  showMenu
                    ? `
                <button class="bv-menu" type="button"
                    aria-label="Toggle sidebar"></button>
                `
                    : ""
                }

                <div class="bv-icon" aria-hidden="true"></div>

                <div class="bv-heading">
                <div class="bv-eyebrow"></div>
                <h1 class="bv-title"></h1>
                <p class="bv-subtitle"></p>
                </div>
            </div>

            <div class="bv-header-actions">
                <slot name="actions"></slot>
                <slot name="softphone"></slot>
            </div>
        </header>
      `;

      const root = this.shadowRoot;
      root.querySelector(".bv-icon").textContent = icon;
      root.querySelector(".bv-title").textContent = title;

      const eyebrowElement = root.querySelector(".bv-eyebrow");
      eyebrowElement.textContent = eyebrow;
      eyebrowElement.hidden = !eyebrow;

      const subtitleElement = root.querySelector(".bv-subtitle");
      subtitleElement.textContent = subtitle;
      subtitleElement.hidden = !subtitle;

      const menu = root.querySelector(".bv-menu");

      if (menu) {
        this.syncMenu();
        menu.addEventListener("click", () => {
          const sidebar = document.querySelector("bevatel-sidebar");
          if (sidebar && typeof sidebar.toggle === "function") {
            sidebar.toggle();
            return;
          }

          document.dispatchEvent(
            new CustomEvent("bevatel:toggle-sidebar", {
              bubbles: true,
            }),
          );
        });
      }

      if (!actions.isConnected || actions.parentElement !== this) {
        this.appendChild(actions);
      }
    }
  }

  customElements.define("bevatel-header", BevatelHeader);
})();
