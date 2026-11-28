/**
 * qr-core.js — shared downgrade core (content script + service worker).
 *
 * Implements the accounts.google.com QR -> SMS downgrade pipeline:
 *   1. fetch verification page (devicephoneverification/begin)
 *   2. extract SNlM0e (at), Qzxixc (dsh), tl (build label)
 *   3. RPC MypxBd  -> force [3,null,4] non-Android fallback
 *   4. fetch consent page -> extract request UUID
 *   5. RPC YDtwf   -> confirm SMS path; final page shows phone input
 *
 * Issue #61 resilience: `tl` may live in ds:0 data, an ADG- token,
 * WIZ_global_data "cfb2h", or the URL query string.
 * PR #51: same-origin fetches run in-page (content script), with an
 * optional service-worker fallback for cross-origin expansion only.
 */

'use strict';

const QR_DEFAULT_TIMEOUT_MS = 15000;

async function qrFetchText(url, init) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), QR_DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetch(url, Object.assign({ credentials: 'include', signal: ctrl.signal, redirect: 'follow' }, init || {}));
    const text = await res.text();
    return { ok: res.ok, status: res.status, url: res.url, text };
  } finally {
    clearTimeout(timer);
  }
}

/** JSON-RPC style batchexecute POST used by Google identity pages. */
async function qrRpc(pageUrl, rpcName, bl, at, dsh, reqPayload) {
  const endpoint = new URL('/_/IdvUplevelingUi/data/batchexecute', pageUrl).toString();
  const body = new URLSearchParams({
    rpcids: rpcName,
    'f.sid': '-1',
    bl: bl || 'boq_identityfrontendauthuiserver_20261119.04_p0',
    hl: 'en',
    _reqid: String(Math.floor(Math.random() * 900000) + 100000),
    page: 'unknown',
  });
  const inner = JSON.stringify([reqPayload]);
  body.set('rt', 'j');
  const form = new URLSearchParams();
  form.set('rpcids', rpcName);
  form.set('at', at);
  form.set('dsh', dsh);
  form.set('f.sid', '-1');
  form.set('bl', body.get('bl'));
  form.set('hl', 'en');
  form.set('_reqid', body.get('_reqid'));
  form.set('rt', 'j');
  form.append('f.req', `[[["${rpcName}","${inner.replace(/"/g, '\\"')}","null","null"]]]`);

  const res = await fetch(endpoint, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/x-www-form-urlencoded;charset=UTF-8' },
    body: form.toString(),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

function qrExtractTl(html, url) {
  // 1. legacy ds:0 data array
  let m = html.match(/key:'ds:0'[^]*?data:\["([^"]{10,120})"/);
  if (m) return m[1];
  // 2. ADG- build token
  m = html.match(/ADG-[A-Za-z0-9_-]+/);
  if (m) return m[0];
  // 3. Issue #61: WIZ_global_data "cfb2h"
  m = html.match(/"cfb2h":"([^"]+)"/);
  if (m) return m[1];
  // 4. URL query fallback
  try {
    const u = new URL(url);
    const q = u.searchParams.get('tl');
    if (q) return q;
  } catch (_) { /* not a URL */ }
  return null;
}

function qrExtractAt(html) {
  const m = html.match(/name="SNlM0e"[^>]*value="([^"]+)"/) || html.match(/"SNlM0e":"([^"]+)"/);
  return m ? m[1] : null;
}

function qrExtractDsh(html) {
  const m = html.match(/name="Qzxixc"[^>]*value="([^"]+)"/) || html.match(/"Qzxixc":"([^"]+)"/);
  return m ? m[1] : null;
}

function qrExtractConsentUuid(html) {
  // classic: 36-char UUID embedded in consent HTML
  let m = html.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
  if (m) return m[0];
  // newer: UUID inside WIZ script JSON blobs
  m = html.match(/"(?:requestId|consentId|uuid)":"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/i);
  return m ? m[1] : null;
}

/** Full in-page downgrade pipeline. Returns {ok, stage, detail}. */
async function qrRunDowngrade(verifyUrl) {
  const stages = [];
  // Stage 1: fetch verification page
  let page;
  try {
    page = await qrFetchText(verifyUrl);
  } catch (e) {
    return { ok: false, stage: 'fetch-verify', detail: String(e).slice(0, 160), stages };
  }
  stages.push({ stage: 'fetch-verify', status: page.status, len: page.text.length });

  const at = qrExtractAt(page.text);
  const dsh = qrExtractDsh(page.text);
  const tl = qrExtractTl(page.text, page.url);
  if (!at || !dsh || !tl) {
    const missing = [!at && 'SNlM0e', !dsh && 'Qzxixc', !tl && 'tl'].filter(Boolean).join(', ');
    return { ok: false, stage: 'parse-params', detail: `missing ${missing} (page ${page.text.length} bytes)`, stages };
  }
  stages.push({ stage: 'parse-params', ok: true });

  // Stage 2: MypxBd -> request non-Android fallback [3,null,4]
  let mypx;
  try {
    mypx = await qrRpc(page.url, 'MypxBd', tl, at, dsh, [3, null, 4]);
  } catch (e) {
    return { ok: false, stage: 'rpc-MypxBd', detail: String(e).slice(0, 160), stages };
  }
  stages.push({ stage: 'rpc-MypxBd', status: mypx.status });
  if (!mypx.ok) return { ok: false, stage: 'rpc-MypxBd', detail: `HTTP ${mypx.status}`, stages };

  // Stage 3: consent page -> UUID
  const consentUrl = new URL('/devicephoneverification/consent?flow=browser', page.url);
  consentUrl.searchParams.set('plt', new URL(page.url).searchParams.get('plt') || '');
  consentUrl.searchParams.set('dsh', dsh);
  consentUrl.searchParams.set('tl', tl);
  let consent;
  try {
    consent = await qrFetchText(consentUrl.toString());
  } catch (e) {
    return { ok: false, stage: 'fetch-consent', detail: String(e).slice(0, 160), stages };
  }
  const uuid = qrExtractConsentUuid(consent.text);
  stages.push({ stage: 'fetch-consent', status: consent.status, uuidFound: !!uuid });
  if (!uuid) {
    return { ok: false, stage: 'consent-uuid', detail: 'consent page is a SPA shell without embedded UUID (Issue #61); needs in-browser capture', stages };
  }

  // Stage 4: YDtwf -> confirm SMS
  let yd;
  try {
    yd = await qrRpc(page.url, 'YDtwf', tl, at, dsh, [uuid, null, 1]);
  } catch (e) {
    return { ok: false, stage: 'rpc-YDtwf', detail: String(e).slice(0, 160), stages };
  }
  stages.push({ stage: 'rpc-YDtwf', status: yd.status });
  if (!yd.ok) return { ok: false, stage: 'rpc-YDtwf', detail: `HTTP ${yd.status}`, stages };

  return { ok: true, stage: 'done', stages };
}

// Export for both contexts
if (typeof self !== 'undefined' && typeof window === 'undefined') {
  self.qrCore = { qrRunDowngrade, qrExtractTl, qrExtractAt, qrExtractDsh, qrExtractConsentUuid };
}
