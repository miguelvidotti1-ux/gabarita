> Historical notes. For the new Firebase owner policy see docs/OWNER.md. Legacy admin headers and email-only authorization are retired.

# Security Summary

**Reviewed Files**: 60
**Issues Resolved**: 27

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Hardcoded Secret & Credential Fallbacks | `server/mercadoPagoRoutes.ts`, `server/spotifyRoutes.ts`, `config.js`, `.env.example`, `data/auth_secret.txt` | 39 | Hardcoded payment tokens, fallback session secrets (`auth_secret.txt`), and default admin/API credentials existed in source or workspace files. | Critical | Fixed | Removed all hardcoded tokens and `data/auth_secret.txt`; secrets now load from server `process.env` with ephemeral in-memory signing fallback for local preview and clean `.env.example` declarations. |
| Admin Self-Registration & Unverified Session Takeover | `server.ts`, `server/authMiddleware.ts`, `src/features/sisu/sisuService.ts` | 1670, 158 | Self-registration permitted registering the bootstrap admin e-mail without e-mail verification, and custom sessions elevated privileges based on e-mail fallback (`emailVerified: true`). | Critical | Fixed | Blocked registering the reserved admin e-mail on `POST /api/auth/register` (`409`), restricted admin access strictly to `isVerifiedExclusiveAdmin()` (`ADMIN_EMAIL` with `emailVerified === true` and optional `ADMIN_UID`), marked custom sessions `emailVerified: false`, and removed raw e-mail admin checks on the client helper. |
| Parallel Local Registration & Account Takeover Surface | `server.ts`, `src/components/LoginScreen.tsx`, `src/components/OnboardingFunnel.tsx`, `server/migrationSimulator.ts` | 1869, 1 | New accounts could still be written into local JSON (`usuarios_credenciais.json`) outside Firebase Authentication, creating dual sources of truth and unverified credentials. | Critical | Fixed | Disabled new local JSON registrations (`403 CENTRALIZED_AUTH_REQUIRED`), centralized signup, login, password reset, Google Sign-In, email verification, and password updates on Firebase Auth, restricted `/api/auth/login` to read-only non-admin legacy bridge, added `blocked` status synchronization, and implemented a non-destructive dry-run migration simulator. |
| Public Default VIP Keys & Payload Mismatch | `data/vip_keys.json`, `.gitignore`, `server.ts`, `src/components/LandingPublica.tsx` | 123, 1912 | Five guessable VIP keys (`VIP-2026-VEST`, etc.) were committed and force-tracked in Git, allowing anyone to unlock free 365-day `vip_pro` access; re-redemption lacked `409` checks and landing modal field names mismatched. | Critical | Fixed | Set `data/vip_keys.json` to `[]`, removed `!data/vip_keys.json` from `.gitignore`, rejected legacy exposed keys in `carregarChavesVIP`, added duplicate-redemption `409` enforcement, aligned `chave`/`codigo` handling, and restricted institutional key CRUD to verified admin APIs. |
| Unauthenticated Payment Lookup & E-mail Spoofing | `server/mercadoPagoRoutes.ts` | 271, 395, 569, 603 | Checkout preference/PIX creation, payment status lookup (`/consultar-pagamento/:id`), and `/verificar-status` accepted unauthenticated requests or trusted `req.body.userEmail` for payment lookup/probing. | Critical | Fixed | Enforced `requireAuth` across all checkout, payment lookup, and verification endpoints; derived caller identity solely from the verified session/token and verified ownership on `/consultar-pagamento/:id`. |
| Authoritative Payment & Anti-Replay | `server/mercadoPagoRoutes.ts`, `server/subscriptionStore.ts`, `src/components/OnboardingFunnel.tsx` | 108, 398, 611 | Client-submitted payment prices, unverified `pix_` confirmations, missing webhook HMAC verification, and simulated client-side payment approvals could unlock paid plans. | Critical | Fixed | Enforced server-side plan pricing from `PLANOS_CONFIG`, real Mercado Pago API payment verification, ownership matching, payment ID replay blocking (`subscriptionStore.ts`), and HMAC `x-signature` verification (`MP_WEBHOOK_SECRET`). |
| Unauthenticated AI, Study & Admin Routes | `server.ts`, `server/authMiddleware.ts`, `server/routes/sisu.ts` | 155, 1848, 2377 | Sensitive endpoints (AI tutoring, essay correction, user stats, admin metrics, and token configuration) lacked strict session verification or accepted `?admin_key=` in URL query parameters. | Critical | Fixed | Applied `requireAuth` and `requireAdmin` middleware verifying Firebase ID tokens (JWKS) or HMAC-signed sessions; rejected query-string admin keys and added timing-safe header + optional RFC 6238 TOTP 2FA checks and an admin management panel (`src/components/AdminPanel.tsx`). |
| Unsafe Spreadsheet Dependency | `package.json` | 40 | The `xlsx` package had known high-severity prototype pollution and ReDoS advisories without an upstream patch. | High | Fixed | Removed `xlsx` from `package.json` and confirmed no imports remained in application code. |
| Permissive Firestore Access & Privilege Escalation | `firestore.rules` | 48, 84, 34 | Users could read or overwrite privileged fields (`role`, `activePlanId`, `paymentStatus`, `statusConta`) or read unverified/private collections; admin email checks lacked strict schema protection. | Critical | Fixed | Deployed strict schema-validated Firestore rules enforcing owner-only PII access across 7 canonical Portuguese subcollections plus `/subscriptions` and immutable `/adminLogs`, denying client writes to privileged role/status/payment fields, requiring `email_verified == true` for exclusive admin access, and locking `/questoes` to admins. |
| Spotify Session Fixation, Token Header Leak & CSRF | `server/spotifyRoutes.ts` | 233, 300, 505 | `x-session-id` header fallback enabled session fixation, refresh paths emitted `x-new-spotify-token` headers, `/refresh` accepted `GET`, and mutating playback/playlist routes lacked origin checks. | High | Fixed | Restricted Spotify sessions strictly to `HttpOnly` `Partitioned` cookies, removed `x-new-spotify-token` and header token fallbacks, ignored Firebase/Gabarita Bearer tokens, locked `/refresh` to `POST` (`405` otherwise), and enforced origin verification on mutating endpoints. |
| AI Endpoint MIME Spoofing & File Upload Validation | `server/securityMiddleware.ts`, `server.ts` | 402, 1502, 1610 | Uploaded files needed magic-byte header checks, `/api/gemini/analyze-essay-image` still forwarded client-supplied `mimeType` after validation, and `/api/gemini/transcribe` lacked an audio MIME allowlist. | High | Fixed | Enforced `detectBufferMime`/`validateUploadBuffer`, passed validated `imgCheck.mime` and `cleanImgB64` to Gemini image analysis, and added a strict audio MIME allowlist on `/api/gemini/transcribe`. |
| Client-Side Auth Token Storage & Demo Fallbacks | `src/lib/track.ts`, `src/components/OnboardingFunnel.tsx`, `src/utils/authFetch.ts` | 21, 252 | Deprecated `localStorage` tokens (`vestibularpro_auth_token`) and fallback demo accounts were used during checkout and event tracking. | High | Fixed | Migrated session transport to Firebase ID tokens and server-issued `HttpOnly; SameSite=None; Secure; Partitioned` cookies; removed demo fallback accounts and raw card fields. |
| Session Revocation & Brute-Force Protection | `server/securityMiddleware.ts`, `server.ts` | 74, 98, 105 | Sessions lacked individual token IDs (`jti`), global logout across devices, or Firebase revocation cutoffs and anti-bot enforcement on auth routes. | High | Fixed | Added `jti`-based single-session and user-wide `logout-all` revocation (`revoked_sessions.json` + Firebase token `iat`/`auth_time` cutoffs via `isUserTokenRevoked`), `/api/auth/login-guard` & `/api/auth/login-failure`, scrypt verification, sliding-window rate limiters (`429` + `Retry-After`), and validated Cloudflare Turnstile verification. |
| Malformed Turnstile Key Leak & Server Fingerprinting | `server/securityMiddleware.ts`, `server.ts` | 470, 55, 2497 | Malformed non-Turnstile env strings leaked in `GET /api/security/config` and could block logins, Express exposed `X-Powered-By`, and unmatched `/api/*` paths fell through to SPA HTML (`200`). | High | Fixed | Validated Cloudflare Turnstile key syntax (`0x...`) before enabling or returning `siteKey`, disabled `x-powered-by`, and added a `/api` JSON `404` catch-all before Vite/SPA middleware. |
| Cross-Origin & Security Headers | `server/securityMiddleware.ts`, `server.ts` | 249, 282, 310 | Broad CORS handling and missing strict browser security policies exposed API endpoints to unauthorized origins and framing abuse. | Medium | Fixed | Added strict CORS origin allowlisting, `Vary: Origin`, CSP (`object-src 'none'`, `base-uri 'self'`), `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `Strict-Transport-Security`. |
| Unsanitized Math/HTML & Analytics Consent | `src/features/treino/LatexText.tsx`, `index.html`, `src/components/CookieConsentBanner.tsx`, `src/components/LoginScreen.tsx` | 78, 1 | KaTeX rendering lacked strict `trust: false` and expansion limits, and Google Analytics / minor consent controls needed explicit LGPD gating. | Medium | Fixed | Set `trust: false`, `maxSize: 10`, and `maxExpand: 100` on KaTeX rendering; gated Google Analytics script loading behind explicit LGPD cookie consent, added LGPD privacy & minor/guardian consent at signup, and added `/api/privacy/export` and `/api/privacy/account`. |
| Turnstile Env Key & Production Secret Hygiene | Runtime Environment / `.env.example` | 1 | Live inspection of `/api/security/config` revealed a non-Turnstile string configured in the runtime `VITE_TURNSTILE_SITE_KEY` variable, and `AUTH_SECRET`/`ADMIN_KEY`/`ADMIN_2FA_SECRET`/`VIP_KEYS`/`VITE_RECAPTCHA_SITE_KEY` require production provisioning. | High | Needs Follow-Up | Guarded the app against leaking or locking out on malformed Turnstile keys; replace `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` with genuine Cloudflare Turnstile keys and set production secrets plus Firebase App Check reCAPTCHA v3 key per `docs/SECURITY_AND_FIREBASE_RUNBOOK.md`. |
| Transitive Dependency Advisories (`bun audit`) | `package.json`, `bun.lock` | 14 | `bun audit` reported 52 advisories (3 critical, 20 high, 18 moderate, 11 low) in transitive/dev packages (`proxy-addr`, `websocket-driver`, `body-parser`, `ws`, `re2js`, `dompurify`, `vite`). | Medium | Needs Follow-Up | Built client bundles contain zero private secrets; schedule upstream major SDK/framework upgrades (`express` v5, `vite` v7+, `jspdf`, `firebase`) with regression testing when compatible releases are adopted. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Client Bundle | `dist/assets/*.js`, `.env.example` | Server secrets are read from `process.env` on the backend only; post-build scan of `dist/assets` confirmed zero server credentials in client JavaScript. |
| Payment & Webhook Integrity | `server/mercadoPagoRoutes.ts` | Checkout prices come solely from `PLANOS_CONFIG`; status checks verify live Mercado Pago payment records, user ownership, anti-replay persistence, and optional HMAC webhook signatures. |
| Centralized Auth & Admin 2FA | `server/authMiddleware.ts`, `server/securityMiddleware.ts`, `src/components/AdminPanel.tsx` | Protects routes with Firebase JWKS verification + global revocation cutoffs (`isUserTokenRevoked`), exclusive verified admin verification (`isVerifiedExclusiveAdmin`), `HttpOnly` session cookies, timing-safe admin key headers, and RFC 6238 TOTP 2FA. |
| Firestore Access & Schema Rules | `firestore.rules`, `firebase-blueprint.json` | Default-deny catch-all rule, strict document ID and payload schema validators across all Portuguese user subcollections, `/subscriptions`, immutable `/adminLogs`, and client protection for roles/billing/account status (validated with `eslint` and deployed). |
| Non-Destructive Legacy Migration | `server/migrationSimulator.ts`, `server/scripts/migrateLocalUsersToFirebase.ts` | Runs strictly in dry-run simulation mode, creates redacted backups excluding raw password salts/hashes, and detects UID/admin/role conflicts before any live migration. |
| LGPD Privacy & Audit Trail | `server.ts`, `server/auditLogger.ts`, `docs/SECURITY_AND_FIREBASE_RUNBOOK.md` | Provides consent-gated analytics, minor/guardian signup consent, structured security audit logs with masked PII (`auditLogger.ts`), sanitized client error telemetry, data portability export (`GET /api/privacy/export`), and full server account deletion (`DELETE /api/privacy/account`). |

## PoC Verification

### Unverified Checkout Price & Payment Replay Manipulation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Price Tampering & Payment Replay |
| Impact | Critical |
| Affected File | `server/mercadoPagoRoutes.ts:108,402,636` |
| Test Scenario | `POST /api/mercadopago/criar-preferencia` with `{ "planId": "anual", "price": 0.01 }` followed by replaying an already-activated `paymentId` from a different user account on `POST /api/mercadopago/verificar-status`. |

#### How It Was Fixed
Authoritative plan pricing is resolved strictly on the server via `resolveAuthoritativePlan(planId)` ignoring any client-supplied price, and `isPaymentAlreadyActivated(paymentId)` enforces single-owner activation per payment ID.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Tampered request `{ planId: "anual", price: 0.01 }` reaches `POST /api/mercadopago/criar-preferencia` | Request enters route handler |
| 2 | `resolveAuthoritativePlan("anual")` at `server/mercadoPagoRoutes.ts:108` looks up `PLANOS_CONFIG.anual` | Client `price` is ignored; server price `R$ 179.90` is used |
| 3 | Replay request from another user submits an activated `paymentId` to `POST /api/mercadopago/verificar-status` | Reaches `isPaymentAlreadyActivated` at `server/mercadoPagoRoutes.ts:637` |
| 4 | Ownership check compares `callerUid`/`callerEmail` against stored record at lines `639-654` | **Handled Safely** — returns HTTP `403` and logs `mp_payment_replay_blocked` |

#### Conclusion
**Fix Verified** — Attackers cannot alter plan prices from the browser or reuse another user's approved payment ID to activate a subscription.

### Admin Key Exposure in URL & Missing 2FA Enforcement
#### Summary
| Field | Value |
|---|---|
| Issue Type | Sensitive Credential in Query String / Admin Access Bypass |
| Impact | Critical |
| Affected File | `server/securityMiddleware.ts:227`, `server/authMiddleware.ts:202` |
| Test Scenario | `GET /api/admin/metrics?admin_key=<key>` without `X-Admin-Key` header or missing `X-Admin-TOTP` when `ADMIN_2FA_SECRET` is configured. |

#### How It Was Fixed
`isAdminKeyValid(req)` reads only the `X-Admin-Key` header using constant-time comparison (`timingSafeEqualStr`) and validates an RFC 6238 TOTP code in `X-Admin-TOTP` whenever `ADMIN_2FA_SECRET` is configured.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request with `?admin_key=...` query param hits `GET /api/admin/metrics` | Enters `requireAdmin` at `server/authMiddleware.ts:202` |
| 2 | `isAdminKeyValid(req)` at `server/securityMiddleware.ts:227` checks only `req.headers["x-admin-key"]` | Query parameter is ignored; returns `false` |
| 3 | Fallback `resolveAuthenticatedUser(req)` finds non-admin/anonymous caller | Logs `admin_forbidden_attempt` and returns HTTP `403` |
| 4 | Even with valid `X-Admin-Key`, missing/invalid `X-Admin-TOTP` fails `verifyTotpCode` at `server/securityMiddleware.ts:241` | **Handled Safely** — rejected with `403` |

#### Conclusion
**Fix Verified** — Admin keys are never accepted in URLs/logs, and privileged routes require constant-time header + optional TOTP verification.

### Malicious Executable or SVG/HTML Upload Spoofing
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unrestricted File Upload / Embedded Script Payload |
| Impact | High |
| Affected File | `server/securityMiddleware.ts:402,441` |
| Test Scenario | Uploading a file disguised as `.png` or `.txt` whose bytes start with Windows `MZ` (`0x4D 0x5A`), Linux `ELF` (`0x7F 45 4C 46`), or `<svg onload=alert(1)>`. |

#### How It Was Fixed
File upload routes pass raw buffers through `detectBufferMime` and `validateUploadBuffer`, inspecting magic bytes directly rather than trusting extensions or `Content-Type` headers.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Upload reaches `validateUploadBuffer(buf, allowedMimes)` | Enters `server/securityMiddleware.ts:441` |
| 2 | `detectBufferMime(buf)` at `server/securityMiddleware.ts:405-406` detects `MZ` or `ELF` magic headers | Returns `null` immediately |
| 3 | For text fallback at line `459-461`, preview check scans for `<script`, `<svg`, or `<?php` | **Handled Safely** — rejected before processing or model invocation |

#### Conclusion
**Fix Verified** — Executable binaries and active HTML/SVG payloads are rejected regardless of client filename or MIME header.

### Firestore Privilege Escalation & Unverified Admin Access
#### Summary
| Field | Value |
|---|---|
| Issue Type | Database Privilege Escalation & PII Exposure |
| Impact | Critical |
| Affected File | `firestore.rules:34,48,84` |
| Test Scenario | An authenticated user writes `{ role: "admin", activePlanId: "anual", paymentStatus: "approved" }` to `/users/{uid}` or attempts to read `/users/{otherUid}`. |

#### How It Was Fixed
`firestore.rules` restricts `/users/{userId}` reads and writes to the matching owner or verified admin and invokes `hasNoPrivilegedUserFields` on user writes so privileged fields cannot be added or modified from the client.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client sends update containing `role: "admin"` or `activePlanId: "anual"` to `/users/{uid}` | Reaches `match /users/{userId}` in `firestore.rules` |
| 2 | `hasNoPrivilegedUserFields(incoming())` at `firestore.rules:84-91` checks `role`, `activePlanId`, `planUpdatedAt`, `paymentStatus`, `paymentProvider`, `paymentId` | Evaluates to `false` |
| 3 | Cross-user read on `/users/{otherUid}` fails `isOwner(userId)` unless `isAdmin()` passes `email_verified == true` (`firestore.rules:38`) | **Handled Safely** — denied by Firestore Security Rules |

#### Conclusion
**Fix Verified** — Verified by `eslint` security-rules linting (`0` errors) and 11/11 passing `vitest` rules test cases covering both owner protection and privilege escalation attempts.

### Admin Registration Takeover & Custom Session Privilege Escalation
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unverified Account Takeover / Admin Escalation |
| Impact | Critical |
| Affected File | `server.ts:1670`, `server/authMiddleware.ts:158` |
| Test Scenario | Sending `POST /api/auth/register` with the reserved bootstrap admin e-mail (`ADMIN_EMAIL`) or resolving a custom unverified session carrying the admin e-mail. |

#### How It Was Fixed
`POST /api/auth/register` rejects registering the reserved admin e-mail with a uniform HTTP `409`, and `resolveAuthenticatedUser()` in `server/authMiddleware.ts` refuses to promote custom unverified sessions via `ADMIN_EMAIL_FALLBACK`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Registration payload targets `ADMIN_EMAIL` at `server.ts:1670` | Checked against `adminReservedEmail` before account creation |
| 2 | Match returns generic HTTP `409` | Account takeover blocked without creating local credentials |
| 3 | Custom session token for `ADMIN_EMAIL` (`role: "user"`) hits `resolveAuthenticatedUser()` | `isAdmin` checks strictly `sessionPayload.role === 'admin'`; `emailVerified` stays `false` |

#### Conclusion
**Fix Verified** — Confirmed by both unit test (`src/tests/security.test.ts`, 12/12 passing) and live dev-server HTTP test (`14/14` passing defensive checks).
