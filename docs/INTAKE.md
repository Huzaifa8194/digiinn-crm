# Website lead intake

How a form on digiinn360.com becomes a lead in the CRM's Lead inbox.

```
visitor ── POST /api/leads/ ──▶ Django backend (../digin-3/backend)
                                  │ stores Lead, emails the team (unchanged)
                                  └─ POST /api/intake (signed) ──▶ CRM ──▶ leads table, status "new"
```

The website keeps working exactly as it does today; the CRM call is an extra, best-effort step after the Django lead is saved. If the CRM is down the visitor still gets their success message and the team still gets the email.

## Endpoint

`POST https://<crm-host>/api/intake`

| Header | Value |
|---|---|
| `Content-Type` | `application/json` |
| `X-Digiinn-Timestamp` | Unix time in seconds, as a string. Must be within ±300 s of the CRM's clock. |
| `X-Digiinn-Signature` | Lowercase hex HMAC-SHA256 of `"{timestamp}.{raw body bytes}"`, keyed with `CRM_INTAKE_SECRET`. |

Body (JSON, at most 20 KB). Field names match the Django `Lead` model:

| Field | Rule |
|---|---|
| `kind` | required: `inquiry`, `demo` or `partner` (anything else is rejected) |
| `email` | required, valid address, ≤ 254 |
| `name` | ≤ 120 |
| `company` | ≤ 160 |
| `phone` | ≤ 40 |
| `interest` | ≤ 160 (service / topic) |
| `product` | ≤ 200 (product or products) |
| `partner_type` | `""`, `reseller`, `msp`, `technology` or `referral` |
| `company_website` | ≤ 200 |
| `country` | ≤ 80 (drives the response clock's working week) |
| `message` | ≤ 5000 |
| `source_page` | ≤ 200 |

Unknown extra fields are ignored. Control characters and bidi overrides are stripped. The CRM always renders lead text as plain text, never HTML.

Responses (always `Cache-Control: no-store`, never a cookie):

| Status | Body | Meaning |
|---|---|---|
| 201 | `{"ok": true, "id": "<uuid>"}` | Lead created with status `new`. |
| 200 | `{"ok": true, "id": "<uuid>", "duplicate": true}` | Same email + message arrived in the last 10 minutes (a retry or a double submit); nothing new was created. |
| 400 | `{"ok": false, "error": "Invalid field: email."}` | Not JSON, wrong content type, or a field failed validation. Don't retry. |
| 401 | `{"ok": false, "error": "Bad signature."}` | Missing/stale timestamp or wrong signature. Check the secret and the server clock. |
| 409 | `{"ok": false, "error": "This request was already received."}` | Replay protection: each signature is accepted once. Treat as success. Always re-sign (new timestamp) on every retry. |
| 413 | `{"ok": false, "error": "Body too large."}` | Over 20 KB. |
| 429 | `{"ok": false, "error": "Too many requests."}` | More than 60 requests from one IP in 10 minutes. |
| 503 | `{"ok": false, "error": "Intake is not configured."}` | `CRM_INTAKE_SECRET` is missing or shorter than 32 characters on the CRM. Fails closed. |

Retrying on a network error or a 5xx is safe: the duplicate rule makes it idempotent for 10 minutes.

## The secret

Generate one random value and put the **same** value in both places:

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

- CRM (Vercel project env, or `.env.local` on the office server): `CRM_INTAKE_SECRET=<value>`
- Website backend (`../digin-3/backend` env / cPanel environment): `CRM_INTAKE_SECRET=<value>` and `CRM_INTAKE_URL=https://<crm-host>/api/intake`

Minimum 32 characters. To rotate without downtime: on the CRM set `CRM_INTAKE_SECRET_PREVIOUS` to the old value and `CRM_INTAKE_SECRET` to the new one; update the website backend; then remove `CRM_INTAKE_SECRET_PREVIOUS`. Both are accepted while it is set.

**Retries:** compute a fresh timestamp and signature for every attempt. Each signature is accepted once (replay protection), so resending the exact same signed request returns 409; that means the first attempt arrived.

## Calling it from the Django backend

Standard library only (no `requests` dependency needed). Suggested file: `leads/crm.py`.

```python
# leads/crm.py
from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import threading
import time
import urllib.error
import urllib.request

log = logging.getLogger("digiinn")

CRM_INTAKE_URL = os.environ.get("CRM_INTAKE_URL", "")
CRM_INTAKE_SECRET = os.environ.get("CRM_INTAKE_SECRET", "")


def _payload(lead) -> bytes:
    body = {
        "kind": lead.kind,
        "name": lead.name,
        "email": lead.email,
        "company": lead.company,
        "phone": lead.phone,
        "interest": lead.interest,
        "product": lead.product,
        "partner_type": lead.partner_type or "",
        "company_website": lead.company_website,
        "country": lead.country,
        "message": lead.message,
        "source_page": lead.source_page,
    }
    # Sign exactly the bytes we send.
    return json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def _send(raw: bytes) -> None:
    ts = str(int(time.time()))
    sig = hmac.new(CRM_INTAKE_SECRET.encode(), ts.encode() + b"." + raw, hashlib.sha256).hexdigest()
    req = urllib.request.Request(
        CRM_INTAKE_URL,
        data=raw,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "X-Digiinn-Timestamp": ts,
            "X-Digiinn-Signature": sig,
            "User-Agent": "digiinn360-website/1",
        },
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=5) as res:
                log.info("crm intake ok status=%s", res.status)
                return
        except urllib.error.HTTPError as e:
            if e.code < 500 and e.code != 429:
                log.warning("crm intake rejected status=%s", e.code)  # 400/401/413: don't retry
                return
        except (urllib.error.URLError, TimeoutError) as e:
            log.warning("crm intake failed: %s", e)
        time.sleep(2 ** attempt)
    log.error("crm intake gave up after 3 attempts")


def forward_to_crm(lead) -> None:
    """Best effort, off the request thread: the visitor never waits on the CRM."""
    if not (CRM_INTAKE_URL and CRM_INTAKE_SECRET):
        return
    raw = _payload(lead)
    threading.Thread(target=_send, args=(raw,), daemon=True).start()
```

Hook it into `leads/api.py` right after the lead is stored, only for leads that aren't spam (the same place the team email is sent):

```python
from django.db import transaction
from .crm import forward_to_crm

    ...
    if lead.status != Lead.Status.SPAM:
        notify_new_lead(lead)
        transaction.on_commit(lambda: forward_to_crm(lead))
    return _json({"ok": True}, 201)
```

Notes for the backend:
- The website's honeypot, CAPTCHA, form token and per-visitor rate limits still run first; the CRM only ever hears from the backend, never from browsers.
- Keep the server clock on NTP; a drift over 5 minutes turns every call into a 401.
- The CRM rate limit is 60 per IP per 10 minutes, far above the website's own per-visitor limits.

## Security model

- **Who can call it:** only a holder of `CRM_INTAKE_SECRET`. The route is public at the network level (the CRM's login redirect skips `/api/intake`), so the HMAC signature is the authentication. Comparison is constant-time (`timingSafeEqual`).
- **Replay:** the timestamp is inside the signed string and must be within ±300 s, so a captured request is useless after 5 minutes. Within that window a replay with the same body hits the 10-minute duplicate rule and creates nothing.
- **Order of checks:** declared size → per-IP rate limit → secret configured → timestamp → body read with a hard 20 KB cap → signature → content type → JSON → schema. Nothing is parsed before the signature passes.
- **What it can do:** insert one row into `leads` with status `new`, owner unassigned. It cannot read anything back except the new lead's id, cannot set status, owner or dates, and never sets a cookie.
- **Audit:** every accepted lead writes `lead.intake` to the hash-chained audit log with the field names present and the kind, never the visitor's name, email or message. Bad signatures write `lead.intake_rejected` (no body content) so Watchtower can see probing.
- **Display:** lead text is shown in the CRM as plain text with line breaks preserved; no HTML from the website is ever rendered.
- **Data kept:** only the website's own form fields. No IP address or user agent of the visitor is forwarded or stored in the CRM.
