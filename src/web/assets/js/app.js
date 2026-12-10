
const API = '/api';
let token = localStorage.getItem('bevatel_token', );
let currentUserEmail =localStorage.getItem('bevatel_email',);
let conversations = [];
let channels = [];
let labels = [];
let selectedLabelId = null;
let selectedConversation = null;
let selectedChannelId = null; 
let sidebarFilter = 'all';

let currentUserId = null;
let unreadCounts = new Map();
let totalUnread = 0;
let assignmentFilter = 'unassigned';

let socket = null;
let socketConnected = false;
let joinedConversationId = null;

let conversationStatusUpdating = false;
let conversationStatusProcessing = false;

const mediaObjectUrls = new Map();
const mediaRequests = new Map();
let conversationOpenRequestId = 0; 
let conversationsLoadRequestId = 0;

function getSelectedConversationId() {
    return selectedConversation?.id ? String(selectedConversation.id) : null;
}

window.BevatelConversation = {
    getSelectedId: getSelectedConversationId,
    getSelected: () => selectedConversation,
    refresh: async () => {
        const id = getSelectedConversationId();
        if (!id) return;
        await openConversation(id);
        await loadConversations();
    }
};

function element(id,) {
    return document.getElementById(id,);
}

function updateConversationStatusStyle() {
    const select = element('conversation-status');

    if (!select) return;

    select.dataset.status = select.value;
}

function escapeHtml(value,) {
    const div = document.createElement('div',);
    div.textContent = value ?? '';
    return div.innerHTML;
}

function initials(name,) {
    const safeName = String(name ??'',).trim();
    if (!safeName) {
        return '?';
    }
    const parts = safeName.split(/\s+/).filter(Boolean);
    if (parts.length === 1) {
        return parts[0].substring(0,2,).toUpperCase();
    }
    return (parts[0][0] + parts[1][0]).toUpperCase();
}

function getContactAvatarUrl(contact) {
    const url = contact?.avatarUrl ?? contact?.attributes?.avatarUrl ?? '';
    if (typeof url !== 'string') return '';
    try {
        const parsed = new URL(url);
        return parsed.protocol === 'https:' ? parsed.href : '';
    } catch {
        return '';
    }
}




function renderContactAvatar(contact, name) {
    const url = getContactAvatarUrl(contact);
    if (!url) {
        return escapeHtml(initials(name));
    }
    return `
        <img
            src="${escapeHtml(url)}"
            alt="${escapeHtml(name)}"
            referrerpolicy="no-referrer"
            style="width:100%;height:100%;object-fit:cover;border-radius:50%;"
            onerror="this.remove();this.parentElement.textContent=${JSON.stringify(initials(name)).replaceAll('"', '&quot;')}"
        >
    `;
}

function formatDate(value,) {
    if (!value) {
        return '';
    }

    const date = new Date(value,);
    if (Number.isNaN(date.getTime(),)) {
        return '';
    }
    const now = new Date();
    const diff = now.getTime() - date.getTime();
    const minutes = Math.floor(diff /60000,);
    const hours = Math.floor(diff /3600000,);
    const days = Math.floor(diff /86400000,);
    if (minutes < 1) {
        return 'now';
    }

    if (minutes < 60) {
        return `${minutes}m`;
    }

    if (hours < 24) {
        return `${hours}h`;
    }

    if (days < 30) {
        return `${days}d`;
    }
    return date.toLocaleDateString();
}

function formatMessageTime(value,) {
    if (!value) {
        return '';
    }
    const date = new Date(value);
    return date.toLocaleTimeString([],
            {
                hour: '2-digit',
                minute: '2-digit',
            },
        );
}

function toast(message, type = 'info') {
    const methods = {
        success: 'success',
        error: 'error',
        warning: 'warning',
        info: 'info',
    };
    const method = methods[type] || 'info';
    window.BevatelToast?.[method]?.(message);
}


function authHeaders() {
    return {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
    };
}

async function api(url, options = {}) {
    if (!token) {
        const message = 'Authentication token is missing';
        BevatelToast.error(message);
        throw new Error(message);
    }

    let response;
    try {
        response = await fetch(`${API}${url}`, {
            ...options,
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
                ...(options.headers ?? {}),
            },
        });
    } catch (error) {
        BevatelToast.error('Unable to connect to server');
        throw error;
    }

    const result = await response.json().catch(() => ({}));
    if (response.status === 401) {
        BevatelToast.error(result.message || 'Your session has expired');
        logout();
        const error = new Error('Session expired');
        error.toastShown = true;
        throw error;
    }

    if (!response.ok || result.success === false) {
        BevatelToast.apiError(result);
        const error = new Error(result.message || `Request failed (${response.status})`);
        error.status = response.status;
        error.data = result;
        error.toastShown = true;
        throw error;
    }

    return result;
}


function extractCollection(result,key) 
{
    if (Array.isArray(result,)) {
        return result;
    }

    if (Array.isArray(result?.data,)) {
        return result.data;
    }

    if (Array.isArray(result?.[key],)) {
        return result[key];
    }

    if (Array.isArray(result?.data?.[key],)) {
        return result.data[key];
    }

    if (Array.isArray(result?.data?.data,)) {
        return result.data.data;
    }
    return [];
}
 

let inboxRefreshTimer = null;
let inboxRefreshInProgress = false;
let inboxRefreshPending = false;

function scheduleInboxRefresh() {
    clearTimeout(inboxRefreshTimer);

    inboxRefreshTimer = setTimeout(async () => {
        if (inboxRefreshInProgress) {
            inboxRefreshPending = true;
            return;
        }

        inboxRefreshInProgress = true;

        try {
            do {
                inboxRefreshPending = false;
                await loadConversations();
            } while (inboxRefreshPending);
        } catch (error) {
            console.error('Realtime inbox refresh failed:', error);
        } finally {
            inboxRefreshInProgress = false;
        }
    }, 150);
}


function connectSocket() {
    if (!token || typeof io === 'undefined') return;

    if (socket) {
        socket.disconnect();
        socket = null;
    }

    socket = io({
        auth: { token },
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 5000
    });

    socket.on('connect', () => {
        socketConnected = true;
        window.BevatelWhatsAppWindow?.refresh();
        console.log('Realtime connected:', socket.id);

        if (selectedConversation?.id) {
            joinConversationRoom(selectedConversation.id);
        }

        scheduleInboxRefresh();
    });

    socket.on('disconnect', reason => {
        socketConnected = false;
        joinedConversationId = null;
        console.log('Realtime disconnected:', reason);
    });

    socket.on('connect_error', error => {
        console.error('Realtime connection error:', error.message);
    });

    socket.on('conversation:joined', data => {joinedConversationId = data?.conversationId ?? null;});
    socket.on('message.created', handleRealtimeMessage);
    socket.on('message.updated', handleRealtimeMessageUpdate);
    socket.on('conversation.created', () => {scheduleInboxRefresh();});

    socket.on('conversation.activity.created', activity => {
        if (!activity?.id || !activity?.conversationId) return;
        if (String(selectedConversation?.id) !== String(activity.conversationId)) return;
        selectedConversation.activities ??= [];
        const exists = selectedConversation.activities.some(item => String(item.id) === String(activity.id));
        if (exists) return;
        selectedConversation.activities.push(activity);
        renderMessages();
    });

    socket.on('conversation.updated', async data => {
        scheduleInboxRefresh();
        const conversationId = data?.conversationId ?? data?.conversation?.id ?? data?.id;
        if (!conversationId || String(selectedConversation?.id) !== String(conversationId)) return;
        try {
            const result = await api(`/conversations/${encodeURIComponent(conversationId)}`);
            if (String(selectedConversation?.id) !== String(conversationId)) return;
            const updated = result.data?.conversation ?? result.data ?? result.conversation ?? result;
            const existingActivities = selectedConversation.activities ?? [];

            selectedConversation = {
                ...selectedConversation,
                ...updated
            };

            if (Array.isArray(updated.activities)) {
                const activities = new Map();
                for (const activity of [
                    ...existingActivities,
                    ...updated.activities
                ]) {
                    if (activity?.id != null) {
                        activities.set(String(activity.id), activity);
                    }
                }

                selectedConversation.activities = [...activities.values()];
                renderMessages();
            }

            if (!conversationStatusUpdating) {
                const select = element('conversation-status');
                if (select) {
                    select.value = selectedConversation.status ?? 'OPEN';
                    updateConversationStatusStyle();
                }
            }
        } catch (error) {
            console.error('Conversation sync failed:', error);
        }
    });

    socket.on('notification:new', () => {
        window.dispatchEvent(new Event('notification:new'));
    });

    scheduleInboxRefresh();
}

async function refreshSelectedConversationStatus(expectedConversationId = null) {
    const conversationId = expectedConversationId ?? selectedConversation?.id;
    if (!conversationId) return;

    try {
        const result = await api(`/conversations/${encodeURIComponent(conversationId)}`);
        if (String(selectedConversation?.id) !== String(conversationId)) {
            return;
        }

        const updated = result.data?.conversation ?? result.data ?? result.conversation ?? result;
        if (!updated?.id) {
            throw new Error('Invalid conversation details response');
        }

        const existingActivities = selectedConversation.activities ?? [];
        const mergedActivities = new Map();
        for (const activity of [
            ...existingActivities,
            ...(Array.isArray(updated.activities) ? updated.activities : [])
        ]) {
            if (activity?.id != null) {
                mergedActivities.set(String(activity.id), activity);
            }
        }

        selectedConversation = {
            ...selectedConversation,
            ...updated,
            activities: [...mergedActivities.values()]
        };

        const index = conversations.findIndex(item => String(item.id) === String(conversationId));
        if (index !== -1) {
            conversations[index] = {
                ...conversations[index],
                ...updated
            };
        }

        const statusSelect = element('conversation-status');
        if (statusSelect) {
            statusSelect.value = selectedConversation.status ?? 'OPEN';
            updateConversationStatusStyle();
        } 
        renderMessages();
        updateConversationCounters();
        renderConversations();
        console.log('[Conversation Timeline] Refreshed', {
            conversationId,
            messages: selectedConversation.messages?.length ?? 0,
            activities: selectedConversation.activities?.length ?? 0
        });

    } catch (error) {
        console.error('Unable to refresh conversation timeline:', error);
        throw error;
    }
}
 
function disconnectSocket() {
    if (!socket) {
        return;
    }

    if (joinedConversationId) {
        socket.emit('conversation:leave',joinedConversationId);
    }

    socket.disconnect();
    socket = null;
    socketConnected = false;
    joinedConversationId = null;
}


function joinConversationRoom(conversationId) {
    if (!socket ||!socket.connected ||!conversationId) {
        return;
    }

    if (joinedConversationId &&joinedConversationId !==conversationId) {
        socket.emit('conversation:leave',joinedConversationId,);
    }

    socket.emit('conversation:join',conversationId,);
    joinedConversationId = conversationId;
}

function messageAlreadyExists(messageId) {
    if (!messageId || !selectedConversation) return false;
    return (selectedConversation.messages ?? []).some(message => String(message.id) === String(messageId));
}


function messageAlreadyExistsOldest(messageId) {
    if (!messageId ||!selectedConversation) {
        return false;
    }
    const messages = selectedConversation.messages ?? [];
    return messages.some(message => message.id === messageId);
}

function handleRealtimeMessage(message) {
    if (message?.direction === "INBOUND") window.BevatelWhatsAppWindow?.refresh();
    if (!message?.id || !message?.conversationId) return;
    const conversationId = String(message.conversationId);
    const isActive = String(selectedConversation?.id) === conversationId;
    if (isActive && !messageAlreadyExists(message.id)) {
        selectedConversation.messages ??= [];
        selectedConversation.messages.push(message);
        selectedConversation.lastMessageAt = message.createdAt;
        renderMessages();
        if (message.direction === 'INBOUND' && document.visibilityState === 'visible') {
            markConversationRead(conversationId).catch(console.error);
        }
    }

    const index = conversations.findIndex(conversation => String(conversation.id) === conversationId);
    if (index >= 0) {
        const conversation = conversations[index];
        conversation.lastMessageAt = message.createdAt;
        conversation.messages = [message];
        conversations.splice(index, 1);
        conversations.unshift(conversation);
        renderConversations();
    }
    scheduleInboxRefresh();
}

function handleRealtimeMessageOLdest(message) {
    if (!message?.id || !message?.conversationId) {
        return;
    }
 
    const isActive = selectedConversation?.id === message.conversationId;
    if (isActive && !messageAlreadyExists(message.id)) {
        selectedConversation.messages ??= [];
        selectedConversation.messages.push(message);
        selectedConversation.lastMessageAt = message.createdAt;
        renderMessages();

        if (message.direction === 'INBOUND' && document.visibilityState === 'visible') {
            markConversationRead(message.conversationId).catch(console.error);
        }

    }

    const index = conversations.findIndex(c => c.id === message.conversationId);
    if (index >= 0) {
        const conversation = conversations[index];
        conversation.lastMessageAt = message.createdAt;
        conversation.messages = [message];
        conversations.splice(index, 1);
        conversations.unshift(conversation);
        renderConversations();
    }
    scheduleInboxRefresh();
}


function handleRealtimeMessageUpdate(updatedMessage) 
{
    if (!updatedMessage ||!updatedMessage.id ||!selectedConversation) {
        return;
    }
    const messages = selectedConversation.messages ?? [];
    const index = messages.findIndex(message =>message.id === updatedMessage.id);
    if (index < 0) {
        return;
    }
    messages[index] = {...messages[index], ...updatedMessage};
    renderMessages();
}

element('login-form')
    .addEventListener(
        'submit',
        async event => {
            event.preventDefault();
            const button = element('login-button');
            element('login-error',).textContent = '';
            button.disabled = true;
            button.textContent = 'Logging in...';
            try {
                const response =
                    await fetch(
                        `${API}/auth/login`,
                        {
                            method: 'POST',
                            headers: {
                                'Content-Type': 'application/json',
                            },
                            body:
                                JSON.stringify({
                                    email: element('email',).value.trim(),
                                    password: element('password',).value,
                                }),
                        },
                    );

                const result = await response.json();
                if (!response.ok) {
                    throw new Error(result.message ??'Login failed',);
                }
                token =
                    result.token ??
                    result.accessToken ??
                    result.data?.token ??
                    result.data?.accessToken;

                if (!token) {
                    throw new Error('Login response does not contain token',);
                }
                currentUserEmail = element('email',).value.trim();
                localStorage.setItem('bevatel_token',token,);
                localStorage.setItem('bevatel_email',currentUserEmail,);

                const authenticatedUser = result.data?.user ?? result.user;
                if (authenticatedUser?.id) {
                    currentUserId = String(authenticatedUser.id);
                    localStorage.setItem('bevatel_user_id',currentUserId);
                }

                showApp();
            } catch (error) {
                element('login-error',).textContent = error.message;
            } finally {
                button.disabled = false;
                button.textContent = 'Login';
            }
        },
    );


function logout() {
    disconnectSocket();

    token = null;
    currentUserEmail = null;
    selectedConversation = null;
    selectedChannelId = null;
    currentUserId = null;
    unreadCounts.clear();
    totalUnread = 0;

    localStorage.removeItem('bevatel_token',);
    localStorage.removeItem('bevatel_email',);
    localStorage.removeItem('bevatel_user',);
    localStorage.removeItem('user',);
    localStorage.removeItem('auth_user',);
    localStorage.removeItem('bevatel_user_id');
    const appScreen = element('app-screen');
    const loginScreen = element('login-screen');

    if (appScreen) {
        appScreen.classList.add('hidden');
    }

    if (loginScreen) {
        loginScreen.classList.remove('hidden');
    }
}
 
const logoutButton = element('logout-button');
if (logoutButton) {
    logoutButton.addEventListener('click',logout,);
}

async function showApp() {
    if (!token) {
        logout();
        return;
    }

    const loginScreen = element('login-screen');
    const appScreen = element('app-screen');
    const currentUserElement = element('current-user-email');
    if (loginScreen) {
        loginScreen.classList.add('hidden');
    }

    if (appScreen) {
        appScreen.classList.remove('hidden');
    }

    if (currentUserElement) {
        currentUserElement.textContent = currentUserEmail ?? 'Agent';
    }

    try {
        await refreshAll();
        if (!token) {
            return;
        }
        connectSocket();
        const sharedId = new URLSearchParams(location.search).get("conversationId");
        if (sharedId && /^[0-9a-f-]{36}$/i.test(sharedId)) await openConversation(sharedId);
    } catch (error) {
        console.error('Unable to initialize conversations:',error);
        if (!token) {
            return;
        }
        toast(error instanceof Error ? error.message : 'Unable to load conversations', 'error');
    }
}

async function refreshAll() {
    const results =
        await Promise.allSettled([
            loadChannels(),
            loadLabels(),
            loadConversations(),
        ]);

    const rejected = results.filter(result => result.status === 'rejected');
    if (rejected.length > 0) {
        console.warn('Some conversation resources failed to load:',rejected);
    }
    return results;
}

async function initializeApplication() {
    token = localStorage.getItem( 'bevatel_token');
    currentUserId = localStorage.getItem('bevatel_user_id');
    currentUserEmail = localStorage.getItem('bevatel_email');
    if (!token) {
        const appScreen = element('app-screen');
        const loginScreen = element('login-screen');
        if (appScreen) {
            appScreen.classList.add('hidden');
        }
        if (loginScreen) {
            loginScreen.classList.remove('hidden');
        }
        return;
    }
    console.log('Existing authentication session found.');
    await showApp();
}

const refreshButton = element('refresh-button');
if (refreshButton) {
    refreshButton.addEventListener(
        'click',
        async () => {
            await refreshAll();
            toast('Inbox refreshed', 'success');
        },
    );
}
 
async function loadChannels() {
    try {
        const result = await api('/meta/accounts');
        channels = extractCollection(result,'accounts',);
        renderChannels();
    } catch (error) {
        console.error(error,);
        element('channels-sidebar-list',
        ).innerHTML =
            `
                <div class="sidebar-placeholder">
                    Failed to load channels
                </div>
            `;
    }
}


function channelIcon(channel,) {
    switch (channel) {
        case 'WHATSAPP':
            return {
                text: 'W',
                className: 'whatsapp',
            };

        case 'FACEBOOK':
            return {
                text: 'F',
                className: 'facebook',
            };

        case 'INSTAGRAM':
            return {
                text: 'I',
                className: 'instagram',
            };

        default:
            return {
                text: '#',
                className: 'other',
            };
    }
}

 

async function openConversation(conversationId) {

    if (composerSending && String(selectedConversation?.id) !== String(conversationId)) {
        toast('Please wait until the current message finishes sending','warning');
        return;
    }

    if (voiceRecorder.state !== 'idle' && String(voiceRecorder.conversationId) !== String(conversationId)) {
        toast('Send or cancel the voice recording before switching conversations','error');
        return;
    }

    const requestId = ++conversationOpenRequestId;
    try {
        const result = await api(`/conversations/${encodeURIComponent(conversationId)}`);
        if (requestId !== conversationOpenRequestId) return;
        const previousId = selectedConversation?.id;
        selectedConversation =
            result.data?.conversation ??
            result.data ??
            result.conversation ??
            result;
        if (previousId && previousId !== selectedConversation.id && socket) {
            socket.emit('conversation:leave', previousId);
        }

            joinConversationRoom(selectedConversation.id);
            renderActiveConversation();
            renderConversations();
            window.dispatchEvent(
                new CustomEvent('bevatel:conversation-selected', {
                    detail: {
                        conversationId: String(selectedConversation.id),
                        conversation: selectedConversation
                    }
                })
            );

            console.table({
                appSelectedId: window.BevatelConversation?.getSelectedId?.(),
                assignmentSelectedId: window.BevatelAssignment?.getConversationId?.()
            });

            console.log('[Conversation Selection]', {
                id: selectedConversation.id,
                status: selectedConversation.status
            });

            await markConversationRead(selectedConversation.id);

    } catch (error) {
        if (requestId === conversationOpenRequestId) {
            toast(error.message, 'error');
        }
    }
}

function getConversationChannelInfo(conversation) {
    const account = channels.find(item => item.id === conversation.channelAccountId);
    const type = String(conversation.channel ?? account?.channel ?? '').toUpperCase();
    const icons = {
        WHATSAPP: '🟢',
        FACEBOOK: '💬',
        INSTAGRAM: '📸',
        WEBCHAT: '🌐'
    };

    return {
        name: account?.name ?? conversation.channelAccount?.name ?? type,
        icon: icons[type] ?? '💬'
    };
}

function renderChannels() {
    const container = element('channels-sidebar-list');
    if (channels.length === 0) {
        container.innerHTML =
            `
                <div class="sidebar-placeholder">
                    No channels connected
                </div>
            `;
        return;
    }

    container.innerHTML =
        channels
            .map(
                channel => {
                    const icon = channelIcon(channel.channel);
                    return `
                        <button class="channel-sidebar-item" data-channel-id="${escapeHtml(channel.id)}">
                            <span class="channel-sidebar-icon ${icon.className}">
                                ${icon.text}
                            </span>
                            <span class="channel-sidebar-name" >
                                ${escapeHtml(channel.name)}
                            </span>
                        </button>
                    `;
                },
            )
            .join('',);

    container
        .querySelectorAll('.channel-sidebar-item')
        .forEach(
            button => {
                button
                    .addEventListener(
                        'click',
                        () => {
                            selectChannel(button.dataset.channelId);
                        },
                    );
            },
        );
}

function selectChannel(channelId,) {
    selectedLabelId = null; renderLabels();
    selectedChannelId = channelId;
    const channel = channels.find(item => item.id === channelId);
    document
        .querySelectorAll('.channel-sidebar-item')
        .forEach(
            item => {
                item.classList.toggle('active',item.dataset.channelId === channelId);
            },
        );

    if (channel) {
        element('selected-channel-name').textContent = channel.name;
        element('selected-channel-type').textContent =channel.channel;
    }
    renderConversations();
}

async function loadLabels() {
    try {
        const result = await api('/labels');
        labels = extractCollection(result,'labels');
        renderLabels();
    } catch (error) {
        console.error(error,);
    }
}

function renderLabels() {
    const container = element('labels-sidebar-list');
    if (!container) return;
    container.replaceChildren();
    for (const label of labels) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'label-sidebar-item rabit-label-filter';
        button.setAttribute('aria-pressed', String(selectedLabelId === label.id));
        const dot = document.createElement('span');
        dot.className = 'label-dot';
        dot.style.backgroundColor = /^#[0-9a-f]{6}$/i.test(label.color || '') ? label.color : '#64748b';
        button.append(dot, document.createTextNode(label.name));
        button.addEventListener('click', () => {
            selectedLabelId = selectedLabelId === label.id ? null : label.id;
            renderLabels(); renderConversations();
        });
        container.append(button);
    }
    if (!labels.length) container.textContent = 'No labels available';
}

async function loadConversations() {
    const requestId = ++conversationsLoadRequestId;
    try {
        const result = await api('/conversations');
        if (requestId !== conversationsLoadRequestId) {
            return;
        }
        conversations = extractCollection(result, 'conversations');
        updateConversationCounters();
        await loadUnreadCounts();
    } catch (error) {
        if (requestId !== conversationsLoadRequestId) {
            return;
        }
        console.error('Load conversations error:', error);
        if (!error.toastShown) {
            toast(error.message, 'error');
        }
        throw error;
    }
}

async function loadConversationsOldest() {
    try {
        const result = await api('/conversations');
        conversations = extractCollection(result,'conversations');
        updateConversationCounters();
        await loadUnreadCounts();
    } catch (error) {
        console.error('Load conversations error:', error);
        toast(error.message, 'error');
    }
}

function updateConversationCounters() {
    const mine = conversations.filter(conversation => currentUserId !== null && String(conversation.assignedUserId ?? '') === String(currentUserId));
    const unassigned = conversations.filter(conversation => !conversation.assignedUserId);
    const counters = {
        'all-conversations-count': conversations.length,
        'unassigned-count': unassigned.length,
        'queue-all-count': conversations.length,
        'mine-count': mine.length
    };

    Object.entries(counters).forEach(([id, count]) => {
        const node = element(id);
        if (node) node.textContent = String(count);
    });
}

async function loadUnreadCounts() {
    const result = await api('/unread');
    const data = result.data ?? {};
    totalUnread = Number(data.totalUnread ?? 0);
    unreadCounts = new Map(
        (data.conversations ?? []).map(item => [
            String(item.conversationId),
            Number(item.unreadCount ?? 0),
        ]),
    );

    for (const conversation of conversations) {
        conversation.unreadCount = unreadCounts.get(String(conversation.id)) ?? 0;
    }

    renderConversations();
    updateUnreadBadge();
}
 
async function markConversationRead(conversationId) {
    await api(`/unread/${encodeURIComponent(conversationId)}/read`, { method: 'POST' });
    unreadCounts.set(String(conversationId), 0);
    const conversation = conversations.find(c => String(c.id) === String(conversationId));
    if (conversation) {
        conversation.unreadCount = 0;
    }

    updateUnreadBadge();
    renderConversations();
    await loadUnreadCounts();
}

function updateUnreadBadge() {
    const badge = element('global-unread-count');
    if (!badge) return;
    badge.textContent = totalUnread > 99 ? '99+' : String(totalUnread);
    badge.hidden = totalUnread === 0;
}

 

function getFilteredConversations() { 
    let data =[...conversations,];
    if (selectedLabelId) data = data.filter(c => (c.labels || []).some(l => (l.label?.id || l.id) === selectedLabelId));

    const statusFilters = {
        open: 'OPEN',
        pending: 'PENDING',
        snoozed: 'SNOOZED',
        resolved: 'RESOLVED',
        closed: 'CLOSED'
    };

    const selectedStatus = statusFilters[sidebarFilter];
    if (selectedStatus) {
        data = data.filter(conversation => conversation.status === selectedStatus);
    }

    if (selectedChannelId) {
        data = data.filter(conversation => conversation.channelAccountId === selectedChannelId,);
    }

    if (assignmentFilter === 'unassigned') {
        data = data.filter(conversation => !conversation.assignedUserId);
    } else if (assignmentFilter === 'mine') {
        data = data.filter(conversation => currentUserId !== null && String(conversation.assignedUserId ?? '') === currentUserId);
    }

    const status = element('status-filter',).value;
    if (status) {
        data = data.filter(conversation =>conversation.status === status,);
    }

    const search = element('conversation-search-input',).value.trim().toLowerCase();
    if (search) {
        data =
            data.filter(
                conversation => {
                    const haystack =
                        [
                            conversation.contact?.displayName,
                            conversation.contact?.phone,
                            conversation.subject,
                            conversation.messages?.[0]?.body,
                        ]
                            .filter(Boolean,)
                            .join(' ',).toLowerCase();
                    return haystack.includes(search,);
                },
            );
    }

    const sort = element('sort-filter',).value;
    data.sort(
        (first,second,) => {
            const a = new Date(first.lastMessageAt ??first.createdAt,).getTime();
            const b = new Date(second.lastMessageAt ??second.createdAt,).getTime();
            if (sort ==='oldest') {
                return a - b;
            }
            return b - a;
        },
    );
    return data;
}


function renderConversations() {
    const container = element('conversations-list',);
    const data = getFilteredConversations();

    if (data.length === 0 ) {
        container.innerHTML = 
            `
                <div class="empty-list">
                    No conversations found
                </div>
            `;
        return;
    }

    container.innerHTML =
        data
            .map(
                conversation => {
                    const contact = conversation.contact ??{};
                    const name = contact.displayName ??contact.phone ?? 'Unknown contact'; 
                    const latestMessage = conversation.messages?.[0];
                    const message = latestMessage?.body ?? (isMediaMessage(latestMessage) ? `[${latestMessage.type}]` : null) ?? conversation.subject ?? 'No messages yet';
                    const active = selectedConversation?.id === conversation.id;
                    const unreadCount = Number(conversation.unreadCount ?? 0);
                    const isUnread = unreadCount > 0;
                    const channelInfo = getConversationChannelInfo(conversation);
                    const isSelected = String(selectedConversation?.id) === String(conversation.id);
 
                    return `
                        <button
                            type="button"
                            class="conversation-item ${active ? 'active' : ''} ${isUnread ? 'unread' : ''} ${isSelected ? 'active' : ''}" 
                            data-conversation-id="${escapeHtml(String(conversation.id))}"
                            style="margin: 5px;"
                        >
                            <div class="conversation-avatar">
                                ${renderContactAvatar(contact, name)}
                            </div>

                            <div class="conversation-content">

                                <div class="conversation-channel-label" style="font-size: 10px;color: #1c59e9;margin: 10px;font-weight: bold;">
                                    <span>${channelInfo.icon}</span>
                                    ${escapeHtml(channelInfo.name)}
                                </div>

                                <div class="conversation-row">
                                    <span class="conversation-name">
                                        ${escapeHtml(name)}
                                    </span>

                                    <span class="conversation-time">
                                        ${escapeHtml(formatDate(conversation.lastMessageAt ?? conversation.createdAt))}
                                    </span>
                                </div>

                                <div class="conversation-preview-row">
                                    <span class="conversation-preview">
                                        ${escapeHtml(message)}
                                    </span>

                                    ${isUnread ? `
                                        <span class="conversation-unread-badge">
                                            ${unreadCount > 99 ? '99+' : unreadCount}
                                        </span>
                                    ` : ''}
                                </div>

                            </div>
                        </button>
                    `;
                },
            )
            .join('',);


    container.querySelectorAll('.conversation-item',)
        .forEach(button => {button.addEventListener('click',() => {openConversation(button.dataset.conversationId,);},);},);
}
 
function renderActiveConversation() {
    if (!selectedConversation) {
        return;
    }
    element('empty-chat',).classList.add('hidden',);
    element('active-chat',).classList.remove('hidden',);
    const contact =selectedConversation.contact ??{};
    const name = contact.displayName ??contact.phone ??'Unknown Contact';
    element('chat-contact-name').textContent = name;

    const avatarUrl = getContactAvatarUrl(contact);

    for (const id of ['chat-avatar', 'details-avatar']) {
        const container = element(id);
        if (!container) continue;

        container.textContent = initials(name);
        if (avatarUrl) {
            const image = document.createElement('img');
            image.src = avatarUrl;
            image.alt = name;
            image.referrerPolicy = 'no-referrer';
            Object.assign(image.style, {
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                borderRadius: '50%',
            });
            image.addEventListener('error', () => {
                if (container.contains(image)) {
                    container.textContent = initials(name);
                }
            });

            container.replaceChildren(image);
        }
    }
    element('chat-channel',).textContent = selectedConversation.channel ??'';
    element('chat-contact-phone',).textContent = contact.phone ?? '';
    element('conversation-status',).value = selectedConversation.status ?? 'OPEN';
    updateConversationStatusStyle();
    element('details-name',).textContent = name;
    element('details-status',).textContent = contact.status ??'ACTIVE';
    element('details-phone',).textContent = contact.phone ?? '-';
    element('details-email',).textContent = contact.email ?? '-';
    element('details-company',).textContent = contact.company ??'-';
    element('details-channel',).textContent = selectedConversation .channel ?? '-';
    renderConversationLabels();
    renderMessages();
}

function renderConversationLabels() {
    const container = element('conversation-labels',);
    const items = selectedConversation?.labels ??[];
    if (items.length ===0) {
        container.innerHTML = ` <span style="color:#98a2b3; font-size:10px; " > No labels</span>`;
        return;
    }
    container.innerHTML =
        items
            .map(
                item => {
                    const label = item.label ?? item;
                    return ` <span class="conversation-label">${escapeHtml(label.name ??label.title ?? 'Label',)} </span>`;
                },
            )
            .join('',);
}


function isMediaMessage(message) {
    return [
        'IMAGE',
        'VIDEO',
        'AUDIO',
        'DOCUMENT',
        'STICKER',
    ].includes(message?.type);
}


function getMessageDocumentFilename(message) {
    const filename = message?.metadata?.raw?.document?.filename;
    if (typeof filename === 'string' &&filename.trim()) {
        return filename.trim();
    }
    return `document-${message?.id ?? 'file'}`;
}


function getMediaCaption(message) {
    if (typeof message?.body === 'string' && message.body.trim()) {
        return message.body.trim();
    }
    const raw = message?.metadata?.raw;
    if (message?.type === 'IMAGE' && typeof raw?.image?.caption === 'string') {
        return raw.image.caption;
    }

    if (message?.type === 'VIDEO' && typeof raw?.video?.caption === 'string') {
        return raw.video.caption;
    }

    if (message?.type === 'DOCUMENT' && typeof raw?.document?.caption === 'string') {
        return raw.document.caption;
    }

    return '';
}


function showConversationReasonModal(newStatus) {
    return new Promise((resolve) => {
        const modalElement = element('conversationReasonModal');
        const input = element('conversation-reason-input');
        const title = element('conversationReasonModalTitle');
        const subtitle = element('reason-modal-subtitle');
        const icon = element('reason-modal-icon');
        const counter = element('reason-character-count');
        const confirmButton = element('confirm-conversation-reason');

        if (!modalElement || !window.bootstrap?.Modal) {
            console.error('Bootstrap modal is not available');
            resolve(null);
            return;
        }

        const isClosed = newStatus === 'CLOSED';
        title.textContent = isClosed ? 'Close Conversation' : 'Resolve Conversation';
        subtitle.textContent = isClosed ? 'Add an optional reason for closing this conversation.' : 'Add an optional reason for resolving this conversation.';
        icon.textContent = isClosed ? '×' : '✓';
        icon.classList.toggle('is-closed', isClosed);

        confirmButton.textContent = isClosed ? 'Close Conversation' : 'Resolve Conversation';
        input.placeholder = isClosed ? 'Why is this conversation being closed?' : 'How was this conversation resolved?';
        input.value = '';
        counter.textContent = '0 / 1000';

        const modal = bootstrap.Modal.getOrCreateInstance(modalElement);
        let result = null;
        const updateCounter = () => {counter.textContent = `${input.value.length} / 1000`;};
        const confirm = () => {
            result = input.value.trim();
            modal.hide();
        };
        const finish = () => {
            input.removeEventListener('input', updateCounter);
            confirmButton.removeEventListener('click', confirm);
            modalElement.removeEventListener('shown.bs.modal', focusInput);
            resolve(result);
        };
        const focusInput = () => input.focus();
        input.addEventListener('input', updateCounter);
        confirmButton.addEventListener('click', confirm);
        modalElement.addEventListener('shown.bs.modal', focusInput, {once: true});
        modalElement.addEventListener('hidden.bs.modal', finish, {once: true});
        modal.show();
    });
}



function showConversationSnoozeModal() {
    return new Promise(resolve => {
        const modalElement = element('conversationSnoozeModal');

        if (!modalElement || !window.bootstrap?.Modal) {
            console.error('Bootstrap snooze modal is unavailable');
            resolve(null);
            return;
        }

        const options = modalElement.querySelectorAll('.snooze-option');
        const customWrapper = element('snooze-custom-wrapper');
        const customInput = element('snooze-custom-minutes');
        const resumeTime = element('snooze-resume-time');
        const errorElement = element('snooze-validation-error');
        const confirmButton = element('confirm-conversation-snooze');

        const modal = bootstrap.Modal.getOrCreateInstance(modalElement);
        let selectedMinutes = 60;
        let result = null;

        const getMinutes = () => {
            return selectedMinutes === 'custom' ? Number(customInput.value) : selectedMinutes;
        };

        const isValidMinutes = minutes =>
            Number.isSafeInteger(minutes) &&
            minutes >= 1 &&
            minutes <= 43200;

        const updatePreview = () => {
            const minutes = getMinutes();

            errorElement.hidden = true;
            if (!isValidMinutes(minutes)) {
                resumeTime.textContent = 'Enter a valid duration';
                return;
            }

            const date = new Date(Date.now() + minutes * 60_000);
            resumeTime.textContent = date.toLocaleString([], {
                dateStyle: 'medium',
                timeStyle: 'short'
            });
        };

        const selectOption = event => {
            const value = event.currentTarget.dataset.minutes;
            selectedMinutes = value === 'custom' ? 'custom' : Number(value);
            options.forEach(button => {
                button.classList.toggle('active', button === event.currentTarget);
            });

            customWrapper.classList.toggle('d-none', selectedMinutes !== 'custom');

            updatePreview();
            if (selectedMinutes === 'custom') {
                customInput.focus();
            }
        };

        const confirm = () => {
            const minutes = getMinutes();
            if (!isValidMinutes(minutes)) {
                errorElement.textContent = 'Enter a duration between 1 and 43200 minutes.';
                errorElement.hidden = false;
                return;
            }

            result = minutes;
            modal.hide();
        };

        const finish = () => {
            options.forEach(button => {button.removeEventListener('click', selectOption);});
            customInput.removeEventListener('input', updatePreview);
            confirmButton.removeEventListener('click', confirm);
            resolve(result);
        };

        selectedMinutes = 60;
        customInput.value = '60';
        customWrapper.classList.add('d-none');
        errorElement.hidden = true;

        options.forEach(button => {
            button.classList.toggle('active',button.dataset.minutes === '60');
            button.addEventListener('click', selectOption);
        });

        customInput.addEventListener('input', updatePreview);
        confirmButton.addEventListener('click', confirm);
        modalElement.addEventListener('hidden.bs.modal',finish,{ once: true });
        updatePreview();
        modal.show();
    });
}


async function changeConversationStatus(newStatus) {
    const conversation = selectedConversation;
    const statusSelect = element('conversation-status');

    if (!conversation?.id || !statusSelect) {
        toast('Please select a conversation', 'error');
        return;
    }

    const conversationId = String(conversation.id);
    const previousStatus = conversation.status ?? 'OPEN';
    const restoreStatus = () => {
        if (String(selectedConversation?.id) === conversationId) {
            statusSelect.value = selectedConversation.status ?? previousStatus;
            updateConversationStatusStyle();
        }
    };

    if (conversationStatusProcessing || conversationStatusUpdating) {
        restoreStatus();
        return;
    }

    if (newStatus === previousStatus) {
        updateConversationStatusStyle();
        return;
    }

    const allowedStatuses = ['OPEN','PENDING','SNOOZED','RESOLVED','CLOSED'];
    if (!allowedStatuses.includes(newStatus)) {
        restoreStatus();
        toast('Invalid conversation status', 'error');
        return;
    }

    conversationStatusProcessing = true;
    try {
        const payload = { status: newStatus }; 
        if (newStatus === 'SNOOZED') {
            const minutes = await showConversationSnoozeModal();
            if (minutes === null) {
                restoreStatus();
                return;
            }

            if (!Number.isSafeInteger(minutes) || minutes < 1 || minutes > 43200) {
                restoreStatus();
                toast('Enter a duration between 1 and 43200 minutes','error');
                return;
            }
            payload.snoozedUntil = new Date(Date.now() + minutes * 60_000).toISOString();
        }


        if (newStatus === 'RESOLVED' || newStatus === 'CLOSED') {
            const reason = await showConversationReasonModal(newStatus);
            if (reason === null) {
                restoreStatus();
                return;
            }

            if (reason.length > 1000) {
                restoreStatus();
                toast('Reason cannot exceed 1000 characters', 'error');
                return;
            }

            if (reason) {
                payload.reason = reason;
            }
        }

        if (String(selectedConversation?.id) !== conversationId) {
            return;
        }

        conversationStatusUpdating = true;
        statusSelect.disabled = true;
        const result = await api(`/conversations/${encodeURIComponent(conversationId)}/status`,{
                method: 'PATCH',
                body: JSON.stringify(payload)
            }
        );

        const updated = result.data?.conversation ?? result.data ?? result.conversation;
        if (!updated?.id || !updated?.status) {
            throw new Error('Invalid status update response');
        }

        if (String(updated.id) !== conversationId) {
            throw new Error('Unexpected conversation in status response');
        }
 
        const index = conversations.findIndex(item => String(item.id) === conversationId);
        if (index !== -1) {
            conversations[index] = {
                ...conversations[index],
                ...updated
            };
        } 
        if (String(selectedConversation?.id) === conversationId) {
            selectedConversation = {
                ...selectedConversation,
                ...updated
            };

            statusSelect.value = updated.status;
            updateConversationStatusStyle();
        }

        updateConversationCounters();
        renderConversations();

        toast(`Conversation status changed to ${updated.status}`, 'success');

        try {
            await refreshSelectedConversationStatus(conversationId);
        } catch (refreshError) {
            console.error(
                'Status updated, but timeline refresh failed:',
                refreshError
            );
        }

        scheduleInboxRefresh();
    } catch (error) {
        console.error('Conversation status update failed:', error);
        restoreStatus();
        toast(error instanceof Error ? error.message : 'Failed to update conversation status', 'error');

    } finally {
        conversationStatusUpdating = false;
        conversationStatusProcessing = false;

        if (String(selectedConversation?.id) === conversationId) {
            restoreStatus();
        } else if (selectedConversation) {
            statusSelect.value = selectedConversation.status ?? 'OPEN';
            updateConversationStatusStyle();
        }

        statusSelect.disabled = false;
    }
}
 
 
const conversationStatusDropdown = element('conversation-status');
if (conversationStatusDropdown) {
    conversationStatusDropdown.addEventListener(
        'change',
        async event => {
            updateConversationStatusStyle();
            await changeConversationStatus(event.target.value);
            updateConversationStatusStyle();
        }
    );
    updateConversationStatusStyle();
}
 
 
function renderWhatsAppText(body) {
    const escaped = escapeHtml(String(body ?? ''));
    const lines = escaped.split(/\r?\n/);
    return lines.map(line => { 
        const tokens = [];
        let rendered = line.replace(/([*_~])(?=\S)(.+?\S|\S)\1(?!\w)/g, (whole, mark, content) => {
            const tag = mark === '*' ? 'strong' : mark === '_' ? 'em' : 's';
            const token = `\u0001${tokens.length}\u0002`;
            tokens.push(`<${tag}>${content}</${tag}>`);
            return token;
        }); 
        rendered = rendered.replace(/\u0001(\d+)\u0002/g, (_, i) => tokens[Number(i)]);
        return rendered;
    }).join('\n');
}
function renderConversationText(message) {
    const channel = String(selectedConversation?.channel ?? selectedConversation?.channelAccount?.channel ?? '').toUpperCase();
    const body = message.body ?? `[${message.type}]`;
    return channel === 'WHATSAPP' ? renderWhatsAppText(body) : escapeHtml(body);
}

function renderMessageContent(message) {
    if (!isMediaMessage(message)) {
        return `
            <div class="message-text">
                ${renderConversationText(message)}
            </div>
        `;
    }
    const caption = getMediaCaption(message);
    const filename = message.type === 'DOCUMENT' ? getMessageDocumentFilename(message) : '';
    return `
        <div
            class="message-media"
            data-message-id="${escapeHtml(message.id)}"
            data-message-type="${escapeHtml(message.type)}"
            data-document-filename="${escapeHtml(filename)}"
        >
            <div class="message-media-loading">
                Loading ${escapeHtml(
                    message.type.toLowerCase()
                )}...
            </div>
        </div>

        ${
            caption
                ? `
                    <div class="message-text message-caption">
                        ${escapeHtml(caption)}
                    </div>
                `
                : ''
        }
    `;
}

async function fetchMessageMediaBlob(messageId) {
    if (mediaObjectUrls.has(messageId)) {
        return mediaObjectUrls.get(messageId);
    }

    if (mediaRequests.has(messageId)) {
        return mediaRequests.get(messageId);
    }

    const request =
        (async () => {
            const response =
                await fetch(`${API}/meta/messages/${encodeURIComponent(messageId)}/media`,
                    {
                        method: 'GET',
                        headers: {
                            Authorization: `Bearer ${token}`,
                        },
                    }
                );

            if (response.status === 401) {
                logout();
                throw new Error('Session expired');
            }

            if (!response.ok) {
                let errorMessage = 'Unable to load media';
                try {
                    const result = await response.json();
                    errorMessage = result.message ?? errorMessage;
                } catch (error) {
                }

                throw new Error(errorMessage);
            }

            const blob = await response.blob();
            const objectUrl = URL.createObjectURL(blob);
            mediaObjectUrls.set(messageId,objectUrl);
            return objectUrl;
        })();

    mediaRequests.set(messageId,request);
    try {
        return await request;
    } finally {
        mediaRequests.delete(messageId);
    }
}


function buildMediaElement(messageType,objectUrl,filename) 
{
    if (messageType === 'IMAGE') {
        const image = document.createElement('img');
        image.className = 'message-media-image';
        image.src = objectUrl;
        image.alt = 'WhatsApp image';
        image.loading = 'lazy';
        image.addEventListener('click', () => {window.open(objectUrl,'_blank','noopener,noreferrer');});

        return image;
    }

    if (messageType === 'STICKER') {
        const image = document.createElement('img');
        image.className = 'message-media-sticker';
        image.src = objectUrl;
        image.alt = 'WhatsApp sticker';
        image.loading = 'lazy';
        return image;
    }

    if (messageType === 'VIDEO') {
        const video = document.createElement('video');
        video.className = 'message-media-video';
        video.src = objectUrl;
        video.controls = true;
        video.preload = 'metadata';
        video.playsInline = true;
        return video;
    }

    if (messageType === 'AUDIO') {
        const audio = document.createElement('audio');
        audio.className = 'message-media-audio';
        audio.src = objectUrl;
        audio.controls = true;
        audio.preload = 'metadata';
        return audio;
    }

    if (messageType === 'DOCUMENT') {
        const link = document.createElement('a');
        link.className = 'message-document-link';
        link.href = objectUrl;
        link.download = filename || 'document';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        const icon = document.createElement('span');
        icon.className = 'message-document-icon';
        icon.textContent = '📄';
        const details = document.createElement('span');
        details.className = 'message-document-details';
        const name = document.createElement('strong');
        name.textContent =filename || 'Document';
        const action = document.createElement('small');
        action.textContent = 'Open / download';
        details.append(name,action);
        link.append(icon,details);
        return link;
    }

    return null;
}


async function hydrateMessageMedia() {
    const nodes = document.querySelectorAll('#messages-container .message-media[data-message-id]');
    await Promise.allSettled(
        Array.from(nodes).map(
            async node => {
                const messageId = node.dataset.messageId;
                const messageType = node.dataset.messageType;
                const filename = node.dataset.documentFilename ?? '';
                if (!messageId ||!messageType) {
                    return;
                }

                try {
                    const objectUrl = await fetchMessageMediaBlob(messageId); 
                    if (!document.body.contains(node)) {
                        return;
                    }

                    const mediaElement = buildMediaElement(messageType,objectUrl,filename);
                    if (!mediaElement) {
                        throw new Error('Unsupported media type');
                    }

                    node.replaceChildren(mediaElement);
                } catch (error) {
                    if ( 
                        !document.body.contains(node)) {
                        return;
                    }
                    node.innerHTML = '';
                    const failed = document.createElement('div');
                    failed.className = 'message-media-error';
                    failed.textContent = error instanceof Error ? error.message : 'Unable to load media';
                    node.appendChild(failed);
                }
            }
        )
    );
}


function getConversationActivityDisplay(activity) {
    const meta = activity.metadata ?? {};
    const actor = activity.actorName || 'System';

    const status = String(
        meta.newStatus ??
        meta.toStatus ??
        (['REOPENED', 'RESOLVED', 'CLOSED'].includes(activity.type) ? {REOPENED: 'OPEN', RESOLVED: 'RESOLVED', CLOSED: 'CLOSED'}[activity.type] : '')
    ).toUpperCase();

    const statusTitles = {
        OPEN: 'Conversation reopened',
        PENDING: 'Conversation marked pending',
        SNOOZED: 'Conversation snoozed',
        RESOLVED: 'Conversation resolved',
        CLOSED: 'Conversation closed'
    };

    const statusColors = {
        OPEN: 'blue',
        PENDING: 'orange',
        SNOOZED: 'purple',
        RESOLVED: 'green',
        CLOSED: 'gray'
    };

    switch (activity.type) {
        case 'CREATED':
            return {
                icon: '+',
                color: 'blue',
                title: 'Conversation opened',
                description: `By ${actor}`
            };

        case 'AUTO_REOPENED':
            return {
                icon: '↻',
                color: 'blue',
                title: 'Conversation automatically reopened',
                description: 'Due to a new incoming customer message'
            };

        case 'REOPENED':
        case 'RESOLVED':
        case 'CLOSED':
        case 'STATUS_CHANGED':
            return {
                icon: status === 'RESOLVED' ? '✓' : '◷',
                color: statusColors[status] ?? 'gray',
                title: statusTitles[status] ?? 'Conversation status changed',
                description: `By ${actor}`
            };

        case 'ASSIGNED':
            return {
                icon: '♙',
                color: 'purple',
                title: 'Conversation assigned',
                description: meta.assignedUserName || meta.assigneeName
                    ? `Assigned to ${meta.assignedUserName || meta.assigneeName} by ${actor}`
                    : `Assignment updated by ${actor}`
            };

        case 'UNASSIGNED':
            return {
                icon: '−',
                color: 'gray',
                title: 'Conversation unassigned',
                description: `By ${actor}`
            };

        default:
            return {
                icon: '•',
                color: 'gray',
                title: activity.type?.replaceAll('_', ' ') || 'Conversation updated',
                description: `By ${actor}`
            };
    }
}

function renderConversationActivity(activity) {
    const display = getConversationActivityDisplay(activity);

    const time = activity.createdAt
        ? new Date(activity.createdAt).toLocaleString('en-US', {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            hour12: true
        })
        : '';

    const title = display.title || '';
    const description = display.description || '';
    const activityText = description || title;

    return `
        <div
            class="conversation-activity-row"
            style="
                display:flex;
                justify-content:center;
                align-items:center;
                width:100%;
                margin:9px 0;
                padding:0 12px;
                box-sizing:border-box;
            "
        >
            <div
                class="conversation-activity-card"
                style="
                    display:inline-flex;
                    align-items:center;
                    justify-content:center;
                    flex-wrap:wrap;
                    gap:10px;

                    width:fit-content;
                    max-width:95%;
                    min-height:36px;
                    box-sizing:border-box;

                    padding:8px 11px;

                    background:#f7faff;
                    border:1px solid #c4d7ee;
                    border-radius:11px;

                    color:#243b60;
                    font-family:inherit;
                    font-size:12px;
                    font-weight:400;
                    line-height:1.5;
                "
            >
                <span
                    style="
                        flex:0 1 auto;
                        min-width:0;
                        overflow-wrap:anywhere;
                        text-align:center;
                    "
                >
                    ${escapeHtml(activityText)}
                </span>

                ${
                    time
                        ? `
                            <span
                                style="
                                    flex:0 0 auto;
                                    color:#98a2b3;
                                    font-size:10px;
                                    font-weight:400;
                                    white-space:nowrap;
                                    margin-left:4px;
                                "
                            >
                                ${escapeHtml(time)}
                            </span>
                        `
                        : ''
                }

                ${
                    activity.reason
                        ? `
                            <div
                                style="
                                    flex:0 0 100%;
                                    text-align:center;
                                    padding-top:5px;
                                    margin-top:2px;
                                    border-top:1px solid #e0eaf5;
                                    font-size:11px;
                                    color:#667085;
                                    overflow-wrap:anywhere;
                                "
                            >
                                <span style="font-weight:600;">
                                    Reason:
                                </span>
                                ${escapeHtml(activity.reason)}
                            </div>
                        `
                        : ''
                }
            </div>
        </div>
    `;
}

 

function renderMessages() {
    const container = element('messages-container');
    if (!container) {
        return;
    }

    const messages = Array.isArray(selectedConversation?.messages) ? selectedConversation.messages : [];
    const activities = Array.isArray(selectedConversation?.activities) ? selectedConversation.activities : [];

    console.table(
        (selectedConversation?.activities ?? []).map(activity => ({
            type: activity.type,
            actor: activity.actorName,
            reason: activity.reason,
            createdAt: activity.createdAt
        }))
    );

    const timeline = [
        ...messages.map(message => ({
            kind: 'message',
            id: message.id,
            createdAt: message.createdAt,
            data: message
        })),

        ...activities.map(activity => ({
            kind: 'activity',
            id: activity.id,
            createdAt: activity.createdAt,
            data: activity
        }))
    ];

    timeline.sort((a, b) => {
        const aTime = new Date(a.createdAt).getTime();
        const bTime = new Date(b.createdAt).getTime();
        const difference = (Number.isFinite(aTime) ? aTime : 0) - (Number.isFinite(bTime) ? bTime : 0);
        if (difference !== 0) {
            return difference;
        }

        return (a.kind.localeCompare(b.kind) || String(a.id ?? '').localeCompare(String(b.id ?? '')));
    });

    if (timeline.length === 0) {
        container.innerHTML = `
            <div
                style="
                    padding:40px;
                    text-align:center;
                    color:#98a2b3;
                    font-size:11px;
                "
            >
                No messages or activities yet
            </div>
        `;
        return;
    }

    container.innerHTML = timeline
        .map(item => {
            if (item.kind === 'activity') {
                return renderConversationActivity(item.data);
            }
            const message = item.data;
            const direction = message.direction === 'OUTBOUND' ? 'outbound' : 'inbound';
            const canEdit =
                message.direction === 'OUTBOUND' &&
                message.type === 'TEXT' &&
                message.status !== 'FAILED' &&
                Boolean(message.body);

            return `
                <div class="message-row ${direction}" data-message-id="${escapeHtml(message.id)}">
                    <div class="message-bubble">
                        ${
                            message.purpose === 'FOLLOW_UP'
                                ? `
                                    <div
                                        class="message-follow-up-label"
                                        style="
                                            font-size:9px;
                                            font-weight:700;
                                            text-transform:uppercase;
                                            letter-spacing:.5px;
                                            margin-bottom:4px;
                                            opacity:.7;
                                        "
                                    >
                                        Follow-up
                                    </div>
                                `
                                : ''
                        }

                        ${renderMessageContent(message)}

                        <div class="message-meta">
                            <span>
                                ${escapeHtml(formatMessageTime(message.createdAt))}
                            </span>

                            ${
                                direction === 'outbound'
                                    ? `
                                        <span class="message-status">
                                            ${getMessageStatusIcon(message.status)}
                                        </span>
                                    `
                                    : ''
                            }
                        </div>
                    </div>

                    <div class="dropdown rabit-message-actions">
                        <button type="button" class="btn btn-sm rabit-message-menu" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Message actions" title="Message actions"><i class="bi bi-three-dots-vertical" aria-hidden="true"></i></button>
                        <div class="dropdown-menu dropdown-menu-end rabit-message-dropdown">
                            <button type="button" class="btn btn-sm rabit-copy-message" title="Copy message" aria-label="Copy message"><i class="bi bi-copy" aria-hidden="true"></i></button>
                            <button type="button" class="btn btn-sm rabit-share-message" title="Share conversation" aria-label="Share conversation"><i class="bi bi-share" aria-hidden="true"></i></button>
                        </div>
                    </div>

                    ${
                        canEdit
                            ? `
                                <div class="message-hover-actions">
                                    <button
                                        type="button"
                                        class="message-edit-button"
                                        data-message-id="${escapeHtml(message.id)}"
                                        title="Edit message"
                                        aria-label="Edit message"
                                    >
                                        ✎
                                    </button>
                                </div>
                            `
                            : ''
                    }
                </div>
            `;
        })
        .join('');

    container.querySelectorAll('.rabit-copy-message, .rabit-share-message').forEach(button => {
        button.addEventListener('click', async () => {
            const id = button.closest('[data-message-id]')?.dataset.messageId;
            const message = messages.find(m => String(m.id) === id);
            const share = button.classList.contains('rabit-share-message');
            const url = new URL('/admin/conversations', location.origin);
            if (selectedConversation?.id) url.searchParams.set('conversationId', selectedConversation.id);
            const text = share ? (selectedConversation?.id ? url.href : '') : (message?.body || getMediaCaption(message));
            if (!text) return toast('No text to copy', 'warning');
            try {
                await navigator.clipboard.writeText(text);
                toast(share ? 'Conversation link copied' : 'Message copied', 'success');
            } catch (_) { toast('Unable to access clipboard', 'error'); }
        });
    });

    container
        .querySelectorAll('.message-edit-button')
        .forEach(button => {
            button.addEventListener('click', () => {
                const messageId = button.dataset.messageId;
                if (!messageId) {
                    return;
                }
                editMessage(messageId);
            });
        });
 
    container.scrollTop = container.scrollHeight;
    hydrateMessageMedia()
        .then(() => {
            container.scrollTop = container.scrollHeight;
        })
        .catch(error => {
            console.error('Media hydration error:', error);
        });
}

function editMessage(messageId) {
    if (!selectedConversation) {
        toast('Please select a conversation', 'error');
        return;
    }

    const messages = selectedConversation.messages ?? [];
    const message = messages.find(item => item.id === messageId);
    if (!message) {
        toast('Message not found', 'error');
        return;
    }

    if (message.direction !== 'OUTBOUND') {
        toast('Only outbound messages can be edited', 'error');
        return;
    }

    if (message.type !== 'TEXT') {
        toast('Only text messages can be edited', 'error');
        return;
    }

    if (!message.body) {
        toast('This message has no text to edit', 'error');
        return;
    }

    const newBody = window.prompt(
        'Edit message:',
        message.body
    );

    if (newBody === null) {
        return;
    }

    const cleanBody = newBody.trim();

    if (!cleanBody) {
        toast('Message cannot be empty', 'error');
        return;
    }

    if (cleanBody === message.body.trim()) {
        toast('No changes were made', '');
        return;
    }
    submitMessageEdit(messageId,cleanBody);
}


async function submitMessageEdit(messageId,newBody) 
{
    if (!selectedConversation) {
        toast('Please select a conversation', 'error');
        return;
    }

    const messages = selectedConversation.messages ?? [];
    const messageIndex = messages.findIndex(message => message.id === messageId);
    if (messageIndex < 0) {
        toast('Message not found', 'error');
        return;
    }

    try {
        const result = await api(`/meta/messages/${encodeURIComponent(messageId)}`,
            {
                method: 'PATCH',
                body: JSON.stringify({body: newBody,}),
            }
        );

        const updatedMessage = result.data ?? result.message ?? result;
        if (updatedMessage && typeof updatedMessage === 'object' && updatedMessage.id ) {
            messages[messageIndex] = {...messages[messageIndex], ...updatedMessage,};
        } else {
            messages[messageIndex] = {...messages[messageIndex], body: newBody,};
        }
        renderMessages();
        const conversationIndex = conversations.findIndex(conversation => conversation.id === selectedConversation.id);
        if (conversationIndex >= 0) {
            const conversation = conversations[conversationIndex];

            if (
                Array.isArray(conversation.messages) &&
                conversation.messages.length > 0 &&
                conversation.messages[0]?.id === messageId
            ) {
                conversation.messages[0] = { ...conversation.messages[0], body: newBody};
            }

            renderConversations();
        }

        toast('Message updated successfully','success');
    } catch (error) {
        console.error('Unable to edit message:',error);
        toast(error instanceof Error ? error.message : 'Unable to edit message', 'error');
    }
}

function getMessageStatusIcon(status,) {
    switch (status) {
        case 'READ': 
        return '✓✓';
        case 'DELIVERED':
            return '✓✓';
        case 'SENT':
            return '✓';
        case 'FAILED':
            return '⚠';
        case 'QUEUED':
            return '◷';
        default:
            return '';
    }
}

let composerSending = false;
let selectedAttachment = null;

async function sendConversationMessage(purpose = 'NORMAL') {
    if (element("message-form")?.dataset.mode !== "note" && window.BevatelWhatsAppWindow?.blocked()) return toast("WhatsApp messaging window unavailable. Use an approved template.", "warning");
    if (composerSending) return;

    if (voiceRecorder.state === 'preview') {
        if (purpose === 'FOLLOW_UP') {
            toast('Voice recordings cannot be sent as follow-up messages', 'error');
            return;
        }
        await sendVoiceRecording();
        return;
    }

    if (voiceRecorder.state === 'recording' || voiceRecorder.state === 'stopping') {
        toast('Stop recording before sending', 'error');
        return;
    }

    if (voiceRecorder.state === 'sending') {
        return;
    }
 
    if (element('message-form')?.dataset.mode === 'note') {
        toast('Private notes need a separate internal API and are not sent to Meta.', 'error');
        return;
    }

    const conversation = selectedConversation;
    if (!conversation?.id) {
        toast('Please select a conversation', 'error');
        return;
    }

    const input = element('message-input');
    if (!input) return;

    const channel = String(conversation.channel ?? conversation.channelAccount?.channel ?? '').toUpperCase();
    const body = window.BevatelComposer?.getTextForChannel(channel)?.trim() ?? input.value.trim();
    const file = selectedAttachment;

    if (!body && !file) {
        toast('Please enter a message or attach a file', 'error');
        window.BevatelComposer?.focus();
        return;
    }

    const sendButton = element('send-message-button');
    const followUpButton = element('follow-up-message-button');

    composerSending = true;
    input.disabled = true;
    window.BevatelComposer?.setEnabled(false);
    if (sendButton) sendButton.disabled = true;
    if (followUpButton) followUpButton.disabled = true;

    try {
        if (file) {
            if (purpose === 'FOLLOW_UP') {
                throw new Error('Attachments are not supported for follow-up messages yet');
            }

            await uploadConversationAttachment(conversation.id, file, body);
            removeAttachment();
            selectedAttachment = null;
            renderAttachmentPreview();
        } else {
            const channel = String(
                conversation.channel ??
                conversation.channelAccount?.channel ??
                ''
            ).toUpperCase();

            const isWebChat = channel === 'WEBCHAT';
            const endpoint = isWebChat
                ? `/webchat/conversations/${encodeURIComponent(conversation.id)}/messages`
                : `/meta/conversations/${encodeURIComponent(conversation.id)}/messages`;

            const payload = isWebChat ? { body } : { body, type: 'TEXT', purpose };
            await api(endpoint, {
                method: 'POST',
                body: JSON.stringify(payload),
            });
        }

        if (selectedConversation?.id === conversation.id) {
            input.value = '';
            window.BevatelComposer?.clear();
        }

        if (selectedConversation?.id === conversation.id) {
            await openConversation(conversation.id);
        }

        await loadConversations();
        toast('Message sent successfully', 'success');
    } catch (error) {
        console.error('Send message error:', error);
        if (error.status === 422 || error.data?.code === 'WHATSAPP_WINDOW_EXPIRED') window.BevatelWhatsAppWindow?.refresh();
        if (!error.toastShown) {
            toast(error?.message ?? 'Unable to send message', 'error');
        }
    } finally {
        composerSending = false;
        input.disabled = false;
        window.BevatelComposer?.setEnabled(true);
        if (sendButton) sendButton.disabled = false;
        if (followUpButton) followUpButton.disabled = false;
        window.BevatelComposer?.focus();
    }
}

function initializeMessageComposer() {
    const form = element('message-form');
    const input = element('message-input');
    if (!form || !input || form.dataset.initialized === 'true') {
        return;
    }

    form.dataset.initialized = 'true';
    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        await sendConversationMessage('NORMAL');
    });
    input.addEventListener('input', () => {
        input.style.height = 'auto';
        input.style.height = `${Math.min(input.scrollHeight, 220)}px`;
    });

    initializeFollowUpButton();
    initializeAttachmentInput();
    initializeVoiceRecorder();
}
 
initializeMessageComposer();


function validateAttachment(file) {
    const maxSize = 20 * 1024 * 1024;
    const allowedTypes = [
        'image/jpeg',
        'image/png',
        'image/webp',
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 
        'audio/webm',
        'audio/ogg',
        'audio/mp4',
        'audio/mpeg',
        'audio/aac',
        'audio/amr'
    ];

    if (!file) {
        throw new Error('Please select a file');
    } 
        const mimeType = String(file.type || '').split(';')[0].trim().toLowerCase();
        if (!allowedTypes.includes(mimeType)) {
            throw new Error(`Unsupported file type: ${file.type}`);
        }

    if (file.size <= 0) {
        throw new Error('File is empty');
    }

    if (file.size > maxSize) {
        throw new Error('Maximum file size is 20 MB');
    }

    return true;
}


const voiceRecorder = {
    recorder: null,
    stream: null,
    chunks: [],
    blob: null,
    previewUrl: null,
    startedAt: 0,
    timer: null,
    duration: 0,
    conversationId: null,
    state: 'idle',
    discardOnStop: false
};

const VOICE_MAX_DURATION_SECONDS = 120;
const VOICE_MAX_SIZE_BYTES = 20 * 1024 * 1024;

function voiceFormatTime(seconds) {
    const value = Math.max(0, Math.floor(seconds));
    return [String(Math.floor(value / 60)).padStart(2, '0'), String(value % 60).padStart(2, '0')].join(':');
}

function voiceStopTracks() {
    if (voiceRecorder.stream) {
        voiceRecorder.stream.getTracks().forEach(track => {track.stop();});
        voiceRecorder.stream = null;
    }
}

function voiceClearTimer() {
    if (voiceRecorder.timer !== null) {
        clearInterval(voiceRecorder.timer);
        voiceRecorder.timer = null;
    }
}

function voiceClearPreview() {
    if (voiceRecorder.previewUrl) {
        URL.revokeObjectURL(voiceRecorder.previewUrl);
        voiceRecorder.previewUrl = null;
    }
    voiceRecorder.blob = null;
}

function voiceGetMimeType() {
    const supported = [
        'audio/ogg;codecs=opus',
        'audio/webm;codecs=opus',
        'audio/mp4',
        'audio/webm',
        'audio/ogg'
    ];
    return supported.find(type => MediaRecorder.isTypeSupported(type)) || '';
}

function voiceGetExtension(mimeType) {
    const type = mimeType.split(';')[0];
    if (type === 'audio/ogg') return 'ogg';
    if (type === 'audio/mp4') return 'm4a';
    if (type === 'audio/mpeg') return 'mp3';
    return 'webm';
}

function voiceCreateUI() {
    const form = element('message-form');

    if (!form || element('voice-recorder-panel')) {
        return;
    }

    const panel = document.createElement('div');

    panel.id = 'voice-recorder-panel';

    panel.style.cssText = `
        display:none;
        align-items:center;
        gap:12px;
        padding:12px;
        margin:8px 12px;
        border:1px solid #e3e8ef;
        border-radius:12px;
        background:#f8fafc;
        font-family:inherit;
        flex-wrap:wrap;
    `;

    panel.innerHTML = `
        <span
            id="voice-recording-indicator"
            style="
                width:10px;
                height:10px;
                background:#ef4444;
                border-radius:50%;
                display:none;
                flex-shrink:0;
            "
        ></span>

        <span
            id="voice-recording-time"
            style="
                font-size:13px;
                font-weight:600;
                color:#344054;
                min-width:45px;
                font-variant-numeric:tabular-nums;
            "
        >00:00</span>

        <span
            id="voice-recording-label"
            style="
                font-size:12px;
                color:#667085;
                flex:1;
            "
        >Recording...</span>

        <audio
            id="voice-recording-preview"
            controls
            preload="metadata"
            style="
                display:none;
                width:100%;
                max-width:350px;
                height:36px;
            "
        ></audio>

        <button
            id="voice-stop-button"
            type="button"
            title="Stop recording"
            style="
                border:0;
                border-radius:8px;
                padding:8px 12px;
                background:#fee4e2;
                color:#b42318;
                cursor:pointer;
            "
        >■ Stop</button>

        <button
            id="voice-cancel-button"
            type="button"
            title="Discard recording"
            style="
                border:0;
                border-radius:8px;
                padding:8px 12px;
                background:#e4e7ec;
                color:#344054;
                cursor:pointer;
            "
        >✕ Cancel</button>

        <button
            id="voice-send-button"
            type="button"
            title="Send voice message"
            style="
                display:none;
                border:0;
                border-radius:8px;
                padding:8px 14px;
                background:#1677d2;
                color:white;
                cursor:pointer;
                font-weight:600;
            "
        >➤ Send</button>
    `;

    const editorShell = form.querySelector(
        '.composer-editor-shell'
    );

    if (editorShell) {
        editorShell.appendChild(panel);
    } else {
        form.appendChild(panel);
    }

    element('voice-stop-button').addEventListener('click', stopVoiceRecording);
    element('voice-cancel-button').addEventListener('click', cancelVoiceRecording);
    element('voice-send-button').addEventListener('click', sendVoiceRecording);
}

function voiceUpdateUI() {
    const panel = element('voice-recorder-panel');

    if (!panel) return;

    const state = voiceRecorder.state;
    const active = state !== 'idle';

    panel.style.display = active ? 'flex' : 'none';

    const indicator = element('voice-recording-indicator');
    const timer = element('voice-recording-time');
    const label = element('voice-recording-label');
    const preview = element('voice-recording-preview');
    const stopButton = element('voice-stop-button');
    const cancelButton = element('voice-cancel-button');
    const sendButton = element('voice-send-button');
    const microphone = element('voice-button');

    indicator.style.display = state === 'recording' ? 'inline-block' : 'none';
    timer.textContent = voiceFormatTime(voiceRecorder.duration);
    label.textContent = {
        recording: 'Recording voice message...',
        stopping: 'Processing recording...',
        preview: 'Voice message ready',
        sending: 'Sending voice message...'
    }[state] || '';

    stopButton.style.display = state === 'recording' ? 'inline-block' : 'none';
    sendButton.style.display = state === 'preview' || state === 'sending' ? 'inline-block' : 'none';
    sendButton.disabled = state === 'sending';
    cancelButton.disabled = state === 'sending';
    preview.style.display = state === 'preview' || state === 'sending' ? 'block' : 'none';

    if (microphone) {
        microphone.disabled = state !== 'idle' || composerSending;
    }
}


async function startVoiceRecording() {
    if (window.BevatelWhatsAppWindow?.blocked()) return toast("WhatsApp messaging window unavailable", "warning");
    if (voiceRecorder.state !== 'idle') return;

    if (composerSending) {
        toast('Please wait until the current message is sent', 'error');
        return;
    }

    if (element('message-form')?.dataset.mode === 'note') {
        toast('Voice messages are available in Reply mode only', 'error');
        return;
    }

    const conversation = selectedConversation;
    if (!conversation?.id) {
        toast('Please select a conversation first', 'error');
        return;
    }

    if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === 'undefined'
    ) {
        toast('Audio recording is not supported in this browser', 'error');
        return;
    }

    if (selectedAttachment) {
        toast('Remove the current attachment before recording', 'error');
        return;
    }

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true
            }
        });

        if (voiceRecorder.state !== 'idle' || String(selectedConversation?.id) !== String(conversation.id)) {
            stream.getTracks().forEach(track => track.stop());
            return;
        }

        const mimeType = voiceGetMimeType();

        if (!mimeType) {
            stream.getTracks().forEach(track => track.stop());
            throw new Error('No supported audio recording format found');
        }

        voiceClearPreview();

        voiceRecorder.stream = stream;
        voiceRecorder.chunks = [];
        voiceRecorder.duration = 0;
        voiceRecorder.conversationId = String(conversation.id);
        voiceRecorder.discardOnStop = false;

        const recorder = new MediaRecorder(stream, {
            mimeType,
            audioBitsPerSecond: 64000
        });

        voiceRecorder.recorder = recorder;
        recorder.addEventListener('dataavailable', event => {
            if (event.data.size > 0) {
                voiceRecorder.chunks.push(event.data);
            }
        });

        recorder.addEventListener('stop', () => {
            voiceClearTimer();
            voiceStopTracks();

            if (voiceRecorder.discardOnStop) {
                voiceReset();
                return;
            }

            const blob = new Blob(voiceRecorder.chunks, {
                type: recorder.mimeType
            });

            if (blob.size === 0) {
                voiceReset();
                toast('The recording is empty', 'error');
                return;
            }

            if (blob.size > VOICE_MAX_SIZE_BYTES) {
                voiceReset();
                toast('Recording exceeds 20 MB', 'error');
                return;
            }

            voiceRecorder.blob = blob;
            voiceRecorder.previewUrl = URL.createObjectURL(blob);
            voiceRecorder.state = 'preview';

            const preview = element('voice-recording-preview');

            if (preview) {
                preview.src = voiceRecorder.previewUrl;
            }

            voiceUpdateUI();
        }, { once: true });

        recorder.addEventListener('error', event => {
            console.error('Audio recorder error:', event);
            voiceReset();
            toast('Audio recording failed', 'error');
        });

        voiceRecorder.startedAt = Date.now();
        voiceRecorder.state = 'recording';

        recorder.start(1000);

        voiceRecorder.timer = setInterval(() => {
            voiceRecorder.duration = Math.floor(
                (Date.now() - voiceRecorder.startedAt) / 1000
            );

            voiceUpdateUI();

            if (
                voiceRecorder.duration >= VOICE_MAX_DURATION_SECONDS
            ) {
                stopVoiceRecording();
            }
        }, 250);

        voiceUpdateUI();

    } catch (error) {
        voiceReset();

        console.error('Microphone error:', error);

        const message = error?.name === 'NotAllowedError'
            ? 'Microphone permission was denied'
            : error?.name === 'NotFoundError'
                ? 'No microphone was found'
                : error?.message || 'Unable to start recording';

        toast(message, 'error');
    }
}


function stopVoiceRecording() {
    if (voiceRecorder.state !== 'recording') return;
    const recorder = voiceRecorder.recorder;
    if (!recorder || recorder.state === 'inactive') return;
    voiceRecorder.duration = Math.floor(
        (Date.now() - voiceRecorder.startedAt) / 1000
    );
    voiceRecorder.state = 'stopping';
    voiceClearTimer();
    voiceUpdateUI();
    recorder.stop();
}


function voiceReset() {
    voiceClearTimer();
    voiceStopTracks();
    voiceClearPreview();
    voiceRecorder.recorder = null;
    voiceRecorder.chunks = [];
    voiceRecorder.duration = 0;
    voiceRecorder.conversationId = null;
    voiceRecorder.discardOnStop = false;
    voiceRecorder.state = 'idle';
    const preview = element('voice-recording-preview');
    if (preview) {
        preview.pause();
        preview.removeAttribute('src');
        preview.load();
    }
    voiceUpdateUI();
}


function cancelVoiceRecording() {
    if (voiceRecorder.state === 'sending') return;
    if (voiceRecorder.recorder && voiceRecorder.recorder.state !== 'inactive') {
        voiceRecorder.discardOnStop = true;
        voiceRecorder.recorder.stop();
        return;
    }
    voiceReset();
}


async function sendVoiceRecording() {
    if (window.BevatelWhatsAppWindow?.blocked()) return toast("WhatsApp messaging window unavailable", "warning");
    if (voiceRecorder.state !== 'preview') return;
    if (composerSending) return;

    const blob = voiceRecorder.blob;
    const conversationId = voiceRecorder.conversationId;

    if (!blob || !conversationId) return;

    if (String(selectedConversation?.id) !== conversationId) {
        toast('Recording belongs to another conversation', 'error');
        return;
    }

    const extension = voiceGetExtension(blob.type);
    const file = new File([blob], `voice-${Date.now()}.${extension}`, { type: blob.type });
    composerSending = true;
    voiceRecorder.state = 'sending';
    voiceUpdateUI();

    const sendButton = element('send-message-button');
    if (sendButton) sendButton.disabled = true;
    try {
        await uploadConversationAttachment(conversationId, file, '');
        voiceReset();
        if (String(selectedConversation?.id) === conversationId) {
            await openConversation(conversationId);
        }
        await loadConversations();
        toast('Voice message sent successfully', 'success');
    } catch (error) {
        console.error('Voice upload failed:', error);
        voiceRecorder.state = 'preview';
        voiceUpdateUI();
        toast(error?.message || 'Unable to send voice message', 'error');
    } finally {
        composerSending = false;
        if (sendButton) sendButton.disabled = false;
        voiceUpdateUI();
    }
}


function initializeVoiceRecorder() {
    const microphone = element('voice-button');
    if (!microphone || microphone.dataset.voiceInitialized === 'true') {
        return;
    }
    microphone.dataset.voiceInitialized = 'true';
    voiceCreateUI();
    microphone.addEventListener('click', () => {startVoiceRecording();});
}

function initializeAttachmentInput() {
    const button = element('attachment-button');
    const form = element('message-form');
    if (!button || !form || button.dataset.initialized === 'true') {
        return;
    }
    button.dataset.initialized = 'true';
    let fileInput = element('composer-file-input');
    if (!fileInput) {
        fileInput = document.createElement('input');
        fileInput.id = 'composer-file-input';
        fileInput.type = 'file';
        fileInput.hidden = true;
        fileInput.accept = '.jpg,.jpeg,.png,.webp,.pdf,.docx,.xlsx';
        form.appendChild(fileInput);
    }

    button.addEventListener('click', () => { if (!composerSending && !window.BevatelWhatsAppWindow?.blocked()) fileInput.click(); });
    fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        try {
            validateAttachment(file);
            selectedAttachment = file;
            renderAttachmentPreview();
        } catch (error) {
            toast(error.message, 'error');
            removeAttachment();
        }
    });
}

function renderAttachmentPreview() {
    const form = element('message-form');
    if (!form) return;
    let preview = element('composer-attachment-preview');
    if (!preview) {
        preview = document.createElement('div');
        preview.id = 'composer-attachment-preview';
        Object.assign(preview.style, {
            display: 'none',
            position: 'absolute',
            bottom: '100%',
            left: '12px',
            right: '12px',
            padding: '12px',
            background: '#ffffff',
            border: '1px solid #dbe2ea',
            borderRadius: '10px',
            boxShadow: '0 6px 24px rgba(0,0,0,.10)',
            zIndex: '90',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px'
        });

        form.style.position = 'relative';
        form.appendChild(preview);
    }

    preview.replaceChildren();
    if (!selectedAttachment) {
        preview.style.display = 'none';
        return;
    }

    const file = selectedAttachment;
    const name = document.createElement('span');
    name.textContent =`📎 ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB)`;
    name.style.cssText = 'font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.textContent = '✕';
    removeButton.title = 'Remove attachment';
    removeButton.disabled = composerSending;
    removeButton.addEventListener('click', removeAttachment);
    preview.append(name, removeButton);
    preview.style.display = 'flex';
}


function removeAttachment() {
    selectedAttachment = null;
    const fileInput = element('composer-file-input');
    if (fileInput) {
        fileInput.value = '';
    }
    renderAttachmentPreview();
}


async function uploadConversationAttachment(conversationId, file, caption = '') {
    if (!token) {
        throw new Error('Authentication token is missing');
    }

    validateAttachment(file);
    const formData = new FormData();
    formData.append('file', file, file.name);
    if (caption) {
        formData.append('caption', caption);
    }

    const response = await fetch(
        `${API}/conversations/${encodeURIComponent(conversationId)}/attachments`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`
            },
            body: formData
        }
    );

    if (response.status === 401) {
        logout();
        throw new Error('Session expired');
    }

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        if (response.status === 404 || response.status === 405) {
            throw new Error('Attachment upload endpoint is not implemented yet');
        }

        throw new Error(result.message || `Upload failed: HTTP ${response.status}`);
    }

    return result;
}

function initializeFollowUpButton() {
    const sendButton = element('send-message-button');
    if (!sendButton || element('follow-up-message-button')) return;
    const followUpButton = document.createElement('button');
    followUpButton.id = 'follow-up-message-button';
    followUpButton.type = 'button';
    followUpButton.className = sendButton.className;
    followUpButton.textContent = 'Follow Up';
    sendButton.parentNode.insertBefore(followUpButton, sendButton);
    followUpButton.addEventListener('click', () => {sendConversationMessage('FOLLOW_UP');});
}
 
let searchTimer;
element('conversation-search-input',)
    .addEventListener(
        'input',
        () => {

            clearTimeout(searchTimer,);
            searchTimer = setTimeout(renderConversations,250,);
        },
    );

element('status-filter',).addEventListener('change',renderConversations,);
element('sort-filter',).addEventListener('change',renderConversations,);

document.querySelectorAll('.assignment-tab',)
    .forEach(
        button => {
            button.addEventListener('click',
                    () => {
                        assignmentFilter = button.dataset.assignmentFilter;
                        document.querySelectorAll('.assignment-tab',).forEach(item => item.classList.remove('active',),);
                        button.classList.add('active',);
                        renderConversations();
                    },
                );
        },
    );

document.querySelectorAll('.sidebar-item',)
    .forEach(
        button => {
            button
                .addEventListener(
                    'click',
                    () => {

                        selectedLabelId = null; renderLabels();
                        sidebarFilter = button.dataset.inboxFilter;
                        document.querySelectorAll('.sidebar-item',).forEach(item => item.classList.remove('active',),);
                        button.classList.add('active',);
                        selectedChannelId = null;
                        document.querySelectorAll('.channel-sidebar-item',).forEach(item =>item.classList.remove('active',),);
                        element('selected-channel-name',).textContent = button.textContent.trim();
                        element('selected-channel-type',).textContent = 'All';
                        renderConversations();
                    },
                );
        },
    );

element('contact-info-button',).addEventListener('click', () => {element('contact-details-panel',).classList.toggle('hidden',);},);
element('close-contact-info',).addEventListener('click',() => {element('contact-details-panel',).classList.add('hidden',);},);
element('filter-toggle',).addEventListener('click',() => {element('conversation-filters',).classList.toggle('hidden',);},);

window.addEventListener('bevatel:assignment-updated', async event => {

    const conversationId = event.detail?.conversationId;
    if (!conversationId) return;
    try {
        await loadConversations();
        if (String(selectedConversation?.id) === String(conversationId)) {
            await refreshSelectedConversationStatus(conversationId);
        }
        updateConversationCounters();
        renderConversations();
    } catch (error) {

        console.error('Unable to refresh assignment:', error);
        toast('Assignment saved, but inbox refresh failed', 'warning');
    }
});

initializeApplication().catch(error => {
    console.error('Application initialization failed:', error);
},
);
// Label management uses the existing authenticated API and Bootstrap modal.
(() => {
    const modal = element('rabit-label-modal');
    if (!modal) return;
    const form = element('rabit-label-form'), rows = element('rabit-label-rows');
    let mode = 'manage', page = 1, editId = null, targetId = null, sequence = 0;
    const name = element('rabit-label-name'), color = element('rabit-label-color'), search = element('rabit-label-search');
    async function refresh() {
        const seq = ++sequence;
        rows.textContent = 'Loading…';
        try {
            const result = await api('/labels?' + new URLSearchParams({page,perPage:20,search:search.value}));
            if (seq !== sequence) return;
            rows.replaceChildren();
            const total = result.pagination.total;
            element('rabit-label-page').textContent = `${page} / ${Math.max(1,Math.ceil(total/20))}`;
            element('rabit-label-prev').disabled = page <= 1;
            element('rabit-label-next').disabled = page*20 >= total;
            for (const label of result.data) {
                const row = document.createElement('div'); row.className = 'd-flex align-items-center gap-2 border-bottom py-2';
                const title = document.createElement('span'); title.className='flex-grow-1'; title.textContent=label.name; title.style.color=label.color || '#64748b'; row.append(title);
                function action(text,fn) { const b=document.createElement('button'); b.type='button'; b.className='btn btn-sm btn-outline-secondary'; b.textContent=text; b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){if(!e.toastShown)toast(e.message,'error');}finally{b.disabled=false;}};row.append(b); }
                if(mode==='manage') {
                    action('Edit',()=>{editId=label.id;name.value=label.name;color.value=/^#[0-9a-f]{6}$/i.test(label.color||'')?label.color:'#2563eb';name.focus();});
                    action('Delete',async()=>{await api('/labels/'+label.id,{method:'DELETE'});await loadLabels();await refresh();toast('Label deleted','success');});
                } else {
                    const assigned=(selectedConversation?.labels||[]).some(l=>(l.label?.id||l.id)===label.id);
                    action(assigned?'Remove':'Add',async()=>{if(getSelectedConversationId()!==targetId)throw new Error('Conversation changed');await api('/labels/'+label.id+'/conversations/'+targetId,{method:'PUT',body:JSON.stringify({assigned:!assigned})});await openConversation(targetId);await loadConversations();await refresh();});
                }
                rows.append(row);
            }
            if(!result.data.length)rows.textContent='No labels found';
        }catch(e){if(seq===sequence)rows.textContent=e.message;}
    }
    function open(nextMode){mode=nextMode;targetId=getSelectedConversationId();if(mode==='assign'&&!targetId)return;page=1;editId=null;form.reset();search.value='';form.classList.toggle('d-none',mode!=='manage');bootstrap.Modal.getOrCreateInstance(modal).show();refresh();}
    element('rabit-manage-labels').onclick=()=>open('manage');
    element('rabit-assign-labels').onclick=()=>open('assign');
    form.onsubmit=async e=>{e.preventDefault();const b=form.querySelector('button');b.disabled=true;try{await api('/labels'+(editId?'/'+editId:''),{method:editId?'PATCH':'POST',body:JSON.stringify({name:name.value,color:color.value})});editId=null;form.reset();await loadLabels();await refresh();toast('Label saved','success');}catch(e){if(!e.toastShown)toast(e.message,'error');}finally{b.disabled=false;}};
    let timer;search.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>{page=1;refresh();},350);};
    element('rabit-label-prev').onclick=()=>{if(page>1){page--;refresh();}};
    element('rabit-label-next').onclick=()=>{page++;refresh();};
})();
