# AGENTS.md

Guidelines for coding agents working in `google-qr-sms-helper` (Chrome MV3 extension, v2.1.0).

## Language
- Keep 100% of code, comments, UI labels, tests, and documentation in English.

## Architecture & Runtime Files
- `manifest.json`: Chrome Manifest V3 definition (v2.1.0), permissions (`declarativeNetRequest`, `declarativeNetRequestWithHostAccess`, `storage`, `tabs`, `alarms`), toolbar action, and scoped content scripts.
- `qr-core.js`: Shared downgrade core loaded by both `content.js` and `background.js` (`importScripts`). Handles URL decoding/normalization, DOM/HTML extraction helpers, resilient token/UUID parsing, and `accounts.google.com` RPC calls (`MypxBd`, `YDtwf`).
- `background.js`: MV3 service worker managing session-scoped DNR UA rules, `g.co/verify/*` short-link expansion, fallback RPC execution, toolbar 1-click auto-flow trigger, and TTL/tab auto-cleanup.
- `content.js`: Injected UI panel, DOM-first QR extraction with `BarcodeDetector` fallback, in-page same-origin downgrade execution, manual Reset control, and opt-in auto flow with strict anti-loop guards.
- `ua_spoof.js`: `MAIN`-world `navigator` alignment, strictly gated by an active TTL session flag.
- `assets/`: Static documentation assets (`cloud-shell-verify.png`).

## Security & Spoofing Boundaries
- Zero third-party network endpoints, zero telemetry, zero remote scripts.
- Only allowed hosts: `accounts.google.com`, `console.cloud.google.com`, and `g.co`.
- NEVER enable permanent `accounts.google.com/*` UA spoofing on browser startup or install.
- Enable iPad Mini DNR session rules and `MAIN`-world `navigator` spoofing ONLY during an active downgrade session, with TTL auto-expiry, completion/tab-close cleanup, and a manual Reset button.
- Keep DNR rule #2 (iPhone UA) strictly scoped to `||accounts.google.com/devicephoneverification/*`.
- Never auto-click Cloud Console, QR, or selection pages unless `autoRunEnabled && Date.now() < autoRunExpiresAt`.
- Cap automatic QR downgrade attempts to 1 (`qrAttempts < 1`) to prevent infinite loops.

## Packaging
- Run `python3 scripts/package.py` to build `dist/google-qr-sms-helper-v2.1.0.zip`.
- The package must contain ONLY runtime files: `manifest.json`, `background.js`, `content.js`, `qr-core.js`, `ua_spoof.js`, `LICENSE`, `README.md`, and `assets/`.
- Keep `dist/` ignored in `.gitignore`.

## Verification
```bash
node --check qr-core.js background.js content.js ua_spoof.js
node --test tests/compat.test.cjs
python3 scripts/package.py
python3 -m zipfile -l dist/google-qr-sms-helper-v2.1.0.zip
```
