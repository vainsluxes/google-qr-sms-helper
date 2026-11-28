/**
 * content.js — floating control panel + opt-in auto flow (v2.1.0).
 *
 * Pages handled:
 *   - console.cloud.google.com          : auto/manual Cloud Shell Verify click
 *   - /v3/signin/challenge/iap/qrcode   : QR extraction + in-page downgrade
 *   - /uplevelingstep/selection         : auto-pick SMS radio once, focus phone input
 *
 * Anti-hijack guarantee: automatic actions only run when an opt-in session
 * flag (autoRunEnabled + autoRunExpiresAt, set by the toolbar action) is
 * active. Normal browsing is never touched when the flag is absent.
 */

(() => {
  'use strict';

  const isCloudConsole = location.hostname === 'console.cloud.google.com';
  const isQrPage = location.pathname.includes('/challenge/iap/qrcode');
  const isSelectionPage = location.pathname.includes('/uplevelingstep/selection');
  if (!isCloudConsole && !isQrPage && !isSelectionPage) {
    return;
  }

  // ---- opt-in auto-run flag helpers -------------------------------------
  async function getAutoRun() {
    try {
      const st = await chrome.storage.local.get(['autoRunEnabled', 'autoRunExpiresAt', 'qrAttempts']);
      const alive = st.autoRunEnabled && Date.now() < (st.autoRunExpiresAt || 0);
      return { active: !!alive, attempts: st.qrAttempts || 0 };
    } catch (e) {
      return { active: false, attempts: 0 };
    }
  }

  async function clearAutoRun() {
    try {
      await chrome.storage.local.set({ autoRunEnabled: false, qrAttempts: 0 });
    } catch (e) { /* storage unavailable */ }
  }

  async function bumpAttempt() {
    try {
      const st = await chrome.storage.local.get(['qrAttempts']);
      await chrome.storage.local.set({ qrAttempts: (st.qrAttempts || 0) + 1 });
      return (st.qrAttempts || 0) + 1;
    } catch (e) {
      return 1;
    }
  }

  // ---- selection page: single auto-pick, no loops ------------------------
  if (isSelectionPage) {
    (async () => {
      const auto = await getAutoRun();
      if (!auto.active) return;
      const radio = document.querySelector(
        'input[type=radio][value*="TEXT"], li[data-idv-id*="TEXT"], div[data-idx*="SMS"]'
      ) || Array.from(document.querySelectorAll('label, li')).find((el) =>
        /text message|sms|pesan teks/i.test(el.textContent || '')
      );
      if (radio) {
        radio.click();
        await clearAutoRun();
        setTimeout(() => {
          const next = document.querySelector('button[jsname="LgbsSe"], button#next');
          if (next) next.click();
          setTimeout(() => {
            const tel = document.querySelector('input[type=tel], input[autocomplete=tel]');
            if (tel) tel.focus();
          }, 1500);
        }, 600);
      } else {
        // SMS option not offered on this page — stop automatically.
        await clearAutoRun();
      }
    })();
    return;
  }

  // ---- floating panel ----------------------------------------------------
  const panel = document.createElement('div');
  panel.style.cssText =
    'position:fixed;bottom:20px;right:20px;z-index:999999;background:#1a73e8;color:#fff;padding:12px 16px;border-radius:10px;box-shadow:0 4px 16px rgba(0,0,0,0.25);font-family:system-ui,sans-serif;font-size:13px;display:flex;flex-direction:column;gap:8px;min-width:240px;max-width:320px;';

  const title = document.createElement('div');
  title.style.cssText = 'font-weight:600;font-size:14px;';
  title.textContent = 'Google QR->SMS Helper v2.1';
  panel.appendChild(title);

  const statusEl = document.createElement('div');
  statusEl.style.cssText = 'font-size:12px;color:#e8f0fe;word-break:break-word;line-height:1.4;';
  panel.appendChild(statusEl);

  const btn = document.createElement('button');
  btn.style.cssText =
    'background:#fff;color:#1a73e8;border:none;padding:8px 12px;border-radius:6px;font-weight:600;cursor:pointer;font-size:13px;';
  panel.appendChild(btn);

  const resetBtn = document.createElement('button');
  resetBtn.style.cssText =
    'background:rgba(255,255,255,0.15);color:#fff;border:none;padding:6px 10px;border-radius:6px;cursor:pointer;font-size:12px;';
  resetBtn.textContent = 'Reset UA spoof';
  resetBtn.onclick = async () => {
    try { await chrome.runtime.sendMessage({ action: 'resetUaSpoof' }); } catch (e) {}
    statusEl.textContent = 'UA spoof rules cleared.';
  };
  panel.appendChild(resetBtn);

  document.body.appendChild(panel);

  // ---- Cloud Console: shell icon + Verify click --------------------------
  if (isCloudConsole) {
    (async () => {
      const auto = await getAutoRun();
      if (auto.active) {
        statusEl.textContent = 'Auto mode active: clicking Cloud Shell terminal icon...';
        autoClickShell(true);
      } else {
        statusEl.textContent = 'Step 1: open the terminal [>_] icon to reveal the Verify button.';
        btn.textContent = '1. Click Cloud Shell terminal icon';
        btn.onclick = () => autoClickShell(false);
      }
    })();

    function autoClickShell(isAuto) {
      const shellBtn = document.querySelector(
        'button[aria-label*="Cloud Shell"], button[mattooltip*="Cloud Shell"], [id*="cloudshell"]'
      );
      if (!shellBtn) {
        statusEl.textContent = isAuto
          ? 'Auto: terminal icon not found yet, retrying once in 4s...'
          : 'Terminal icon not found, click [>_] manually.';
        if (isAuto) setTimeout(() => autoClickShell(true), 4000);
        return;
      }
      shellBtn.click();
      statusEl.textContent = 'Terminal icon clicked, waiting for Verify button...';
      setTimeout(() => {
        const verifyBtn = Array.from(document.querySelectorAll('button, a')).find(
          (b) => (b.textContent || '').trim() === 'Verify'
        );
        if (verifyBtn) {
          verifyBtn.click();
          statusEl.textContent = 'Verify clicked! Opening QR flow...';
        } else if (isAuto) {
          statusEl.textContent = 'Auto: Verify button not found.';
        }
      }, 2500);
    }
    return;
  }

  // ---- QR page: extraction + downgrade ------------------------------------
  async function extractQrUrlFromPage() {
    // Text/HTML first (works everywhere, incl. Linux Chromium without BarcodeDetector)
    const bodyText = document.body.innerText || '';
    const shortMatch = bodyText.match(/g\.co\/verify\/[A-Za-z0-9_-]+/);
    if (shortMatch) return 'https://' + shortMatch[0];

    const html = document.documentElement.innerHTML;
    const decoded = html.replace(/\\u003d/g, '=').replace(/\\u0026/g, '&');
    const m =
      decoded.match(/https:\/\/accounts\.google\.com\/devicephoneverification\/begin\?[^"'\s<>]+/) ||
      decoded.match(/https:\/\/accounts\.google\.com\/devicephoneverification\/begin\?[^"'\s<>]+/i);
    if (m) return m[0];

    // BarcodeDetector fallback (ChromeOS/Android/macOS)
    if ('BarcodeDetector' in window) {
      const detector = new BarcodeDetector({ formats: ['qr_code'] });
      const mediaEls = Array.from(document.querySelectorAll('img, canvas'));
      for (const el of mediaEls) {
        try {
          if (el.clientWidth > 80 && el.clientHeight > 80) {
            const c = document.createElement('canvas');
            c.width = el.naturalWidth || el.clientWidth || 300;
            c.height = el.naturalHeight || el.clientHeight || 300;
            const ctx = c.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, c.width, c.height);
            ctx.drawImage(el, 0, 0, c.width, c.height);
            const codes = await detector.detect(c);
            if (codes && codes.length > 0 && codes[0].rawValue) return codes[0].rawValue;
          }
        } catch (e) { /* skip element */ }
      }
    }
    throw new Error('No QR / verify link found on this page. Make sure the QR image finished loading.');
  }

  async function runDowngrade(isAuto) {
    const auto = await getAutoRun();
    if (isAuto && (!auto.active || auto.attempts >= 1)) {
      if (isAuto) {
        statusEl.textContent = 'Auto: attempt cap reached or session expired. Use the manual button.';
        await clearAutoRun();
      }
      return;
    }
    try {
      btn.disabled = true;
      btn.textContent = 'Extracting QR...';
      const qrUrl = await extractQrUrlFromPage();
      statusEl.textContent = 'QR captured, running in-page downgrade (MypxBd -> consent -> YDtwf)...';

      // Enable scoped UA spoof for the downgrade window (PR #13)
      try { await chrome.runtime.sendMessage({ action: 'enableUaSpoof' }); } catch (e) {}

      // Ask service worker to run qr-core (SW fallback) — in-page first
      let res = null;
      try {
        res = await chrome.runtime.sendMessage({ action: 'downgradeQr', qrUrl });
      } catch (e) { res = null; }
      if (!res) {
        // In-page same-origin fallback (PR #51)
        res = await window.qrCore.qrRunDowngrade(qrUrl);
      }
      if (!res || !res.ok) {
        const stage = res ? res.stage : 'unknown';
        const detail = res && res.detail ? ` (${res.detail})` : '';
        if (isAuto) {
          await bumpAttempt();
          statusEl.textContent = `Auto failed at ${stage}${detail}. Manual retry available below.`;
        } else {
          statusEl.textContent = `Failed at ${stage}${detail}.`;
        }
        btn.disabled = false;
        btn.textContent = 'Retry downgrade';
        return;
      }

      statusEl.textContent = 'SMS downgrade accepted, redirecting to selection page...';
      await clearAutoRun();
      const params = new URLSearchParams(location.search);
      let cont = params.get('continue') || '';
      let targetUrl;
      if (cont && cont.startsWith('https://accounts.google.com/uplevelingstep/')) {
        cont = cont.replace(/&idv_xdevice=[^&]*/g, '');
        cont = cont.replace(/([?&])authuser(&|$)/, '$1authuser=0$2');
        targetUrl = cont + '&idv_xdevice=1';
      } else {
        targetUrl = location.href.replace('/challenge/iap/qrcode', '/challenge/iap');
        targetUrl = targetUrl.replace(/&idv_xdevice=[^&]*/g, '') + '&idv_xdevice=1';
      }
      location.replace(targetUrl);
    } catch (e) {
      statusEl.textContent = 'Error: ' + e.message;
      btn.disabled = false;
      btn.textContent = 'Retry downgrade';
    }
  }

  (async () => {
    const auto = await getAutoRun();
    if (auto.active && auto.attempts < 1) {
      statusEl.textContent = 'Auto mode active (1 attempt max).';
      btn.textContent = 'Auto running...';
      btn.disabled = true;
      await bumpAttempt();
      runDowngrade(true);
    } else {
      statusEl.textContent = 'QR page detected. Inject [3,null,4] and switch to SMS input.';
      btn.textContent = 'Downgrade to SMS input';
      btn.onclick = () => runDowngrade(false);
    }
  })();

  // Load shared core into the page context for in-page fallback.
  try {
    const s = document.createElement('script');
    s.src = chrome.runtime.getURL('qr-core.js');
    s.onload = () => s.remove();
    document.head.appendChild(s);
  } catch (e) { /* qr-core injection failed; SW path still available */ }
})();
