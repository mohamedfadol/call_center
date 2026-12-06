(() => {
  'use strict';
  if (window.__bevatelGlobalPhoneLoaded) return;
  window.__bevatelGlobalPhoneLoaded = true;
  // A dashboard child only renders a proxy trigger; the shell owns SIP.
  if (window.parent !== window) {
    try {
      if (window.parent.__bevatelPersistentShell) {
        const mount = () => {
          const app = document.getElementById('app-screen');
          const header = app?.querySelector('.inbox-sidebar-header') || document.querySelector('bevatel-header, .app-page-header-actions, .header-actions, .topbar-actions, .reports-header, .page-header, .page-heading, .app-page-header, bevatel-page-header');
          if (document.getElementById('bv-global-phone-trigger')) return;
          const trigger = document.createElement('button');
          trigger.type = 'button'; trigger.id = 'bv-global-phone-trigger'; trigger.className = 'bv-phone-trigger';
          if (header?.tagName.toLowerCase() === 'bevatel-header') trigger.slot = 'softphone';
          trigger.innerHTML = '<span class="bv-phone-indicator"></span><span aria-hidden="true">☎</span><span id="bv-global-phone-label">Softphone</span>';
          trigger.addEventListener('click', () => window.parent.BevatelPersistentPhone?.toggle());
          if (header) header.appendChild(trigger);
          else { trigger.style.cssText = 'position:fixed;top:12px;right:16px;z-index:1000'; document.body.appendChild(trigger); }
          window.parent.BevatelPersistentPhone?.sync();
        };
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, {once:true}); else mount();
        return;
      }
    } catch (_) { /* standalone page */ }
  }
  const independent = document.documentElement.dataset.phoneWindow === 'true';
  if (window.__bevatelPersistentShell && document.documentElement.dataset.independentShell === 'true') return;
  const $ = id => document.getElementById(id);
  let connectionId = '';
  let currentStatus = 'DISCONNECTED';
  let currentCall = '';
  let dragging = null;
  let authenticated = false;
  let initialized = false;
  let loading = false;
  let frameReady = false;
  let manualDisconnect = false;
  let incomingNotice = null;
  function clearIncomingNotice() { incomingNotice?.close(); incomingNotice = null; }
  function alertIncoming() {
    window.BevatelDesktopPhone?.show();
    window.focus();
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try { incomingNotice = new Notification('Bevatel · Incoming call', {body:'Open your softphone to answer.', tag:'bevatel-incoming'}); incomingNotice.onclick = () => { window.focus(); $('bv-global-phone-panel').classList.remove('bv-collapsed'); clearIncomingNotice(); }; } catch (_) {}
    }
  }

  function isConversations() { 
    return Boolean($('app-screen') && $('login-screen')); 
  }

  function isAuthenticatedView() {
    if (!isConversations()) return true;
    const app = $('app-screen');
    return Boolean(app && !app.classList.contains('hidden') && getComputedStyle(app).display !== 'none');
  }

  function getHeader() { 
    const app = document.getElementById("app-screen");
    if (app) {
      return app.querySelector(".inbox-sidebar-header");
    }
  
    const sharedHeader = document.querySelector("bevatel-header");
    if (sharedHeader) {
      return sharedHeader;
    } 
    return document.querySelector(
      ".app-page-header-actions, " +
      ".header-actions, " +
      ".topbar-actions, " +
      ".reports-header, " +
      ".page-header, " +
      ".page-heading, " +
      ".app-page-header, " +
      "bevatel-page-header"
    );
  }

  function updateHeader() {
    const trigger = $('bv-global-phone-trigger');
    if (!trigger) return;
    trigger.dataset.status = currentStatus;
    trigger.dataset.call = currentCall;
    $('bv-global-phone-label').textContent = currentCall === 'INCOMING' ? 'Incoming call!' : currentCall === 'IN_CALL' ? 'On call' : currentCall === 'OUTGOING' ? 'Calling...' : currentStatus === 'REGISTERED' ? 'Phone ready' : 'Softphone';
    window.BevatelPersistentPhone?.sync();
    window.BevatelPhoneOwner?.publish(currentStatus, currentCall);
    $('bv-phone-state').textContent = currentCall === 'INCOMING' ? 'Incoming call' : currentCall === 'IN_CALL' ? 'Call connected' : currentCall === 'OUTGOING' ? 'Dialing...' : currentStatus === 'REGISTERED' ? 'Registered' : currentStatus;
  }

  function showSetup(message) {
    const setup = $('bv-phone-setup');
    if (!setup) return;
    setup.hidden = false;
    $('bv-phone-setup-message').textContent = message;
  }

  function installDragging(panel) {
    const handle = $('bv-phone-drag');
    handle.addEventListener('pointerdown', event => {
      if (event.button !== 0 || event.target.closest('button')) return;
      const rect = panel.getBoundingClientRect();
      
      dragging = {
        pointerId:event.pointerId,
        offsetX:event.clientX-rect.left,
        offsetY:event.clientY-rect.top
      };

      handle.setPointerCapture(event.pointerId);
      event.preventDefault();
    });

    handle.addEventListener('pointermove', event => {
      if (!dragging || event.pointerId !== dragging.pointerId) return;
      const maxX = Math.max(0,innerWidth-panel.offsetWidth);
      const maxY = Math.max(0,innerHeight-panel.offsetHeight);
      panel.style.left = Math.max(0,Math.min(event.clientX-dragging.offsetX,maxX))+'px';
      panel.style.top = Math.max(0,Math.min(event.clientY-dragging.offsetY,maxY))+'px';
      panel.style.right = 'auto'; panel.style.bottom = 'auto';
    });
    const stop = () => { dragging = null; };
    handle.addEventListener('pointerup',stop);
    handle.addEventListener('pointercancel',stop);
  }

  function sendPhoneAction(action) {
    const frame = $('bv-phone-frame');
    if (!frameReady || !frame?.contentWindow || !connectionId) return;
    frame.contentWindow.postMessage({
      type:'BEVATEL_PHONE_ACTION', 
      connectionId, action
    }, location.origin);
  }


  function updateControls() {
    const register = $('bv-phone-register');
    const disconnect = $('bv-phone-disconnect');
    if (!register || !disconnect) return;
    const active = Boolean(currentCall);
    const online = currentStatus === 'REGISTERED' || active;
    register.disabled = !frameReady || online || currentStatus === 'CONNECTING' || currentStatus === 'REGISTERING';
    disconnect.disabled = !frameReady || (!online && currentStatus !== 'ERROR');
    register.hidden = online;
    disconnect.hidden = !online;
  }

  function showIndependentPhone() {
    if (!independent || !window.BevatelPhoneOwner?.authorized()) return;
    const panel = $('bv-global-phone-panel');
    if (!panel) return;
    panel.hidden = false; panel.classList.remove('bv-collapsed');
    $('bv-phone-hide').textContent = '×';
    window.BevatelDesktopPhone?.show();
    window.focus();
    if (!currentCall && ['DISCONNECTED','ERROR','UNREGISTERED'].includes(currentStatus)) {
      if (frameReady && connectionId) { manualDisconnect = false; sendPhoneAction('REGISTER'); }
      else if (!loading && !connectionId) void loadAssignment();
    }
  }

  function createUI() {
    if (initialized) return;
    initialized = true;
    const trigger = document.createElement('button');
    trigger.type='button';trigger.id='bv-global-phone-trigger';
    trigger.className='bv-phone-trigger';
    trigger.dataset.status='DISCONNECTED';
    trigger.innerHTML='<span class="bv-phone-indicator"></span><span aria-hidden="true">☎</span><span id="bv-global-phone-label">Softphone</span>';
    trigger.setAttribute('aria-label','Show or hide Softphone');
    const header = getHeader();
    if (header) {
      if (header.tagName.toLowerCase() === "bevatel-header") {
        trigger.setAttribute("slot", "softphone");
      }

      header.appendChild(trigger);
    }
    else { 
      trigger.style.cssText='position:fixed;top:12px;right:16px;z-index:2147483000';document.body.appendChild(trigger); 
    }
    const panel = document.createElement('section');
    panel.id = 'bv-global-phone-panel';panel.className='bv-phone-panel';panel.hidden=true;
    panel.setAttribute('role','region');
    panel.setAttribute('aria-label','Softphone');
    panel.innerHTML = `<div class="bv-phone-panel-header" id="bv-phone-drag"><div class="bv-phone-heading"><span aria-hidden="true">☎</span><div><strong>Softphone</strong><small id="bv-phone-state">Disconnected</small></div></div><div class="bv-phone-panel-actions"><button type="button" id="bv-phone-register" class="bv-phone-action bv-phone-register" title="Register extension">Register</button><button type="button" id="bv-phone-disconnect" class="bv-phone-action bv-phone-disconnect" title="Disconnect extension" hidden>Disconnect</button><button type="button" id="bv-phone-hide" class="bv-phone-icon-button" title="Hide phone" aria-label="Hide phone">−</button></div></div><div class="bv-phone-setup" id="bv-phone-setup"><span id="bv-phone-setup-message">Finding your assigned extension...</span></div><iframe id="bv-phone-frame" class="bv-phone-frame" title="Tiara Calling Controls" allow="microphone; autoplay"></iframe>`;
    document.body.appendChild(panel);

    trigger.addEventListener('click',()=>{
      panel.hidden=!panel.hidden;
    });

    $('bv-phone-hide').addEventListener('click',()=>{
      if (independent && window.BevatelDesktopPhone) { window.BevatelDesktopPhone.hide(); return; }
      if (independent) { if (panel.classList.contains('bv-collapsed')) showIndependentPhone(); else { panel.classList.add('bv-collapsed'); $('bv-phone-hide').textContent = '+'; } } else panel.hidden=true;
    });
    
    $('bv-phone-register').addEventListener('click', () => {
      manualDisconnect = false;
      currentStatus = 'CONNECTING'; 
      updateHeader(); 
      updateControls();
      sendPhoneAction('REGISTER');
    });

    $('bv-phone-disconnect').addEventListener('click', () => {
      if (currentCall && !confirm('Disconnect and end the current call?')) return;
      manualDisconnect = true;
      sendPhoneAction('DISCONNECT');
    });

    if (independent) {
      panel.hidden = false; trigger.hidden = true;
      window.BevatelShowPhone = showIndependentPhone;
      $('bv-phone-hide').textContent = '×';
      $('bv-phone-hide').title = 'Collapse without disconnecting';
      const settings = document.createElement('details'); settings.className = 'bv-window-settings';
      settings.innerHTML = '<summary>Phone settings</summary><div class="bv-settings-actions"></div>';
      panel.insertBefore(settings, $('bv-phone-setup'));
      const actions = settings.querySelector('.bv-settings-actions');
      actions.append($('bv-phone-register'), $('bv-phone-disconnect'));
      const enable = document.createElement('button'); enable.type = 'button'; enable.textContent = 'Enable desktop alerts';
      enable.addEventListener('click', async () => { if (typeof Notification === 'undefined') { enable.textContent = 'Alerts unavailable'; return; } try { enable.textContent = (await Notification.requestPermission()) === 'granted' ? 'Alerts enabled' : 'Alerts not allowed'; } catch (_) { enable.textContent = 'Alerts unavailable'; } });
      actions.append(enable);
    }
    else installDragging(panel);
  }

  function loadPhone() {
    if (!connectionId) return;
    const frame = $('bv-phone-frame');
    const url = '/admin/softphone.html?compact=1&ui=10.3&connectionId='+encodeURIComponent(connectionId);
    if(frame.getAttribute('src') !== url) { 
      frameReady = false;
      frame.setAttribute('src',url); 
    }
    currentStatus = 'CONNECTING';
    updateHeader();
    updateControls();
  }

  function getConnectionList(response) {
    const payload = response?.data;
    if(Array.isArray(payload))return payload;
    for(const candidate of [payload?.connections,payload?.items,payload?.results,payload?.data])if(Array.isArray(candidate))return candidate;
    return [];
  }

  async function loadAssignment() {
    if (loading || !isAuthenticatedView()) return;
    loading=true;
    showSetup('Finding your assigned extension...');
    try {
      if(typeof window.apiRequest!=='function')throw new Error('Shared API client unavailable');
      const response = await window.apiRequest('/api/sip/connections',{auth:true,showErrors:false,redirectOnUnauthorized:false});
      const connections = getConnectionList(response);
      if(!connections.length){
        showSetup('No PBX connections are available. Contact your administrator.');
        return;
      } 
      const assignments = [];
      for(const item of connections){
        if(!item?.id)continue;
        try {
          const result = await window.apiRequest('/api/sip/agent/me?connectionId='+encodeURIComponent(item.id),{auth:true,showErrors:false,redirectOnUnauthorized:false});
          const data = result?.data;
          if(data?.extension && data?.websocketUrl && data?.authorizationPassword) assignments.push({id:String(item.id),extension:String(data.extension)});
        }catch(error){
          const message=String(error?.message||error);
          if(/unauthorized|401|session expired/i.test(message))throw error; 
        }
      }

      if(!assignments.length){
        showSetup('No SIP extension assigned. Your Tiara account is ready to use.');
        return;
      }

      if(assignments.length>1){
        showSetup('Multiple SIP assignments found. Ask your administrator to set one default extension.');
        return;
      }

      if (independent && !window.BevatelPhoneOwner?.authorized()) return;
      connectionId=assignments[0].id;
      $('bv-phone-setup').hidden = true;
      loadPhone(); 

    }catch(error){
      showSetup('Could not load SIP assignment: '+String(error?.message||error));
    } 
    finally{loading=false;}
  }

  function handlePhoneMessage(event) {
    if(event.origin!==location.origin) return;
    const frame=$('bv-phone-frame');
    if(!frame || event.source !== frame.contentWindow) return;
    const data = event.data;
    if(!data || data.connectionId!==connectionId) return;
    if (data.type === 'BEVATEL_PHONE_READY') {
      frameReady = true; updateControls(); return;
    }

    if(data.type==='BEVATEL_SIP_STATUS'){
      currentStatus = data.status === 'registered' ? 'REGISTERED' : 'DISCONNECTED';
      updateHeader();
      updateControls();
      return;
    }

    if(data.type !== 'BEVATEL_SOFTPHONE_STATE') return;
    const status = String(data.status||'').toUpperCase();
    const wasIncoming = currentCall === 'INCOMING';
    currentCall = ['INCOMING','OUTGOING','IN_CALL'].includes(status)?status:'';
    currentStatus = currentCall?'REGISTERED':status;
    updateHeader();
    updateControls();
    if(status === 'INCOMING') {
      const panel = $('bv-global-phone-panel'); panel.hidden = false;
      if (independent) { panel.classList.remove('bv-collapsed'); $('bv-phone-hide').textContent = '×'; if (!wasIncoming) alertIncoming(); }
    } else if (independent && wasIncoming) clearIncomingNotice();
  }

  function init() {
    if(isConversations() && !isAuthenticatedView()){
      const app=$('app-screen');
      const observer=new MutationObserver(()=>{
        if(isAuthenticatedView()) {
          observer.disconnect();
          init();
        }
      });
      observer.observe(app,{attributes:true,attributeFilter:['class','style']});
      return;  
    }

    if (window.__bevatelPersistentShell && !localStorage.getItem('bevatel_token')) return;
    if (independent && !window.BevatelPhoneOwner?.authorized()) return;
    createUI();
    if(!authenticated){
      authenticated=true;window.addEventListener('message',handlePhoneMessage);
    }
     
    void loadAssignment();
  }
  if (independent) window.BevatelPhoneOwner?.start(init);
  else if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();
