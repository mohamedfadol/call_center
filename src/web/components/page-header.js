class BevatelPageHeader extends HTMLElement {

    connectedCallback() {
        const originalChildren = Array.from(this.childNodes);
        const title = this.getAttribute('title') ?? '';
        const subtitle = this.getAttribute('subtitle') ?? '';
        const showMenu = this.getAttribute('show-menu') === 'true';
        this.innerHTML = `
            <header class="app-page-header">
                <div class="app-page-header-left">
                    ${
                        showMenu
                            ? `
                                <button
                                    class="app-page-header-menu"
                                    type="button"
                                    aria-label="Menu"
                                    title="Menu"
                                >
                                    ☰
                                </button>
                            `
                            : ''
                    }

                    <div class="app-page-header-heading">
                        <h1 class="app-page-header-title">${this.escapeHtml(title)}</h1>
                        ${subtitle ? `<p class="app-page-header-subtitle">${this.escapeHtml(subtitle)}</p>`: ''}
                    </div>
                </div>
                <div class="app-page-header-actions">
                </div>
            </header>
        `;
        const actions = this.querySelector('.app-page-header-actions');
        if (actions) {
            for (const child of originalChildren) {
                if (child.nodeType === Node.TEXT_NODE && !child.textContent?.trim()) {
                    continue;
                }
                actions.appendChild(child);
            }
        }
    }
    escapeHtml(value) {
        return String(value ?? '')
            .replaceAll('&','&amp;')
            .replaceAll('<','&lt;')
            .replaceAll('>','&gt;')
            .replaceAll('"','&quot;')
            .replaceAll("'",'&#039;');
    }
}

if (!customElements.get('bevatel-page-header')) {
    customElements.define('bevatel-page-header',BevatelPageHeader);
}