(function () {
    'use strict';
    if (window.__BEVATEL_CHAT_LOADED__) {
        return;
    }
    window.__BEVATEL_CHAT_LOADED__ = true;
    const script = document.currentScript;
    if (!script) {
        console.error('Bevatel Chat: script element not found');
        return;
    }

    const widgetId = script.getAttribute('data-widget-id');
    if (!widgetId) {
        console.error('Bevatel Chat: data-widget-id is required');
        return;
    }
    const scriptUrl = new URL(script.src);
    const baseUrl = scriptUrl.origin;
    const style = document.createElement('style');
    style.textContent = `
        #bevatel-chat-launcher {
            position: fixed;
            right: 24px;
            bottom: 24px;
            width: 58px;
            height: 58px;
            border: 0;
            border-radius: 50%;
            background: #2563eb;
            color: #fff;
            font-size: 26px;
            cursor: pointer;
            z-index: 2147483646;
            box-shadow: 0 8px 30px rgba(0,0,0,.18);
        }
        #bevatel-chat-frame {
            position: fixed;
            right: 24px;
            bottom: 94px;
            width: 380px;
            height: 560px;
            max-width: calc(100vw - 32px);
            max-height: calc(100vh - 120px);
            border: 0;
            border-radius: 16px;
            background: #fff;
            box-shadow: 0 16px 50px rgba(0,0,0,.22);
            z-index: 2147483647;
            display: none;
        }
        #bevatel-chat-frame.open {
            display: block;
        }
        @media (max-width: 520px) {
            #bevatel-chat-frame {
                right: 8px;
                bottom: 80px;
                width: calc(100vw - 16px);
                height: calc(100vh - 96px);
                max-width: none;
                max-height: none;
            }
            #bevatel-chat-launcher {
                right: 16px;
                bottom: 16px;
            }
        }
    `;
    document.head.appendChild(style);
    const iframe = document.createElement('iframe');
    iframe.id = 'bevatel-chat-frame';
    iframe.title = 'Customer Support Chat';
    iframe.src = `${baseUrl}/widget/widget.html?widget=${encodeURIComponent(widgetId)}`;
    iframe.setAttribute('allow','clipboard-write');
    const launcher = document.createElement('button');
    launcher.id = 'bevatel-chat-launcher';
    launcher.type = 'button';
    launcher.setAttribute('aria-label','Open support chat');
    launcher.innerHTML = '💬';
    let open = false;

    function setOpen(value) {
        open = value;
        iframe.classList.toggle('open',open);
        launcher.innerHTML =  open ? '×' : '💬';
        launcher.setAttribute('aria-label', open ? 'Close support chat' : 'Open support chat');
    }

    launcher.addEventListener('click',function () {setOpen(!open);});
    document.body.appendChild(iframe);
    document.body.appendChild(launcher);
})();