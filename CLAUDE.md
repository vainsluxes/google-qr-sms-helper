# CLAUDE.md

Project reference for `google-qr-sms-helper` v2.1.0 (Chrome Manifest V3 extension). See [AGENTS.md](./AGENTS.md) for the concise agent checklist.

## Overview
`google-qr-sms-helper` downgrades Google's desktop cross-device QR verification challenge (`/v3/signin/challenge/iap/qrcode`) back to standard 6-digit SMS / Voice verification (`/uplevelingstep/selection`) without permanently spoofing `accounts.google.com`.

## Extension Files
| File | Role |
| --- | --- |
| `manifest.json` | Manifest V3 config (`v2.1.0`), toolbar action, scoped `ua_spoof.js` (`MAIN`) and `qr-core.js` + `content.js` (`ISOLATED`). |
| `qr-core.js` | Shared core for content script and service worker: entity/escape decoding, QR URL normalization, resilient `SNlM0e` / `Qzxixc` / `TL` / consent UUID extraction, and `MypxBd` + `YDtwf` RPCs. |
| `background.js` | Service worker: session-scoped DNR header rules, legacy dynamic rule cleanup, `g.co/verify/*` expansion, fallback downgrade RPC runner, toolbar click auto-run launcher, and TTL/tab auto-clear. |
| `content.js` | Floating control panel, DOM/HTML-first QR extraction with `BarcodeDetector` fallback, in-page same-origin RPC downgrade, Reset button, and opt-in auto flow with anti-loop guard (`qrAttempts < 1`). |
| `ua_spoof.js` | `MAIN`-world `navigator` spoofing (`iPad Mini`), active only while the extension's `sessionStorage` spoof TTL flag is valid. |
| `scripts/package.py` | Stdlib `zipfile` packager generating `dist/google-qr-sms-helper-v2.1.0.zip` with runtime files only. |
| `tests/compat.test.cjs` | Node test suite covering parsers, QR extraction, scoped UA rules, auto flow, and anti-loop guards. |

## Security Boundaries
1. **No external network calls**: All network requests must stay strictly within `accounts.google.com`, `console.cloud.google.com`, and `g.co`. Zero telemetry, zero analytics, zero remote code.
2. **Scoped UA spoofing only**:
   - No permanent `accounts.google.com/*` rule on startup or install.
   - Dynamic rules from older versions (`[1, 2, 3, 4]`) are cleared on install/startup.
   - Session DNR rules are added only when a downgrade session is triggered, with iPhone UA rule #2 strictly scoped to `||accounts.google.com/devicephoneverification/*`, and cleared on completion, tab close, TTL timeout, or manual Reset.
   - `ua_spoof.js` only runs on `/uplevelingstep/*` and `/v3/signin/challenge/iap*` and exits immediately unless the active session flag is unexpired.
3. **Opt-in automation**:
   - Auto-clicks run only when `autoRunEnabled === true` and `Date.now() < autoRunExpiresAt`.
   - Toolbar icon click sets a 5-minute auto-run window and opens `https://console.cloud.google.com/?cloudshell=true&auto_qr_sms=1`.
   - QR downgrade auto-execution is capped at 1 attempt (`qrAttempts < 1`); `/uplevelingstep/selection` selects SMS, clicks Next once, focuses `input[type="tel"]`, and clears `autoRunEnabled`.

## Packaging & Verification
```bash
node --check qr-core.js background.js content.js ua_spoof.js
node --test tests/compat.test.cjs
python3 scripts/package.py
python3 -m zipfile -l dist/google-qr-sms-helper-v2.1.0.zip
```
