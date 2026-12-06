import { SoftphoneService } from "./softphone.service";

(function initializeBevatelSoftphone() {
    "use strict";
    const globalObject = window;
    globalObject.BevatelSoftphone = {
        SoftphoneService,
        create() {
            return new SoftphoneService();
        },
        version: "1.0.0",
    };
    console.info("[Softphone] SIP.js service initialized", globalObject.BevatelSoftphone.version);
})();