
(function () {
    const params = new URLSearchParams(window.location.search);
    const widgetKey = params.get('widget');
    if (!widgetKey) {
        document.body.innerHTML = 'Widget configuration missing.';
        return;
    }

    const storageKey = `bevatel_chat_${widgetKey}`;
    let token = localStorage.getItem(storageKey);
    let widget = null;
    const messagesElement = document.getElementById('chat-messages');
    const form = document.getElementById('chat-form');
    const input = document.getElementById('chat-input');
    const sendButton = document.getElementById('chat-send');


    async function api(path, options = {}) {
        const headers = { 'Content-Type':'application/json', ...(options.headers || {})};

        if (token) {
            headers.Authorization = `Bearer ${token}`;
        }

        const response = await fetch(path,{...options,headers});
        const result = await response.json();
        if (!response.ok) {
            throw new Error(result.message || 'Request failed');
        }
        return result;
    }


    async function startSession() {
        if (token) {
            try {
                const result = await api('/api/webchat/session');
                widget = result.data.widget;
                applyWidget();
                return;
            } catch {
                localStorage.removeItem(storageKey);
                token = null;
            }
        }

        const result =
            await api('/api/webchat/session',{
                    method: 'POST',
                    body: JSON.stringify({widgetKey})
                }
            );

        token = result.data.token;
        widget = result.data.widget;
        localStorage.setItem(storageKey, token);
        applyWidget();
    }

    function applyWidget() {
        if (!widget) {
            return;
        }
        document.documentElement.style.setProperty('--bevatel-primary',widget.primaryColor ||'#2563eb');
        document.getElementById('chat-title').textContent = widget.title || widget.name || 'Support';
    }

    function escapeHtml(value) {
        const div = document.createElement('div');
        div.textContent = value ?? '';
        return div.innerHTML;
    }

    function renderMessages(messages) {
        const welcome = widget?.welcomeMessage ? `<div class="chat-welcome">${escapeHtml(widget.welcomeMessage)}</div>` : '';
        const html =
            messages.map(
                message => { 
                    const cssClass = message.direction === 'INBOUND' ? 'inbound' : 'outbound';
                    return `
                        <div class="message ${cssClass}">
                            <div class="message-bubble">
                                ${escapeHtml(
                                    message.body || ''
                                )}
                            </div>
                        </div>
                    `;
                }
            ).join('');
        messagesElement.innerHTML = welcome + html;
        messagesElement.scrollTop = messagesElement.scrollHeight;
    }

    async function loadMessages() {
        if (!token) {
            return;
        }

        try {
            const result = await api('/api/webchat/messages');
            renderMessages(result.data || []);
        } catch (error) {
            console.error('Unable to load chat messages:',error);
        }
    }


    form.addEventListener('submit', async event => {
            event.preventDefault();
            const body = input.value.trim();
            if (!body) {
                return;
            }
            input.disabled = true;
            sendButton.disabled = true;
            try {
                await api('/api/webchat/messages',{
                        method:'POST',
                        body: JSON.stringify({body})
                    }
                );

                input.value = '';
                await loadMessages();
            } catch (error) {
                console.error(error);
                alert(error.message);
            } finally {
                input.disabled = false;
                sendButton.disabled = false;
                input.focus();
            }
        }
    );

    async function boot() {
        try {
            await startSession();
            await loadMessages();
            setInterval(loadMessages, 2000);
        } catch (error) {
            console.error('WebChat initialization failed:', error);
            messagesElement.innerHTML = '<div class="chat-welcome">Chat is currently unavailable.</div>';
        }
    }
    boot();
})(); 
