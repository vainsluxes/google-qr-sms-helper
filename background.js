/**
 * background.js — MV3 service worker (v2.1.0).
 *
 * Responsibilities:
 *  - Toolbar action: opt-in auto-run session flag + open Cloud Console.
 *  - Scoped UA spoof rules: OFF at startup; enabled only while a downgrade
 *    session is active (PR #13). Rule 1 covers accounts.google.com only
 *    during the window; rule 2 (iPhone UA) stays scoped to the
 *    devicephoneverification path in every state.
 *  - g.co/verify short-link expansion (cross-origin) and qr-core downgrade
 *    execution fallback when the in-page path is unavailable (PR #51).
 */

'use strict';

const IPAD_MINI_UA =
  'Mozilla/5.0 (iPad; CPU OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const RULE_SPOOF_OFF = [1];
const SPOOF_TTL_MS = 10 * 60 * 1000;

function chromeHeaders() {
  return [
    { header: 'Sec-CH-UA', operation: 'remove' },
    { header: 'Sec-CH-UA-Mobile', operation: 'remove' },
    { header: 'Sec-CH-UA-Platform', operation: 'remove' },
    { header: 'Sec-CH-UA-Platform-Version', operation: 'remove' },
    { header: 'Sec-CH-UA-Model', operation: 'remove' },
    { header: 'Sec-CH-UA-Full-Version-List', operation: 'remove' },
    { header: 'Sec-CH-UA-Arch', operation: 'remove' },
    { header: 'Sec-CH-UA-Bitness', operation: 'remove' },
  ];
}

/** Rule 1 exists ONLY while a downgrade session is active. */
async function enableUaSpoof() {
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: RULE_SPOOF_OFF,
    addRules: [
      {
        id: 1,
        priority: 1,
        action: {
          type: 'modifyHeaders',
          requestHeaders: [{ header: 'User-Agent', operation: 'set', value: IPAD_MINI_UA }, ...chromeHeaders()],
        },
        condition: {
          urlFilter: '||accounts.google.com/*',
          resourceTypes: ['main_frame', 'sub_frame', 'xmlhttprequest', 'other'],
        },
      },
    ],
  });
  await chrome.storage.local.set({ spoofExpiresAt: Date.now() + SPOOF_TTL_MS });
  // Safety net: auto-clear after TTL even if the page never reports back.
  setTimeout(() => {
    chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: RULE_SPOOF_OFF, addRules: [] });
  }, SPOOF_TTL_MS);
}

async function disableUaSpoof() {
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: RULE_SPOOF_OFF, addRules: [] });
  await chrome.storage.local.remove('spoofExpiresAt');
}

/** Rule 2 is permanent but strictly scoped to the QR-simulation path. */
async function setupStaticScopedRules() {
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [2],
    addRules: [
      {
        id: 2,
        priority: 10,
        action: {
          type: 'modifyHeaders',
          requestHeaders: [{ header: 'User-Agent', operation: 'set', value: IPHONE_UA }, ...chromeHeaders()],
        },
        condition: {
          urlFilter: '||accounts.google.com/devicephoneverification/*',
          resourceTypes: ['main_frame', 'sub_frame', 'xmlhttprequest', 'other'],
        },
      },
    ],
  });
}

chrome.runtime.onInstalled.addListener(() => {
  disableUaSpoof();
  setupStaticScopedRules();
});
chrome.runtime.onStartup.addListener(() => {
  disableUaSpoof();
  setupStaticScopedRules();
});
setupStaticScopedRules();

// ---- toolbar action: opt-in auto-run ------------------------------------
chrome.action.onClicked.addListener(async (tab) => {
  await chrome.storage.local.set({
    autoRunEnabled: true,
    autoRunExpiresAt: Date.now() + 5 * 60 * 1000,
    qrAttempts: 0,
  });
  await enableUaSpoof();
  chrome.tabs.create({ url: 'https://console.cloud.google.com/?cloudshell=true&auto_qr_sms=1' });
});

// ---- message router ------------------------------------------------------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.action === 'enableUaSpoof') {
    enableUaSpoof().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.action === 'resetUaSpoof') {
    disableUaSpoof().then(() => sendResponse({ ok: true }));
    return true;
  }
  if (msg.action === 'downgradeQr') {
    handleDowngrade(msg.qrUrl)
      .then((r) => sendResponse(r))
      .catch((err) => sendResponse({ ok: false, stage: 'worker', detail: String(err).slice(0, 200) }));
    return true;
  }
  return undefined;
});

// ---- short-link expansion + qr-core fallback -----------------------------
async function importQrCore() {
  if (self.qrCore) return self.qrCore;
  importScripts('qr-core.js');
  return self.qrCore;
}

async function handleDowngrade(qrUrl) {
  let targetUrl = qrUrl;
  if (targetUrl.includes('g.co/verify/')) {
    const shortResp = await fetch(targetUrl, { credentials: 'include', redirect: 'follow' });
    const shortHtml = await shortResp.text();
    const m = shortHtml.match(/devicephoneverification\/begin\?[^"'\s<>]+/);
    if (m) {
      targetUrl = 'https://accounts.google.com/' + m[0].replace(/\\u003d/g, '=').replace(/\\u0026/g, '&').replace(/&quot;.*$/, '');
    }
  }
  const core = await importQrCore();
  return core.qrRunDowngrade(targetUrl);
}
