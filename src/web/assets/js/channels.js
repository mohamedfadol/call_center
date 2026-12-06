(() => {

  'use strict';
    const API = {
        catalog: '/api/channel-catalog',           
        accounts: '/api/meta/accounts',            
        sip: '/api/sip/connections',              
        webchat: '/api/webchat/widgets',       
    };

    const CATEGORY = [
        ['ALL', 'All channels'], ['BUSINESS_MESSAGING', 'Business Messaging'],
        ['CALLS', 'Calls'], ['SMS', 'SMS'], ['EMAIL', 'Email'], ['LIVE_CHAT', 'Live Chat'],
    ];

    const $ = id => document.getElementById(id);
    const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const state = {
        catalog: [],
        accounts: [],
        sipConnections: [],
        category: 'ALL',
        catalogSearch: '',
        accountSearch: '',
        provider: null,
        loading: false,
        accountsLoaded: false,
        catalogLoaded: false

    };

    function notify(type, message) {
        const toast = window.BevatelToast;
        if (typeof toast?.[type] === 'function') {
            toast[type](message);
            return;
        }
        console[type === 'error' ? 'error' : 'info'](message);
    }

    function notifyRequestError(error, fallbackMessage = 'Request failed') {
        if (error?.toastShown) {
            return;
        }
        notify('error', error?.message || fallbackMessage);
    }

    async function api(path, options = {}) {
        if (typeof window.apiRequest !== 'function') {
            throw new Error(
                'Shared API client is not loaded. Check the script order in channels.html.'
            );
        }

        return window.apiRequest(path, {
            auth: true,
            showErrors: true,
            redirectOnUnauthorized: true,
            ...options,
        });
    }

    const asArray = result => Array.isArray(result) ? result : Array.isArray(result?.data) ? result.data : Array.isArray(result?.data?.items) ? result.data.items : Array.isArray(result?.accounts) ? result.accounts : Array.isArray(result?.data?.accounts) ? result.data.accounts : [];

    function categoryLabel(key){ 
        return CATEGORY.find(([id]) => id===key)?.[1] || key; 
    }

    function logo(provider){
        const style=`--logo-color:${escapeHtml(provider.color||'#6258d9')};--logo-bg:${escapeHtml(provider.tint||'#f0efff')}`;
        return `<span class="channel-logo" style="${style}" aria-hidden="true">${escapeHtml(provider.logo || '◈')}</span>`;
    }

    function getCatalog(){
        return state.catalog.filter(p=>(state.category==='ALL'||p.category===state.category) && `${p.name} ${p.description||''}`.toLowerCase().includes(state.catalogSearch.toLowerCase()));
    }

    function renderCategories(){ 
        $('categoryTabs').innerHTML = CATEGORY.map(([id,label])=>`<button class="category-tab ${id===state.category?'active':''}" type="button" role="tab" aria-selected="${id===state.category}" data-category="${id}">${escapeHtml(label)} <span class="count">${id==='ALL'?state.catalog.length:state.catalog.filter(p=>p.category===id).length}</span></button>`).join(''); 
    }

    function accountMatchesProvider(account, provider){ 
        const channel = String(account.channel||account.type||'').toUpperCase();
        return (provider.key === 'SIP_ASTERISK' && channel === 'SIP') || channel === provider.channel || (provider.key==='FACEBOOK_MESSENGER'&&channel==='FACEBOOK'); 
    }

    function renderCatalog(){
        renderCategories();
        const items=getCatalog();
        $('catalogTotal').textContent = state.catalog.length;
        $('filteredCount').textContent = items.length;
        $('categoryHeading').textContent = categoryLabel(state.category);
        $('catalogGrid').innerHTML = items.length?items.map(p=>{
            const connected = allAccounts().some(a=>accountMatchesProvider(a,p));
            return `<article class="channel-card" style="--card-tint:${escapeHtml(p.tint||'#f5f5ff')}"><div class="card-head">${logo(p)}<div class="card-badges">${p.popular?'<span class="pill popular">✧ Popular</span>':''}${p.isNew?'<span class="pill new">New</span>':''}${!p.supported?'<span class="pill soon">Coming soon</span>':''}</div></div><h4>${escapeHtml(p.name)}</h4><p>${escapeHtml(p.description)}</p><div class="card-footer"><span class="card-type">${escapeHtml(categoryLabel(p.category))}</span><button type="button" class="connect-btn ${connected?'connected':''}" data-connect="${escapeHtml(p.key)}" ${!p.supported?'disabled':''}>${!p.supported?'Coming soon':connected?'✓ Add another':'Connect →'}</button></div></article>`;}).join(''):'<div class="empty-state"><div class="empty-icon">⌕</div><h3>No channels found</h3><p>Try a different search or select another category.</p></div>';

    }

    function normalizeAccount(a){
        return {id:a.id, name:a.name||a.displayName||a.externalAccountId||'Unnamed account',channel:a.channel||a.type||'', status:a.status||'CONNECTED', externalAccountId:a.phoneNumberId||a.pageId||a.instagramAccountId||a.externalAccountId||'', wabaId:a.channel==='WHATSAPP'?(a.externalAccountId||''):'', phoneNumberId:a.phoneNumberId||'', createdAt:a.createdAt||null, source:'META'};
    }

    function normalizeSipConnection(a) {
        return {id:a.id, name:a.name||'Unnamed PBX', channel:'SIP', status:'CONFIGURED', externalAccountId:a.extension||a.sipDomain||'', createdAt:a.createdAt||null, source:'SIP', provider:a.provider||'GRANDSTREAM', sipDomain:a.sipDomain||'', websocketUrl:a.websocketUrl||'', extension:a.extension||'', authUsername:a.authUsername||''};
    }

    function allAccounts() { 
        return [...state.accounts, ...state.sipConnections]; 
    }

    function renderAccounts(){
        const query = state.accountSearch.toLowerCase();
        const accounts = allAccounts();
        const items = accounts.filter(a=>`${a.name} ${a.channel} ${a.externalAccountId} ${a.provider||''}`.toLowerCase().includes(query));
        $('connectedTotal').textContent=accounts.length;
        $('connectedTabCount').textContent=accounts.length;
        $('connectedGrid').innerHTML=items.length?items.map(a=>{
            const provider=state.catalog.find(p=>accountMatchesProvider(a,p));
            const status = String(a.status||'').toUpperCase();
            const active = ['ACTIVE','CONNECTED','VERIFIED','CONFIGURED'].includes(status);
            const sip = a.source === 'SIP';
            const sipRegistered = sip && a.registrationStatus === 'registered';
            const sipStatusText = sipRegistered ? `Registered · ${a.registeredExtension || ''}` : 'Saved · not registered';
            const details=sip?`<span>${escapeHtml(a.provider)} · ${escapeHtml(a.externalAccountId)}</span>`:`<span>${escapeHtml(a.externalAccountId||'Connected account')}</span>`;
            return `<article class="account-card" ${sip ? `data-sip-connection-id="${escapeHtml(a.id)}"` : ''}>
            <div class="account-top">${logo(provider||{logo:'◈'})}<div>
            <div class="account-name">${escapeHtml(a.name)}</div>
            <div class="account-provider">${escapeHtml(sip?'SIP / '+a.provider:(provider?.name||a.channel))}
            </div>
            </div>
            </div> 
            <div class="account-meta">
                ${details}
                <span
                    class="status-tag ${(sip ? !sipRegistered : !active) ? 'off' : ''}"
                    ${sip ? 'data-sip-registration-status' : ''}
                >
                    ${escapeHtml(sip ? sipStatusText : a.status)}
                </span>
            </div>
            <div class="account-footer">
            <button type="button" class="btn btn-outline" data-view-account="${escapeHtml(a.id)}" data-account-source="${a.source}">View details</button>
            ${sip?`<button type="button" class="btn btn-primary" data-open-softphone="${escapeHtml(a.id)}">Open Softphone</button><button type="button" class="btn btn-outline" data-edit-sip="${escapeHtml(a.id)}">Edit</button><button type="button" class="btn btn-outline" data-delete-sip="${escapeHtml(a.id)}">Delete</button>`:''}</div></article>`;
        }).join(''):`<div class="empty-state"><div class="empty-icon">◎</div><h3>${state.accountsLoaded?'No connected channels found':'Loading connected channels...'}</h3><p>${state.accountsLoaded?'Connect a supported channel from the catalog to see it here.':'Retrieving your organization’s connected accounts.'}</p><button class="btn btn-primary" type="button" data-show-catalog>Explore catalog →</button></div>`;
    }
 

    function ensureSoftphoneWorkspace() {
        let section = $('connectedSoftphoneWorkspace');
        if (section) return section;

        section = document.createElement('section');
        section.id = 'connectedSoftphoneWorkspace';
        section.hidden = true;

        section.style.cssText =
            'margin-top:24px;border:1px solid #e5e7eb;' +
            'border-radius:16px;overflow:hidden;background:#fff';

        section.innerHTML = `
            <div style="
                display:flex;
                align-items:center;
                justify-content:space-between;
                gap:12px;
                padding:16px 20px;
                border-bottom:1px solid #e5e7eb;
            ">
                <strong id="connectedSoftphoneTitle">
                    Softphone
                </strong>

                <button
                    class="btn btn-outline"
                    type="button"
                    id="closeConnectedSoftphone"
                >
                    Close phone
                </button>
            </div>

            <iframe
                id="connectedSoftphoneFrame"
                title="Softphone"
                style="
                    width:100%;
                    height:900px;
                    border:0;
                    display:block;
                "
                allow="microphone;autoplay"
            ></iframe>
        `;

        $('connectedGrid').insertAdjacentElement('afterend', section); 
        const modalElement = document.createElement('div');

        modalElement.className = 'modal fade';
        modalElement.id = 'closeSoftphoneConfirmModal';
        modalElement.tabIndex = -1;

        modalElement.setAttribute('aria-hidden', 'true');
        modalElement.setAttribute(
            'aria-labelledby',
            'closeSoftphoneConfirmTitle'
        );

        modalElement.innerHTML = `
            <div class="modal-dialog modal-dialog-centered">
                <div class="modal-content border-0 rounded-4 shadow">

                    <div class="modal-header border-0 pb-0">
                        <h5
                            class="modal-title fw-bold"
                            id="closeSoftphoneConfirmTitle"
                        >
                            <i class="bi bi-telephone-x text-danger me-2"></i>
                            Close Softphone?
                        </h5>

                        <button
                            type="button"
                            class="btn-close"
                            data-bs-dismiss="modal"
                            aria-label="Close"
                        ></button>
                    </div>

                    <div class="modal-body py-4">
                        <p class="mb-2">
                            Are you sure you want to close the Softphone?
                        </p>

                        <div class="alert alert-warning mb-0">
                            <i class="bi bi-exclamation-triangle me-2"></i>
                            Any active call will be disconnected,
                            and your SIP extension will be unregistered
                            from this browser.
                        </div>
                    </div>

                    <div class="modal-footer border-0 pt-0">
                        <button
                            type="button"
                            class="btn btn-light rounded-3 px-4"
                            data-bs-dismiss="modal"
                        >
                            Cancel
                        </button>

                        <button
                            type="button"
                            class="btn btn-danger rounded-3 px-4"
                            id="confirmCloseSoftphone"
                        >
                            <i class="bi bi-power me-1"></i>
                            Close Softphone
                        </button>
                    </div>

                </div>
            </div>
        `;

        document.body.appendChild(modalElement);

        const closeButton = section.querySelector(
            '#closeConnectedSoftphone'
        );

        const confirmButton = modalElement.querySelector(
            '#confirmCloseSoftphone'
        );

        if (!window.bootstrap?.Modal) {
            console.error(
                '[Channels] Bootstrap Modal is unavailable. ' +
                'Load bootstrap.bundle.min.js before channels.js.'
            );

            closeButton.disabled = true;
            return section;
        }

        const confirmationModal = new bootstrap.Modal(modalElement, {
            backdrop: 'static',
            keyboard: false
        });
 
        closeButton.addEventListener('click', () => {confirmationModal.show();});
        confirmButton.addEventListener('click', () => {
            const frame = section.querySelector(
                '#connectedSoftphoneFrame'
            );

            if (frame) {
                frame.removeAttribute('src');
            }

            section.hidden = true;
 
            const currentConnectionId = new URLSearchParams(
                new URL(frame?.src || window.location.href).search
            ).get('connectionId');

            if (currentConnectionId) {
                const connection = state.sipConnections.find(
                    item => String(item.id) === String(currentConnectionId)
                );

                if (connection) {
                    connection.registrationStatus = 'disconnected';
                    connection.registeredExtension = null;
                }
            }

            renderAccounts();

            confirmationModal.hide();
        });

        return section;
    }

    function confirmSwitchSoftphone(accountName) {
    return new Promise((resolve) => {
        if (!window.bootstrap?.Modal) {
            notify('error', 'Bootstrap Modal is unavailable.');
            resolve(false);
            return;
        }

        let modalElement = document.getElementById(
            'switchSoftphoneConfirmModal'
        );

        if (!modalElement) {
            modalElement = document.createElement('div');
            modalElement.id = 'switchSoftphoneConfirmModal';
            modalElement.className = 'modal fade';
            modalElement.tabIndex = -1;

            modalElement.setAttribute('aria-hidden', 'true');
            modalElement.setAttribute(
                'aria-labelledby',
                'switchSoftphoneConfirmTitle'
            );

            modalElement.innerHTML = `
                <div class="modal-dialog modal-dialog-centered">
                    <div class="modal-content border-0 rounded-4 shadow">

                        <div class="modal-header border-0 pb-0">
                            <h5
                                class="modal-title fw-bold"
                                id="switchSoftphoneConfirmTitle"
                            >
                                <i class="bi bi-arrow-left-right text-warning me-2"></i>
                                Switch PBX Connection?
                            </h5>

                            <button
                                type="button"
                                class="btn-close"
                                data-bs-dismiss="modal"
                                aria-label="Close"
                            ></button>
                        </div>

                        <div class="modal-body py-4">
                            <p class="mb-2">
                                You are about to switch to:
                            </p>

                            <div class="fw-bold mb-3" id="switchSoftphoneTarget"></div>

                            <div class="alert alert-warning mb-0">
                                <i class="bi bi-exclamation-triangle me-2"></i>
                                Switching PBX will disconnect the current
                                Softphone session and any active call.
                            </div>
                        </div>

                        <div class="modal-footer border-0 pt-0">
                            <button
                                type="button"
                                class="btn btn-light rounded-3 px-4"
                                data-bs-dismiss="modal"
                            >
                                Cancel
                            </button>

                            <button
                                type="button"
                                class="btn btn-warning rounded-3 px-4"
                                id="confirmSwitchSoftphone"
                            >
                                <i class="bi bi-arrow-left-right me-1"></i>
                                Switch PBX
                            </button>
                        </div>

                    </div>
                </div>
            `;

            document.body.appendChild(modalElement);
        }

        modalElement.querySelector(
            '#switchSoftphoneTarget'
        ).textContent = accountName;

        const modal = bootstrap.Modal.getOrCreateInstance(
            modalElement,
            {
                backdrop: 'static',
                keyboard: false
            }
        );

        const confirmButton = modalElement.querySelector(
            '#confirmSwitchSoftphone'
        );

        let confirmed = false;

        const handleConfirm = () => {
            confirmed = true;
            modal.hide();
        };

        const handleHidden = () => {
            confirmButton.removeEventListener(
                'click',
                handleConfirm
            );

            resolve(confirmed);
        };

        confirmButton.addEventListener(
            'click',
            handleConfirm,
            { once: true }
        );

        modalElement.addEventListener(
            'hidden.bs.modal',
            handleHidden,
            { once: true }
        );

        modal.show();
    });
}

async function openConnectedSoftphone(id) {
    const account = state.sipConnections.find(
        a => String(a.id) === String(id)
    );

    if (!account) {
        notify(
            'error',
            'SIP connection not found. Refresh the list.'
        );
        return;
    }

    const section = ensureSoftphoneWorkspace();

    const frame = section.querySelector(
        '#connectedSoftphoneFrame'
    );

    const nextUrl =
        '/admin/softphone.html?connectionId=' +
        encodeURIComponent(account.id);

    const currentUrl = frame.getAttribute('src');

    // Switching connections requires confirmation.
    if (currentUrl && currentUrl !== nextUrl) {
        const confirmed = await confirmSwitchSoftphone(
            account.name
        );

        if (!confirmed) {
            return;
        }

        // Clear previous connection's local registration state.
        const previousConnectionId = new URL(
            currentUrl,
            window.location.origin
        ).searchParams.get('connectionId');

        if (previousConnectionId) {
            const previous = state.sipConnections.find(
                a => String(a.id) === String(previousConnectionId)
            );

            if (previous) {
                previous.registrationStatus = 'disconnected';
                previous.registeredExtension = null;
            }
        }

        renderAccounts();
    }

    $('connectedSoftphoneTitle').textContent =
        'Softphone · ' + account.name;

    // Replacing the iframe URL unloads the previous SIP session.
    if (currentUrl !== nextUrl) {
        frame.setAttribute('src', nextUrl);
    }

    section.hidden = false;

    section.scrollIntoView({
        behavior: 'smooth',
        block: 'start'
    });
}

    function showPanel(id){
        for(const panel of ['catalogPanel','connectedPanel']){
            $(panel).hidden=panel!==id;
        }
        for(const tab of document.querySelectorAll('.workspace-tab')){
            const active=tab.dataset.panel===id;
            tab.classList.toggle('active',active);
            tab.setAttribute('aria-selected',String(active));
        }
        if(id==='connectedPanel'&&!state.accountsLoaded)void loadAccounts();

    }

    const META_CHANNEL_BY_KEY = Object.freeze({
        WHATSAPP_CLOUD: 'WHATSAPP',
        FACEBOOK_MESSENGER: 'FACEBOOK',
        INSTAGRAM: 'INSTAGRAM'
    });

    const META_FIELDS_BY_CHANNEL = Object.freeze({
        WHATSAPP: ['name', 'externalAccountId', 'phoneNumberId', 'accessToken'],
        FACEBOOK: ['name', 'pageId', 'accessToken'],
        INSTAGRAM: ['name', 'instagramAccountId', 'accessToken']
    });

    function normalizeProvider(provider) {
        const config = provider.configSchema && typeof provider.configSchema === 'object' && !Array.isArray(provider.configSchema) ? provider.configSchema : {};
        const channel = String(config.channel || provider.channel || META_CHANNEL_BY_KEY[provider.key] || '').toUpperCase();
        const rawFields = Array.isArray(config.fields) ? config.fields : Array.isArray(provider.fields) ? provider.fields : [];
        const fields = rawFields.map(field => typeof field === 'string' ? field : field?.name).filter(field => typeof field === 'string' && /^[a-zA-Z][a-zA-Z0-9]*$/.test(field));
        const isMeta = Object.prototype.hasOwnProperty.call(META_FIELDS_BY_CHANNEL, channel);
        return {
            ...provider,
            channel,
            fields: isMeta ? META_FIELDS_BY_CHANNEL[channel] : fields,
            logo: config.logo || provider.logo || '◈',
            tint: config.tint || provider.tint || '#f0efff',
            supported: provider.isSupported === true && (isMeta || provider.key === 'SIP_ASTERISK'),
            popular: provider.isPopular === true,
            isNew: provider.isNew === true
        };
    }

    async function loadCatalog() {
        state.catalogLoaded = false;
        try {
            const result = await api(API.catalog);
            if (!Array.isArray(result?.data) && !Array.isArray(result?.data?.items) && !Array.isArray(result?.items)) {
                throw new Error('Invalid channel catalog response');
            }
            const providers = Array.isArray(result.data) ? result.data : Array.isArray(result.data?.items) ? result.data.items : result.items;
            state.catalog = providers.filter(provider => provider.isEnabled === true).map(normalizeProvider);
            state.catalogLoaded = true;
        } catch (error) {
            state.catalog = [];
            notifyRequestError(error, 'Could not load channel catalog');
            console.error('[Channels] Catalog error:', error);
        }
        renderCatalog();
    }

    async function loadAccounts({ toastOnSuccess = false } = {}) {
        const refreshButton = $('refreshChannels');
        refreshButton.disabled = true;
        $('accountsNotice').hidden = true;
        try {
            const results = await Promise.allSettled([
                api(API.accounts, { showErrors: false }),
                api(API.sip, { showErrors: false })
            ]);

            const errors = [];
            if (results[0].status === 'fulfilled') {
                state.accounts = asArray(results[0].value).map(normalizeAccount);
            } else {
                errors.push(`Meta: ${results[0].reason.message}`);
            }

            if (results[1].status === 'fulfilled') {
                state.sipConnections = asArray(results[1].value).map(normalizeSipConnection);
            } else {
                errors.push(`SIP: ${results[1].reason.message}`);
            }

            state.accountsLoaded = true;
            renderAccounts();
            renderCatalog();

            if (errors.length > 0) {
                $('accountsNotice').hidden = false;
                $('accountsNotice').textContent = 'Some connected channels could not be loaded: ' +errors.join('; ');
                if (toastOnSuccess) {
                    notify('error', errors.join('; '));
                }
            } else if (toastOnSuccess) {
                notify('success', 'Channels refreshed successfully');
            }

        } catch (error) {
            notifyRequestError(error, 'Could not refresh channels');
        } finally {
            refreshButton.disabled = false;
        }
    }

    function openModal(key) {
        const provider = state.catalog.find(p => p.key === key);
        if (!provider || !provider.supported) return;
        state.provider = provider;
        state.editingSipId = null;
        $('confirmConnect').hidden = false;
        $('confirmConnect').textContent = 'Continue →';
        $('modalLogo').innerHTML = logo(provider);
        $('modalTitle').textContent = `Connect ${provider.name}`;
        $('modalDescription').textContent = 'Configure this channel for your organization.';
        if (provider.key === 'SIP_ASTERISK') {
            $('modalBody').innerHTML = `
              <div class="info-box">Configure your Grandstream UCM or Asterisk PBX. Use a secure WSS endpoint for browser calling. The PBX connection will belong to your organization.</div>
              <label for="field-name">Connection name *</label>
              <input id="field-name" type="text" maxlength="100" required placeholder="Office PBX">
              <label for="field-provider">PBX provider *</label>
              <select id="field-provider" required><option value="GRANDSTREAM">Grandstream UCM</option><option value="ASTERISK">Asterisk</option></select>
              <label for="field-sipDomain">SIP domain / PBX host *</label>
              <input id="field-sipDomain" type="text" required placeholder="pbx.example.com">
              <label for="field-websocketUrl">SIP WebSocket (WSS) URL *</label>
              <input id="field-websocketUrl" type="url" required placeholder="wss\://pbx.example.com:8089/ws">
              <label for="field-extension">Agent SIP extension (optional)</label>
              <input id="field-extension" type="text" autocomplete="off" placeholder="1001">
              <label for="field-authUsername">SIP auth username (optional)</label>
              <input id="field-authUsername" type="text" autocomplete="off" placeholder="1001">
              <label for="field-sipPassword">SIP password (optional)</label>
              <input id="field-sipPassword" type="password" autocomplete="new-password" placeholder="Extension secret">
              <p class="helper">Do not enter PBX admin credentials. Use extension credentials only. Saving requires a SIP connection backend endpoint.</p>`;
        } else {
            const labels = {name:'Connection name',externalAccountId:'WhatsApp Business Account ID (WABA ID)',phoneNumberId:'WhatsApp Phone Number ID',pageId:'Facebook Page ID',instagramAccountId:'Instagram Account ID',accessToken:'Provider access token'};
            const fields = provider.fields || [];
            $('modalBody').innerHTML = `<div class="info-box">Required connection fields are validated by the backend. Credentials are never displayed in the channel catalog.</div>${provider.channel === 'WHATSAPP' ? '<p class="helper">Find both IDs in Meta Developers → Your App → WhatsApp → API Setup. WABA ID is not the App ID or Phone Number ID.</p>' : ''}${fields.map(field => `<label for="field-${field}">${labels[field]||field}</label><input id="field-${field}" name="${field}" ${field==='accessToken'?'type="password" autocomplete="off"':'type="text"'} required placeholder="${escapeHtml(labels[field]||field)}">`).join('')}<p class="helper">You must have the necessary Meta permissions. Provider credentials should be encrypted at rest on your server.</p>`;
        }
        $('connectionModal').hidden = false;
        document.body.style.overflow = 'hidden';
        setTimeout(() => $('field-name')?.focus(), 0);
    }

    function closeModal(){
        $('connectionModal').hidden=true;document.body.style.overflow='';
        state.provider=null;state.editingSipId=null;
    }

     
    async function submitConnection() {
        const provider = state.provider;
        if (!provider) return;

        const button = $('confirmConnect');
        if (!button || button.disabled) return;

        const read = key => ($(`field-${key}`)?.value || '').trim(); 
        if (provider.key === 'SIP_ASTERISK') {
            const editing = Boolean(state.editingSipId);
            const connectionId = state.editingSipId;
            const data = {
                name: read('name'),
                provider: read('provider'),
                sipDomain: read('sipDomain'),
                websocketUrl: read('websocketUrl'),
                extension: read('extension') || undefined,
                authUsername: read('authUsername') || undefined
            };
 
            const sipPassword = read('sipPassword');
            if (sipPassword) {
                data.sipPassword = sipPassword;
            }

            const requiredFields = {
                name: 'Connection name',
                provider: 'PBX provider',
                sipDomain: 'SIP domain / PBX host',
                websocketUrl: 'SIP WebSocket URL'
            };

            for (const [key, label] of Object.entries(requiredFields)) {
                if (!data[key]) {
                    notify('error', `Please enter ${label}`);
                    $(`field-${key}`)?.focus();
                    return;
                }
            }

            if (!['GRANDSTREAM', 'ASTERISK'].includes(data.provider)) {
                notify('error', 'Invalid PBX provider');
                $('field-provider')?.focus();
                return;
            }
            try {
                const url = new URL(data.websocketUrl);
                if (
                    url.protocol !== 'wss:' ||
                    !url.hostname ||
                    url.username ||
                    url.password ||
                    url.hash
                ) {
                    throw new Error('Invalid WSS URL');
                }
            } catch {
                notify('error', 'Please enter a valid wss:// WebSocket URL');
                $('field-websocketUrl')?.focus();
                return;
            }

            button.disabled = true;
            button.textContent = editing ? 'Updating...' : 'Saving...';

            let saved = false;
            try {
                const endpoint = editing ? `${API.sip}/${encodeURIComponent(connectionId)}` : API.sip;
                await api(endpoint, {
                    method: editing ? 'PATCH' : 'POST',
                    body: JSON.stringify(data)
                });
                saved = true;
            } catch (error) {
                console.error('[Channels] SIP save failed:',error?.message || error);
                notifyRequestError(error, editing ? 'Could not update SIP connection' : 'Could not save SIP connection');
            } finally {
                button.disabled = false;
                if (!saved) {
                    button.textContent = editing ? 'Save changes' : 'Continue →';
                }
            }

            if (!saved) return;
            closeModal();
            notify('success',editing ? 'SIP connection updated successfully' : 'SIP connection saved successfully'); 
            try {
                await loadAccounts();
                showPanel('connectedPanel');
            } catch (error) {
                console.error('[Channels] SIP refresh failed:',error?.message || error);
                notifyRequestError(error,'SIP connection saved, but the list could not be refreshed');
                showPanel('connectedPanel');
            }
            return;
        }
 
        const channel = String(provider.channel || '').trim().toUpperCase();
        const allowedChannels = [
            'WHATSAPP',
            'FACEBOOK',
            'INSTAGRAM'
        ];

        if (!allowedChannels.includes(channel)) {
            notify('error', `Unsupported channel: ${channel}`);
            return;
        }

        const data = { channel };
        for (const key of provider.fields || []) {
            const input = $(`field-${key}`);
            const value = input?.value.trim() || '';
            if (!value) {
                input?.focus();
                notify('error', `Please enter ${key}`);
                return;
            }
            data[key] = value;
        }

        if (channel === 'WHATSAPP') {
            for (const key of ['externalAccountId', 'phoneNumberId']) {
                if (!/^\d+$/.test(data[key] || '')) {
                    notify('error', key === 'externalAccountId' ? 'Enter a numeric WhatsApp Business Account ID (WABA ID)' : 'Enter a numeric WhatsApp Phone Number ID');
                    $(`field-${key}`)?.focus();
                    return;
                }
            }
            if (data.externalAccountId === data.phoneNumberId) {
                notify('error', 'WABA ID and Phone Number ID must be different');
                $('field-externalAccountId')?.focus();
                return;
            }
        }

        button.disabled = true;
        button.textContent = 'Connecting...';
        let connected = false;
        try {
            await api(API.accounts, {
                method: 'POST',
                body: JSON.stringify(data)
            });
            connected = true;
        } catch (error) {
            console.error('[Channels] Meta connection failed:',error?.message || error);
            notifyRequestError(error,`Could not connect ${provider.name}`);
        } finally {
            button.disabled = false;
            if (!connected) {
                button.textContent = 'Continue →';
            }
        }

        if (!connected) return;
        closeModal();
        notify('success',`${provider.name} connected successfully`);
        try {
            await loadAccounts();
            showPanel('connectedPanel');
        } catch (error) {
            console.error('[Channels] Meta refresh failed:',error?.message || error);
            notifyRequestError(error,'Channel connected, but the list could not be refreshed');
            showPanel('connectedPanel');
        }
    }
    

    function showAccountDetails(id, source) {
        const account = allAccounts().find(a=>String(a.id)===String(id) && a.source===source);
        if(!account)return;
        state.provider=null;
        $('modalLogo').textContent='◈';
        $('modalTitle').textContent=account.name;
        $('modalDescription').textContent=account.source==='SIP'?'Saved SIP PBX configuration':'Connected account information';
        $('modalBody').innerHTML=account.source==='SIP'
            ? `<div class="info-box"><strong>Provider:</strong> ${escapeHtml(account.provider)}<br><strong>Host:</strong> ${escapeHtml(account.sipDomain)}<br><strong>WebSocket:</strong> ${escapeHtml(account.websocketUrl)}<br><strong>Extension:</strong> ${escapeHtml(account.extension||'Not set')}<br><strong>Auth username:</strong> ${escapeHtml(account.authUsername||'Not set')}<br><strong>State:</strong> Saved, SIP registration not verified<br><strong>ID:</strong> ${escapeHtml(account.id)}</div><p>SIP credentials are never displayed.</p>`
            : `<div class="info-box"><strong>Provider:</strong> ${escapeHtml(account.channel)}<br><strong>Status:</strong> ${escapeHtml(account.status)}<br>${account.channel==='WHATSAPP'?`<strong>WABA ID:</strong> ${escapeHtml(account.wabaId||'Not configured')}<br><strong>Phone Number ID:</strong> ${escapeHtml(account.phoneNumberId||'Not configured')}`:`<strong>External ID:</strong> ${escapeHtml(account.externalAccountId||'Not provided')}`}<br><strong>Account ID:</strong> ${escapeHtml(account.id)}</div><p>Manage advanced settings through your existing provider management endpoints.</p>`;
        $('confirmConnect').hidden=true;
        $('connectionModal').hidden=false;
        document.body.style.overflow='hidden';
    }

    function editSipConnection(id) {
        const account=state.sipConnections.find(a=>String(a.id)===String(id));
        if(!account)return;
        openModal('SIP_ASTERISK');
        if(!state.provider)return;
        state.editingSipId=id;
        $('modalTitle').textContent='Edit '+account.name;
        $('modalDescription').textContent='Update PBX settings. Leave the password blank to keep the existing secret.';
        for(const field of ['name','provider','sipDomain','websocketUrl','extension','authUsername']) {
            const input=$(`field-${field}`);
            if(input)input.value=account[field]||'';
        }
        $('confirmConnect').textContent='Save changes';
    }

    function confirmDeleteSipConnection(accountName) {
    return new Promise(resolve => {
        if (!window.bootstrap?.Modal) {
            notify('error', 'Bootstrap Modal is unavailable.');
            resolve(false);
            return;
        }

        let modalElement = document.getElementById(
            'deleteSipConfirmModal'
        );

        if (!modalElement) {
            modalElement = document.createElement('div');
            modalElement.id = 'deleteSipConfirmModal';
            modalElement.className = 'modal fade';
            modalElement.tabIndex = -1;

            modalElement.setAttribute('aria-hidden', 'true');
            modalElement.setAttribute(
                'aria-labelledby',
                'deleteSipConfirmTitle'
            );

            modalElement.innerHTML = `
                <div class="modal-dialog modal-dialog-centered">
                    <div class="modal-content border-0 rounded-4 shadow">

                        <div class="modal-header border-0 pb-0">
                            <h5
                                class="modal-title fw-bold"
                                id="deleteSipConfirmTitle"
                            >
                                <i class="bi bi-trash3 text-danger me-2"></i>
                                Delete SIP Connection?
                            </h5>

                            <button
                                type="button"
                                class="btn-close"
                                data-bs-dismiss="modal"
                                aria-label="Close"
                            ></button>
                        </div>

                        <div class="modal-body py-4">
                            <p class="mb-2">
                                Are you sure you want to delete:
                            </p>

                            <div
                                class="fw-bold mb-3"
                                id="deleteSipAccountName"
                            ></div>

                            <div class="alert alert-danger mb-0">
                                <i class="bi bi-exclamation-triangle me-2"></i>
                                This action cannot be undone.
                                The saved PBX connection will be removed
                                from Tiara.
                            </div>
                        </div>

                        <div class="modal-footer border-0 pt-0">
                            <button
                                type="button"
                                class="btn btn-light rounded-3 px-4"
                                data-bs-dismiss="modal"
                            >
                                Cancel
                            </button>

                            <button
                                type="button"
                                class="btn btn-danger rounded-3 px-4"
                                id="confirmDeleteSipButton"
                            >
                                <i class="bi bi-trash3 me-1"></i>
                                Delete Connection
                            </button>
                        </div>

                    </div>
                </div>
            `;

            document.body.appendChild(modalElement);
        }

        modalElement.querySelector('#deleteSipAccountName').textContent = accountName;
        const modal = bootstrap.Modal.getOrCreateInstance(
            modalElement,
            {
                backdrop: 'static',
                keyboard: false
            }
        );

        const confirmButton = modalElement.querySelector('#confirmDeleteSipButton');
        let confirmed = false;
        const handleConfirm = () => {
            confirmed = true;
            confirmButton.disabled = true;
            modal.hide();
        };

        const handleHidden = () => {
            confirmButton.removeEventListener('click', handleConfirm);
            confirmButton.disabled = false;
            resolve(confirmed);
        };
        confirmButton.addEventListener('click',handleConfirm);
        modalElement.addEventListener('hidden.bs.modal',handleHidden,{ once: true });
        modal.show();
    });
}

async function deleteSipConnection(id) {
    const account = state.sipConnections.find(a => String(a.id) === String(id));
    if (!account) {
        notify('error', 'SIP connection not found.');
        return;
    }

    const confirmed = await confirmDeleteSipConnection(account.name);
    if (!confirmed) return;

    try {
        await api(
            `${API.sip}/${encodeURIComponent(id)}`,
            {
                method: 'DELETE'
            }
        );
 
        const section = $('connectedSoftphoneWorkspace');
        const frame = section?.querySelector(
            '#connectedSoftphoneFrame'
        );

        if (frame) {
            const currentUrl = frame.getAttribute('src');
            if (currentUrl) {
                const currentConnectionId = new URL(currentUrl,window.location.origin).searchParams.get('connectionId');
                if (String(currentConnectionId) === String(id)) {
                    frame.removeAttribute('src');
                    section.hidden = true;
                }
            }
        }

        notify('success', 'SIP connection deleted');
        await loadAccounts();
    } catch (error) {
        notifyRequestError(error,'Could not delete SIP connection');
    }
}

    document.addEventListener('click',event=>{
        const tab=event.target.closest('.workspace-tab');
        if(tab){
            showPanel(tab.dataset.panel);
            return;
        }
        const category = event.target.closest('[data-category]');
        if(category){state.category = category.dataset.category;
            renderCatalog();
            return;
        }
            const connect = event.target.closest('[data-connect]');
            if(connect){
                openModal(connect.dataset.connect);
                return;
            }
            const account = event.target.closest('[data-view-account]');
            if(account){
                showAccountDetails(account.dataset.viewAccount,account.dataset.accountSource||'META');
                return;
            }
            const openPhone = event.target.closest('[data-open-softphone]');
        if (openPhone) { openConnectedSoftphone(openPhone.dataset.openSoftphone); return; }
        const editSip = event.target.closest('[data-edit-sip]');
            if(editSip){
                editSipConnection(editSip.dataset.editSip);
                return;
            }
            const deleteSip = event.target.closest('[data-delete-sip]');
        if(deleteSip){
            void deleteSipConnection(deleteSip.dataset.deleteSip);
            return;
        }
        if(event.target.closest('[data-show-catalog]'))showPanel('catalogPanel');
    });
    $('catalogSearch').addEventListener('input',e=>{
        state.catalogSearch=e.target.value;
        renderCatalog();
    });

    $('accountSearch').addEventListener('input',e=>{
        state.accountSearch=e.target.value;renderAccounts();
    });

    $('refreshChannels').addEventListener('click',()=>{
        void Promise.all([loadCatalog(),loadAccounts({toastOnSuccess:true})]);
    });

    
    $('closeModal').addEventListener('click',closeModal);
    $('cancelModal').addEventListener('click',closeModal);
    $('confirmConnect').addEventListener('click',submitConnection);
    $('connectionModal').addEventListener('click',e=>{
        if(e.target===$('connectionModal')) 
        closeModal();
    });

    document.addEventListener('keydown',e=>{if(e.key==='Escape' && !$('connectionModal').hidden)
        closeModal();
        if(e.key==='/'&&!['INPUT','TEXTAREA'].includes(document.activeElement?.tagName)&&$('catalogPanel').hidden===false){
            e.preventDefault();$('catalogSearch').focus();
        }
    });

    renderCatalog();
    renderAccounts();
    void loadCatalog();
    void loadAccounts();

    window.addEventListener('message', event => {
        if (event.origin !== window.location.origin) return;
        const data = event.data;
        if (data?.type !== 'BEVATEL_SIP_STATUS') return;
        console.log('[Channels SIP]', data);
        const card = document.querySelector(`[data-sip-connection-id="${CSS.escape(data.connectionId)}"]`);
        if (!card) return;
        const status = card.querySelector(
        '[data-sip-registration-status]'
        );
        if (!status) return;
        if (data.status === 'registered') {
        status.textContent = `Registered · ${data.extension}`;
        status.classList.remove('text-bg-secondary');
        status.classList.add('text-bg-success');
        } else {
        status.textContent = 'Not registered';
        status.classList.remove('text-bg-success');
        status.classList.add('text-bg-secondary');
        }
    }); 
})();
