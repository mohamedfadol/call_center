
(function (window) {
    'use strict';
    const messages = {
        NotFoundError: 'No microphone was detected. Connect a microphone or headset and try again.',
        DevicesNotFoundError: 'No microphone was detected. Connect a microphone or headset and try again.',
        NotAllowedError: 'Microphone access was denied. Allow microphone access in your browser settings.',
        PermissionDeniedError: 'Microphone access was denied. Allow microphone access in your browser settings.',
        NotReadableError: 'Your microphone is unavailable. Check that it is connected and not being used by another application.',
        TrackStartError: 'Your microphone could not be started. Check your audio device settings.',
        OverconstrainedError: 'The selected microphone is unavailable. Choose another audio input device.',
        SecurityError: 'Microphone access is restricted by your browser security settings.',
        AbortError: 'The audio device could not be initialized. Please try again.'
    };

    function getMessage(error, fallback) {
        const defaultMessage = fallback || 'Something went wrong. Please try again.';
        const name = String(error?.name || '');
        const code = String(error?.code || '');
        const rawMessage = String(typeof error === 'string' ? error : error?.message || '');
        if (messages[name]) {
            return messages[name];
        }
        const normalized = rawMessage.toLowerCase();
        if (normalized.includes('the object can not be found here') || normalized.includes('requested device not found')) {
            return messages.NotFoundError;
        }
        if (code === 'DATABASE_UNAVAILABLE') {
            return 'The service is temporarily unavailable. Please try again later.';
        }
        if (code === 'P2021') {
            return 'A required database table is missing. Please contact support.';
        }
        if (normalized.includes('permission denied')) {
            return messages.NotAllowedError;
        }
        if (normalized.includes('network')) {
            return 'A network error occurred. Check your connection and try again.';
        }
        return rawMessage && !/^(notfounderror|domexception)/i.test(rawMessage) ? rawMessage : defaultMessage;
    }
    window.BevatelError = Object.freeze({getMessage});
})(window);
