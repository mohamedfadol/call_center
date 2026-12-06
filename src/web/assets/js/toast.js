(function () {
    'use strict';
    const ICONS = {
        success: '✓',
        error: '✕',
        warning: '!',
        info: 'i',
    };

    const TITLES = {
        success: 'Success',
        error: 'Error',
        warning: 'Warning',
        info: 'Information',
    };

    function showToast(message, type = 'info', options = {}) {
        const {
            title = TITLES[type] || 'Notification',
            duration = type === 'error' ? 7000 : 4000,
        } = options;

        let container = document.getElementById('toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'toast-container';
            document.body.appendChild(container);
        }

        container.classList.add('bevatel-toast-container');
        const toast = document.createElement('div');
        toast.className = `bevatel-toast bevatel-toast-${type}`;
        toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
        const icon = document.createElement('div');
        icon.className = 'bevatel-toast-icon';
        icon.textContent = ICONS[type] || ICONS.info;
        const content = document.createElement('div');
        content.className = 'bevatel-toast-content';
        const heading = document.createElement('strong');
        heading.textContent = title;
        const description = document.createElement('div');
        description.className = 'bevatel-toast-message';
        description.textContent = String(message);
        content.append(heading, description);
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'bevatel-toast-close';
        close.textContent = '×';
        close.setAttribute('aria-label', 'Close notification');
        let timer;
        function dismiss() {
            clearTimeout(timer);
            toast.classList.add('bevatel-toast-exit');
            setTimeout(() => toast.remove(), 250);
        }

        close.addEventListener('click', dismiss);
        toast.append(icon, content, close);
        container.appendChild(toast);
        if (duration > 0) {
            timer = setTimeout(dismiss, duration);
        }

        return toast;
    }

    function extractErrors(payload) {
        const errors = payload?.errors;
        if (Array.isArray(errors)) {
            return errors.map(issue => issue?.message).filter(Boolean);
        }

        if (errors?.fieldErrors || errors?.formErrors) {
            return [
                ...(errors.formErrors || []),
                ...Object.values(errors.fieldErrors || {}).flat(),
            ];
        }

        if (errors && typeof errors === 'object') {
            return Object.values(errors).flat().map(String);
        }

        return [payload?.message || 'Something went wrong.'];
    }

    function showApiError(payload, fallback = 'Request failed') {
        const messages = extractErrors(payload);
        const uniqueMessages = [...new Set(messages.filter(Boolean))];
        if (!uniqueMessages.length) {
            showToast(fallback, 'error');
            return;
        }
        uniqueMessages.slice(0, 5).forEach(message => {showToast(message, 'error');});
    }

    window.BevatelToast = {
        show: showToast,
        success: (message, options) => showToast(message, 'success', options),
        error: (message, options) => showToast(message, 'error', options),
        warning: (message, options) => showToast(message, 'warning', options),
        info: (message, options) => showToast(message, 'info', options),
        apiError: showApiError,
    };
})();