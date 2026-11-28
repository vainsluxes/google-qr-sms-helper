/**
 * ua_spoof.js — MAIN-world navigator alignment (v2.1.0, PR #13 scoped).
 *
 * This content script runs at document_start on accounts.google.com, but the
 * spoof itself only engages while the downgrade session flag is armed by the
 * service worker (spoofExpiresAt in chrome.storage.local — mirrored through a
 * synchronous sessionStorage handshake written by the isolated-world content
 * script before navigation). When the flag is absent, navigator is left
 * untouched so normal Google logins keep the real desktop fingerprint.
 */
(() => {
  'use strict';

  const IPAD_MINI_UA =
    'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';

  function applySpoof() {
    Object.defineProperty(navigator, 'userAgent', { get: () => IPAD_MINI_UA, configurable: true });
    Object.defineProperty(navigator, 'appVersion', {
      get: () => '5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
      configurable: true,
    });
    Object.defineProperty(navigator, 'platform', { get: () => 'iPad', configurable: true });
    Object.defineProperty(navigator, 'vendor', { get: () => 'Apple Computer, Inc.', configurable: true });
    Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5, configurable: true });
    Object.defineProperty(navigator, 'userAgentData', { get: () => undefined, configurable: true });
  }

  try {
    // sessionStorage is synchronous and readable at document_start in MAIN world.
    const armed = window.sessionStorage.getItem('__qrsms_spoof_armed') === '1';
    if (!armed) return; // leave the real navigator alone
  } catch (e) {
    return; // storage blocked — fail safe, no spoof
  }

  applySpoof();

  // Auto-disarm after 10 minutes so the flag can never stick to a tab.
  setTimeout(() => {
    try {
      window.sessionStorage.removeItem('__qrsms_spoof_armed');
    } catch (e) { /* ignore */ }
  }, 10 * 60 * 1000);
})();
