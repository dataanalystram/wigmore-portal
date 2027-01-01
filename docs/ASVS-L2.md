# OWASP ASVS 5.0 — Level 2 status (Wigmore Portal, branch `m11`, updated for `m12`)

Source: OWASP ASVS 5.0 (github.com/OWASP/ASVS, `5.0/en`), requirement ids and levels as published. Only L1 and L2 requirements that are relevant to this system are listed; a requirement not listed is N/A for this prototype (e.g. V5 file handling, V17 WebRTC, memory-safety items in V1.4, LDAP/XPath/LaTeX injection).

Status: **Done** (implemented, with a test that ran green in CI run **53061316207**), **Partial** (part implemented; the gap is stated), **N/A**, **UNTESTED** (needs infrastructure this repo cannot exercise), **Requires Mark** (a decision or environment owned outside this repo). Test names are quoted exactly; the job that runs each family: unit-security / contract / guard / DB → job `test`; authz-matrix and headers-check → job `test`; e2e console → jobs `test` and `e2e-xbrowser (firefox|webkit)`; e2e-admin → job `e2e-admin`; supply-chain-check, audit, SBOM → job `dependencies`; Semgrep → job `static-analysis`; gitleaks → job `secrets-scan`.

Explicitly not claimed: Keycloak MFA, WAF, TLS, KMS / secret management, a real reverse proxy, real Safari, penetration testing.


## V1 Encoding and Sanitization

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 1.1.1 | 2 | input is decoded or unescaped into a canonical form only once, it is only decoded when encoded data in that fo… | N/A | No custom decoding; JSON parsed once in `handler()` (`src/portal/api.ts`). |
| 1.1.2 | 2 | the application performs output encoding and escaping either as a final step before being used by the interpre… | Done | React escapes output; Semgrep `portal-no-dangerously-set-inner-html` (static-analysis job). |
| 1.2.1 | 1 | output encoding for an HTTP response, HTML document, or XML document is relevant for the context required, suc… | Done | React JSX escaping; no `dangerouslySetInnerHTML` (Semgrep rule, static-analysis). |
| 1.2.2 | 1 | when dynamically building URLs, untrusted data is encoded according to its context (e.g., URL encoding or base… | Done | URLs built with `URL`/`URLSearchParams` (`src/auth/keycloak.ts` startLogin); redirect `next` restricted by pattern (`auth/dev/route.ts`). |
| 1.2.3 | 1 | output encoding or escaping is used when dynamically building JavaScript content (including JSON), to avoid ch… | Done | `NextResponse.json`; no hand-built JS. |
| 1.2.4 | 1 | data selection or database queries (e.g., SQL, HQL, NoSQL, Cypher) use parameterized queries, ORMs, entity fra… | Done | Bind parameters only (`src/db/withActor.ts`); Semgrep `portal-sql-string-interpolation`; DB (portal_app) `rls: raw SELECT of another org by id returns nothing even with a hand-written query`. |
| 1.2.5 | 1 | the application protects against OS command injection and that operating system calls use parameterized OS que… | N/A | No OS command execution in the app. |
| 1.2.9 | 2 | the application escapes special characters in regular expressions (typically using a backslash) to prevent the… | Done | No user input in RegExp constructors (Semgrep p/nodejs, static-analysis). |
| 1.3.1 | 1 | all untrusted HTML input from WYSIWYG editors or similar is sanitized using a well-known and secure HTML sanit… | N/A | No WYSIWYG/HTML input; Payload rich text not used for portal output. |
| 1.3.2 | 1 | the application avoids the use of eval() or other dynamic code execution features such as Spring Expression La… | Done | No eval; production CSP has no `unsafe-eval` (headers-check `no 'unsafe-eval' in a production build`). |
| 1.3.6 | 2 | the application protects against Server-side Request Forgery (SSRF) attacks, by validating untrusted data agai… | Done | No server fetch of user-supplied URLs; only the configured Keycloak issuer (`src/auth/keycloak.ts`). |
| 1.3.7 | 2 | the application protects against template injection attacks by not allowing templates to be built based on unt… | N/A | No server-side templates built from input. |
| 1.3.11 | 2 | the application sanitizes user input before passing to mail systems to protect against SMTP or IMAP injection. | N/A | No mail sent (e-mail preview only, `src/lib/emailPreview.ts`). |
| 1.5.1 | 1 | the application configures XML parsers to use a restrictive configuration and that unsafe features such as res… | N/A | No XML parsing. |
| 1.5.2 | 2 | deserialization of untrusted data enforces safe input handling, such as using an allowlist of object types or … | Done | JSON only, validated by strict schemas (`src/lib/validate.ts`); authz-matrix area `input` (unknown field → 422). |

## V2 Validation and Business Logic

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 2.1.1 | 1 | the application's documentation defines input validation rules for how to check the validity of data items aga… | Done | Schemas per route (`src/app/(portal)/portal-api/**/route.ts`, `src/lib/validate.ts`); docs/WORKFLOW.md. |
| 2.2.1 | 1 | input is validated to enforce business or functional expectations for that input. This should either use posit… | Done | Server-side validation; DB test `answers: validation failure (out of range) is rejected with 422 and nothing is stored`. |
| 2.2.2 | 1 | the application is designed to enforce input validation at a trusted service layer. While client-side validati… | Done | Validation in `handler()` and services, not the client; authz-matrix area `input`. |
| 2.3.1 | 1 | the application will only process business logic flows for the same user in the expected sequential step order… | Done | Proposal / outcome state machines enforced by DB triggers: DB (portal_app) `approval: database triggers refuse self-approval and status forgery even with direct SQL`. |
| 2.3.2 | 2 | business logic limits are implemented per the application's documentation to avoid business logic flaws being … | Done | Per-route limits in `handler()`; frequency caps on rules (`frequencySchema`). |
| 2.3.3 | 2 | transactions are being used at the business logic level such that either a business logic operation succeeds i… | Done | One transaction per operation: DB (portal_app) `transactions: an error after writes rolls back the answer, its revision and its event together`. |
| 2.3.4 | 2 | business logic level locking mechanisms are used to ensure that limited quantity resources (such as theater se… | Done | Stale-fingerprint refusal: DB (portal_app) `approval: a stale fingerprint is refused (version changed since review)`; idempotency `workflow: a repeated execution with the same idempotency key does nothing twice`. |
| 2.4.1 | 2 | anti-automation controls are in place to protect against excessive calls to application functions that could l… | Partial | Per-instance limiter on every API, auth route and Payload auth (unit-security `F2 rate limiter …`, `F6 Payload auth throttle …`). Global/edge limit: Requires Mark. |

## V3 Web Frontend Security

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 3.2.1 | 1 | security controls are in place to prevent browsers from rendering content or functionality in HTTP responses i… | Done | `X-Content-Type-Options: nosniff`, correct Content-Type on JSON (`next.config.mjs`; headers-check). |
| 3.2.2 | 1 | content intended to be displayed as text, rather than rendered as HTML, is handled using safe rendering functi… | Done | Text rendered via React text nodes. |
| 3.3.1 | 1 | cookies have the 'Secure' attribute set, and if the '\__Host-' prefix is not used for the cookie name, the '__… | Done | Secure on https + `__Host-` (unit-security `F3 session cookie`). Real TLS: UNTESTED. |
| 3.3.2 | 2 | each cookie's 'SameSite' attribute value is set according to the purpose of the cookie, to limit exposure to u… | Done | SameSite=Lax on portal session and flow cookies (`src/auth/session.ts:26`), Origin check on every mutation (authz-matrix area `csrf`); Payload admin cookie SameSite=Strict + `csrf` allowlist (F11; e2e-admin `Admin cookie: HttpOnly SameSite=Strict, and a cookie-authenticated request from a foreign Origin is not signed in`). |
| 3.3.3 | 2 | cookies have the '__Host-' prefix for the cookie name unless they are explicitly designed to be shared with ot… | Done | `__Host-wp_session` on https (unit-security `F3 session cookie: __Host- prefix on https origins only`). |
| 3.3.4 | 2 | if the value of a cookie is not meant to be accessible to client-side scripts (such as a session token), the c… | Done | HttpOnly (`session.ts:26`); guard test `session cookie: sealed, tamper-evident, expires`. |
| 3.4.1 | 1 | a Strict‑Transport‑Security header field is included on all responses to enforce an HTTP Strict Transport Secu… | Partial | HSTS `max-age=63072000; includeSubDomains` on all responses (headers-check). Effective only over real TLS: UNTESTED. |
| 3.4.2 | 1 | the Cross-Origin Resource Sharing (CORS) Access-Control-Allow-Origin header field is a fixed value by the appl… | Done | No CORS headers emitted; cross-origin mutations refused (authz-matrix area `csrf`). |
| 3.4.3 | 2 | HTTP responses include a Content-Security-Policy response header field which defines directives to ensure the … | Partial | Portal: nonce CSP, `strict-dynamic`, no script `unsafe-inline`, `style-src-elem` nonce, `object-src 'none'`, `base-uri 'self'` (headers-check; e2e `CSP: no securitypolicyviolation on public and signed-in pages when no screenshot is taken (style-src-elem nonce, F7)` in Chromium, Firefox and WebKit). Inline style attributes allowed; `/admin` keeps a static policy with `unsafe-inline` (G-CSP-ADMIN). |
| 3.4.4 | 2 | all HTTP responses contain an 'X-Content-Type-Options: nosniff' header field. This instructs browsers not to u… | Done | nosniff on all responses (headers-check). |
| 3.4.5 | 2 | the application sets a referrer policy to prevent leakage of technically sensitive data to third-party service… | Done | `Referrer-Policy: strict-origin-when-cross-origin` (`next.config.mjs:43`; headers-check). |
| 3.4.6 | 2 | the web application uses the frame-ancestors directive of the Content-Security-Policy header field for every H… | Done | `frame-ancestors 'none'` + `X-Frame-Options: DENY` (headers-check). |
| 3.5.1 | 1 | Verify that, if the application does not rely on the CORS preflight mechanism to prevent disallowed cross-orig… | Done | Origin check (not CORS preflight) on every portal mutating endpoint, `null` refused (authz-matrix area `csrf`); Payload `/api` honours its cookie only for `PORTAL_ORIGIN` (F11, e2e-admin `Admin cookie: …`). |
| 3.5.3 | 1 | HTTP requests to sensitive functionality use appropriate HTTP methods such as POST, PUT, PATCH, or DELETE, and… | Done | All mutations are POST; sign-out is POST with Origin check. |
| 3.5.4 | 2 | separate applications are hosted on different hostnames to leverage the restrictions provided by same-origin p… | Requires Mark | Portal and website on separate hostnames is a deployment decision. |
| 3.5.5 | 2 | messages received by the postMessage interface are discarded if the origin of the message is not trusted, or i… | N/A | No postMessage listeners. |
| 3.7.1 | 2 | the application only uses client-side technologies which are still supported and considered secure. Examples o… | Done | No deprecated client tech; pinned current React/Next. |
| 3.7.2 | 2 | the application will only automatically redirect the user to a different hostname or domain (which is not cont… | Done | Redirects only to `origin()` or a same-origin path pattern (`auth/dev/route.ts`, `auth/callback/route.ts`). |

## V4 API and Web Service

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 4.1.1 | 1 | every HTTP response with a message body contains a Content-Type header field that matches the actual content o… | Done | JSON responses via `NextResponse.json`; headers-check checks API answers. |
| 4.1.2 | 2 | only user-facing endpoints (intended for manual web-browser access) automatically redirect from HTTP to HTTPS,… | Requires Mark | HTTP→HTTPS redirect belongs to the TLS terminator. |
| 4.1.3 | 2 | any HTTP header field used by the application and set by an intermediary layer, such as a load balancer, a web… | Done | Forwarding headers trusted only when `PORTAL_TRUSTED_PROXY=enabled` (`src/lib/publicRateLimit.ts:31-48`). Real proxy: UNTESTED. |
| 4.2.1 | 2 | all application components (including load balancers, firewalls, and application servers) determine boundaries… | Partial | Body size capped (413) and JSON required (415) in `handler()` (authz-matrix area `input`). Proxy/LB agreement on message boundaries: UNTESTED. |
| 4.3.1 | 2 | a query allowlist, depth limiting, amount limiting, or query cost analysis is used to prevent GraphQL or data … | N/A | GraphQL disabled (`src/payload.config.ts:23`). |
| 4.3.2 | 2 | GraphQL introspection queries are disabled in the production environment unless the GraphQL API is meant to be… | N/A | GraphQL disabled. |
| 4.4.1 | 1 | WebSocket over TLS (WSS) is used for all WebSocket connections. | N/A | No WebSockets. |

## V5 File Handling

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 5.1.1 | 2 | the documentation defines the permitted file types, expected file extensions, and maximum size (including unpa… | N/A | No file upload in the portal or the Payload collections in scope. |
| 5.2.1 | 1 | the application will only accept files of a size which it can process without causing a loss of performance or… | N/A | No file upload. |

## V6 Authentication

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 6.1.1 | 1 | application documentation defines how controls such as rate limiting, anti-automation, and adaptive response, … | Done | Rate limits and lockout documented: docs/SECURITY.md §2/§4, docs/SECURITY-REVIEW.md F2/F6. |
| 6.1.3 | 2 | Verify that, if the application includes multiple authentication pathways, these are all documented together w… | Done | Pathways: Keycloak OIDC (portal), Payload local auth (admin), dev personas (local build only); docs/SECURITY.md §2/§4; guard tests `next.config refuses dev personas with PORTAL_ENV=production`. |
| 6.2.1 | 1 | user set passwords are at least 8 characters in length although a minimum of 15 characters is strongly recomme… | Requires Mark | Portal passwords live in Keycloak (realm policy). Payload admin: Payload defaults; no length policy added. |
| 6.2.4 | 1 | passwords submitted during account registration or password change are checked against an available set of, at… | Requires Mark | Breached/common-password check: Keycloak policy; not implemented for Payload admin. |
| 6.2.12 | 2 | passwords submitted during account registration or password changes are checked against a set of breached pass… | Requires Mark | As 6.2.4. |
| 6.3.1 | 1 | controls to prevent attacks such as credential stuffing and password brute force are implemented according to … | Done | Payload lockout 5 / 15 min + per-client throttle (unit-security `Payload admin lockout …`, `F6 Payload auth throttle …`; e2e-admin `Admin lockout: 5 wrong passwords lock the account …`); Keycloak callback rate limit (`auth/callback/route.ts`). Keycloak brute-force detection: Requires Mark. |
| 6.3.2 | 1 | default user accounts (e.g., "root", "admin", or "sa") are not present in the application or are disabled. | Done | No default accounts; first-register refused (F1, unit-security `F1 payload users …`; authz-matrix area `payload`); seed admin only with an explicit `SEED_ADMIN_PASSWORD`. |
| 6.3.3 | 2 | either a multi-factor authentication mechanism or a combination of single-factor authentication mechanisms, mu… | UNTESTED | MFA is a Keycloak realm setting (Requires Mark); Payload admin has no MFA (recommend SSO for admins). |
| 6.3.4 | 2 | Verify that, if the application includes multiple authentication pathways, there are no undocumented pathways … | Done | No undocumented pathway: dev personas compiled out of production (client bundle scan + "Production build serves no persona sign-in" step). |
| 6.4.3 | 2 | a secure process for resetting a forgotten password is implemented, that does not bypass any enabled multi-fac… | Requires Mark | Password reset for portal users is Keycloak; Payload forgot-password throttled (F6) and mail is preview-only. |
| 6.8.2 | 2 | the presence and integrity of digital signatures on authentication assertions (for example on JWTs or SAML ass… | Done | ID and access token signatures verified against JWKS, algorithm allowlist RS256/ES256/PS256 (`src/auth/keycloak.ts:59-71`; contract `identity contract […]: wrong audience, wrong issuer, nonce mismatch and expired tokens are refused`). |
| 6.8.4 | 2 | Verify that, if an application uses a separate Identity Provider (IdP) and expects specific authentication str… | UNTESTED | `acr`/`amr` not checked; depends on the realm MFA policy (Requires Mark). |

## V7 Session Management

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 7.1.1 | 2 | the user's session inactivity timeout and absolute maximum session lifetime are documented, are appropriate in… | Done | Absolute lifetime 8 h (`SESSION_MAX_S`, `session.ts:11`); Keycloak re-check every 5 min (`keycloak.ts` REFRESH_EVERY_S). No separate inactivity timeout (see 7.3.1). |
| 7.2.1 | 1 | the application performs all session token verification using a trusted, backend service. | Done | Session unsealed server-side only (`readSessionToken`); guard test `session cookie: sealed, tamper-evident, expires`. |
| 7.2.2 | 1 | the application uses either self-contained or reference tokens that are dynamically generated for session mana… | Done | A256GCM-sealed self-contained token minted per sign-in (`session.ts:19`). Since M12 the sealed token also names a server-side session (`portal.sessions`), checked on every request. |
| 7.2.4 | 1 | the application generates a new session token on user authentication, including reauthentication, and terminat… | Done | New session token on every sign-in (`auth/callback`, `auth/dev`). |
| 7.3.1 | 2 | there is an inactivity timeout such that reauthentication is enforced according to risk analysis and documente… | Partial | No idle timeout separate from the 8 h absolute lifetime; Keycloak sessions end within 5 min of the IdP session ending (fail closed in `refreshIfDue`). |
| 7.3.2 | 2 | there is an absolute maximum session lifetime such that reauthentication is enforced according to risk analysi… | Done | 8 h absolute (`SESSION_MAX_S`); Payload `tokenExpiration` 8 h (`config.ts:165`). |
| 7.4.1 | 1 | when session termination is triggered (such as logout or expiration), the application disallows any further us… | Done | Server-side sessions (M12, `db/portal/008`): the cookie names a `portal.sessions` row; every request resolves the principal through it (`src/auth/actor.ts:20`); sign-out revokes it, Sign out everywhere revokes all of the person's sessions. db-m12 `sessions: …` ×4, e2e-m12 `Sessions: a copied session cookie … is refused (page and API 401) after sign-out` (run 53084018266). Portal sign-out does not end the Keycloak SSO session (Requires Mark, 7.6.1). |
| 7.4.2 | 1 | the application terminates all active sessions when a user account is disabled or deleted (such as an employee… | Partial | Keycloak-disabled users lose the session at the next refresh (≤ 5 min). Payload: Payload JWT until expiry. |
| 7.4.4 | 2 | all pages that require authentication have easy and visible access to logout functionality. | Done | Sign-out in the workspace shell (e2e `Account: service-email preference toggles and persists; sign-out ends the session`; test-id `sign-out` checked on the customer overview). |
| 7.6.1 | 2 | session lifetime and termination between Relying Parties (RPs) and Identity Providers (IdPs) behave as documen… | Partial | RP session re-validated against the IdP every 5 min; RP-initiated/back-channel logout not wired: Requires Mark. |
| 7.6.2 | 2 | creation of a session requires either the user's consent or an explicit action, preventing the creation of new… | Done | Session created only after the explicit Keycloak flow with state/nonce/PKCE. |

## V8 Authorization

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 8.1.1 | 1 | authorization documentation defines rules for restricting function-level and data-specific access based on con… | Done | docs/SECURITY.md §2–§4, ADR-006 (identity vs. organisation access), RLS policy comments in `db/portal/001_init.sql`. |
| 8.2.1 | 1 | the application ensures that function-level access is restricted to consumers with explicit permissions. | Done | Role gates server-side; authz-matrix area `role` and `pages` (9 personas). |
| 8.2.2 | 1 | the application ensures that data-specific access is restricted to consumers with explicit permissions to spec… | Done | RLS + services; authz-matrix area `idor` (every id endpoint × every persona, seeded and fixture foreign rows; same answer as a random id; row unchanged); DB (portal_app) `rls: a customer sees only their organisation`. |
| 8.2.3 | 2 | the application ensures that field-level access is restricted to consumers with explicit permissions to specif… | Done | Payload field access (`roles` `adminField`; `ruleVersion`, `fictional` read-only); strict API schemas (no mass assignment). |
| 8.3.1 | 1 | the application enforces authorization rules at a trusted service layer and doesn't rely on controls that an u… | Done | Enforced in route handlers, services and Postgres RLS (FORCE) as `portal_app`; DB (portal_app) `rls: portal_app is not superuser and cannot bypass RLS`. |
| 8.4.1 | 2 | multi-tenant applications use cross-tenant controls to ensure consumer operations will never affect tenants wi… | Done | Forced RLS on every tenant table (`001_init.sql:292`); DB (portal_app) `rls: inserting a row for another organisation is rejected (WITH CHECK)`, `roles alone grant nothing …`; authz-matrix area `idor`. |

## V9 Self-contained Tokens

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 9.1.1 | 1 | self-contained tokens are validated using their digital signature or MAC to protect against tampering before a… | Done | `jwtVerify` against JWKS (`keycloak.ts:59-71`); session A256GCM AEAD. |
| 9.1.2 | 1 | only algorithms on an allowlist can be used to create and verify self-contained tokens, for a given context. T… | Done | Allowlist RS256/ES256/PS256; `none` impossible with jose `jwtVerify`. |
| 9.1.3 | 1 | key material that is used to validate self-contained tokens is from trusted pre-configured sources for the tok… | Done | JWKS only from `${KEYCLOAK_ISSUER}/protocol/openid-connect/certs`; `jku`/`x5u`/`jwk` headers not honoured. |
| 9.2.1 | 1 | Verify that, if a validity time span is present in the token data, the token and its content are accepted only… | Done | exp/nbf with 30 s tolerance; contract `… expired tokens are refused`. |
| 9.2.2 | 2 | the service receiving a token validates the token to be the correct type and is meant for the intended purpose… | Done | Access token must be `typ: Bearer`; ID token used only for authentication (F5; contract `identity contract […]: access token without the portal audience, for another client (azp), not typ Bearer, or for another subject is refused`). |
| 9.2.3 | 2 | the service only accepts tokens which are intended for use with that service (audience). For JWTs, this can be… | Done | ID token aud = client; access token aud ⊇ portal audience (F5; same contract test). Realm audience mapper: Requires Mark. |
| 9.2.4 | 2 | Verify that, if a token issuer uses the same private key for issuing tokens to different audiences, the issued… | Requires Mark | Issuer-side (Keycloak realm keys and audiences). |

## V10 OAuth and OIDC

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 10.1.1 | 2 | tokens are only sent to components that strictly need them. For example, when using a backend-for-frontend pat… | Done | Tokens stay server-side inside the sealed HttpOnly session; never sent to the browser in clear. |
| 10.1.2 | 2 | the client only accepts values from the authorization server (such as the authorization code or ID Token) if t… | Done | state (sealed flow cookie) and nonce bound to the flow (`keycloak.ts` startLogin/finishLogin); contract `… nonce mismatch … refused`. |
| 10.2.1 | 2 | Verify that, if the code flow is used, the OAuth client has protection against browser-based request forgery a… | Done | PKCE S256 + state + nonce (`keycloak.ts` startLogin). |
| 10.2.2 | 2 | Verify that, if the OAuth client can interact with more than one authorization server, it has a defense agains… | N/A | One authorization server. |
| 10.3.1 | 2 | the resource server only accepts access tokens that are intended for use with that service (audience). The aud… | Done | As 9.2.3 (F5). |
| 10.3.2 | 2 | the resource server enforces authorization decisions based on claims from the access token that define delegat… | Done | Roles from verified access-token `realm_access`, unknown roles dropped (`mapRoles`); organisation access only from portal memberships (contract `… an identity never carries organisation access`). |
| 10.3.3 | 2 | if an access control decision requires identifying a unique user from an access token (JWT or related token in… | Done | User identified by `iss`+`sub` (`kc:<sub>`; access-token `sub` must equal ID-token `sub`). |
| 10.3.4 | 2 | Verify that, if the resource server requires specific authentication strength, methods, or recentness, it veri… | UNTESTED | No `acr`/`auth_time` requirement (MFA policy: Requires Mark). |
| 10.4.1 | 1 | the authorization server validates redirect URIs based on a client-specific allowlist of pre-registered URIs u… | Requires Mark | Authorization-server settings (redirect allowlist, code lifetime, grants, refresh rotation, scopes) are Keycloak realm configuration. |
| 10.4.10 | 2 | confidential client is authenticated for client-to-authorized server backchannel requests such as token reques… | Done | Confidential client authenticates to the token endpoint with client secret (Basic) (`keycloak.ts` tokenCall). Secret storage: KMS Requires Mark. |
| 10.5.1 | 2 | the client (as the relying party) mitigates ID Token replay attacks. For example, by ensuring that the 'nonce'… | Done | nonce checked on sign-in. |
| 10.5.2 | 2 | the client uniquely identifies the user from ID Token claims, usually the 'sub' claim, which cannot be reassig… | Done | `sub` from the verified ID token. |
| 10.5.3 | 2 | the client rejects attempts by a malicious authorization server to impersonate another authorization server th… | Done | Issuer pinned to `KEYCLOAK_ISSUER`; contract `… wrong issuer … refused`. |
| 10.5.4 | 2 | the client validates that the ID Token is intended to be used for that client (audience) by checking that the … | Done | ID token `aud` = client id, `azp` checked when present/multi-audience (F5). |
| 10.5.5 | 2 | Verify that, when using OIDC back-channel logout, the relying party mitigates denial of service through forced… | N/A | No back-channel logout endpoint. |

## V11 Cryptography

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 11.1.1 | 2 | there is a documented policy for management of cryptographic keys and a cryptographic key lifecycle that follo… | Requires Mark | Key lifecycle for `PAYLOAD_SECRET` / session key: KMS / secret manager. |
| 11.2.1 | 2 | industry-validated implementations (including libraries and hardware-accelerated implementations) are used for… | Done | Node crypto and `jose` only; no custom crypto. |
| 11.3.2 | 1 | only approved ciphers and modes such as AES with GCM are used. | Done | A256GCM for the session (`session.ts:19`). |
| 11.4.1 | 1 | only approved hash functions are used for general cryptographic use cases, including digital signatures, HMAC,… | Done | SHA-256 for client-key and subject hashes (`publicRateLimit.ts:47`, `securityLog.ts`). |
| 11.4.2 | 2 | passwords are stored using an approved, computationally intensive, key derivation function (also known as a "p… | Done | Payload admin passwords: Payload PBKDF2 (library default). Portal passwords: Keycloak. |
| 11.5.1 | 2 | all random numbers and strings which are intended to be non-guessable must be generated using a cryptographica… | Done | `randomBytes` for state/nonce/verifier, `crypto.randomUUID` for CSP nonces and ids. |

## V12 Secure Communication

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 12.1.1 | 1 | only the latest recommended versions of the TLS protocol are enabled, such as TLS 1.2 and TLS 1.3. The latest … | UNTESTED | TLS termination is infrastructure (Requires Mark). |
| 12.2.1 | 1 | TLS is used for all connectivity between a client and external facing, HTTP-based services, and does not fall … | UNTESTED | As 12.1.1; `__Host-`/Secure switch on for https origins. |
| 12.3.1 | 2 | an encrypted protocol such as TLS is used for all inbound and outbound connections to and from the application… | UNTESTED | TLS to Postgres and to Keycloak not configured in the prototype (Requires Mark). |

## V13 Configuration

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 13.1.1 | 2 | all communication needs for the application are documented. This must include external services which the appl… | Done | docs/SECURITY.md §1 component table; docs/THIRD-PARTY.md. |
| 13.2.2 | 2 | communications between backend application components, including local or operating system services, APIs, mid… | Done | Two DB roles: `portal_app` (NOSUPERUSER, NOBYPASSRLS) for tenant data, owner for Payload config only (`src/db/pool.ts`; DB (portal_app) `rls: portal_app is not superuser …`). |
| 13.3.1 | 2 | a secrets management solution, such as a key vault, is used to securely create, store, control access to, and … | Requires Mark | Secrets come from env; CI uses per-run throwaway secrets; compose requires them (`${VAR:?}`); no vault/KMS. |
| 13.3.2 | 2 | access to secret assets adheres to the principle of least privilege. | Partial | Least-privilege DB role for the app; CI `permissions: contents: read` (supply-chain-check). |
| 13.4.1 | 1 | the application is deployed either without any source control metadata, including the .git or .svn folders, or… | Done | `.dockerignore` excludes `.git`; Dockerfile runs as `USER node`. |
| 13.4.2 | 2 | debug modes are disabled for all components in production environments to prevent exposure of debugging featur… | Done | Dev personas and `unsafe-eval` absent in production builds (guard tests; headers-check). |
| 13.4.5 | 2 | documentation (such as for internal APIs) and monitoring endpoints are not exposed unless explicitly intended. | Done | Payload admin only for staff (`access.admin`); GraphQL off. |

## V14 Data Protection

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 14.1.1 | 2 | all sensitive data created and processed by the application has been identified and classified into protection… | Done | Fictional data only; sensitive data = tenant journeys/answers/proposals, tokens in session (docs/SECURITY.md §1). |
| 14.2.1 | 1 | sensitive data is only sent to the server in the HTTP message body or header fields, and that the URL and quer… | Done | No tokens or PII in URLs (ids only); logs replace UUIDs in routes with `:id`. |
| 14.2.2 | 2 | the application prevents sensitive data from being cached in server components, such as load balancers and app… | Done | `Cache-Control: private, no-store` on `/workspace`, `/internal`, `/portal-api` (headers-check). |
| 14.2.3 | 2 | defined sensitive data is not sent to untrusted parties (e.g., user trackers) to prevent unwanted collection o… | Done | No third-party trackers; first-party `/track` only with performance consent (e2e-m11 withdrawal test). |
| 14.3.2 | 2 | the application sets sufficient anti-caching HTTP response header fields (i.e., Cache-Control: no-store) so th… | Done | As 14.2.2. |
| 14.3.3 | 2 | data stored in browser storage (such as localStorage, sessionStorage, IndexedDB, or cookies) does not contain … | Done | Session in an HttpOnly sealed cookie; consent cookie holds no PII. |

## V15 Secure Coding and Architecture

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 15.1.1 | 1 | application documentation defines risk based remediation time frames for 3rd party component versions with vul… | Partial | Audit gates in CI (prod high 0, full tree high); remediation time frames not yet written (Requires Mark). |
| 15.1.2 | 2 | an inventory catalog, such as software bill of materials (SBOM), is maintained of all third-party libraries in… | Done | CycloneDX SBOM artifact (`dependencies` job). |
| 15.2.1 | 1 | the application only contains components which have not breached the documented update and remediation time fr… | Done | `npm audit` gates; exact pins; supply-chain-check (registry, age, integrity, exact pins). |
| 15.2.2 | 2 | the application has implemented defenses against loss of availability due to functionality which is time-consu… | Done | Body caps, rate limits, DB `statement_timeout` 15 s (DB (portal_app) `pool: the portal_app pool bounds statements …`, F8). |
| 15.2.3 | 2 | the production environment only includes functionality that is required for the application to function, and d… | Done | Dev-only features compiled out (guard tests; client bundle scan). |
| 15.3.1 | 1 | the application only returns the required subset of fields from a data object. For example, it should not retu… | Done | Services return view models, not rows; identity contract returns only `sub`,`roles`. |
| 15.3.3 | 2 | the application has countermeasures to protect against mass assignment attacks by limiting allowed fields per … | Done | Strict schemas reject unknown fields (authz-matrix area `input`). |
| 15.3.4 | 2 | all proxying and middleware components transfer the user's original IP address correctly using trusted data fi… | Partial | Client address only from a trusted proxy (`publicRateLimit.ts:31-48`); real proxy UNTESTED. |
| 15.3.5 | 2 | the application explicitly ensures that variables are of the correct type and performs strict equality and com… | Done | TypeScript strict + validators; strict equality in auth checks. |
| 15.3.6 | 2 | JavaScript code is written in a way that prevents prototype pollution, for example, by using Set() or Map() in… | Done | JSON.parse into validated schemas; no deep merge of user input. |

## V16 Security Logging and Error Handling

| # | L | Requirement (abridged) | Status | Evidence |
|---|---|---|---|---|
| 16.1.1 | 2 | an inventory exists documenting the logging performed at each layer of the application's technology stack, wha… | Done | docs/SECURITY-REVIEW.md F9 (portal.refused, portal.auth, portal.audit_events, Payload logger with redaction). |
| 16.2.1 | 2 | each log entry includes necessary metadata (such as when, where, who, what) that would allow for a detailed in… | Done | JSON lines with evt, status/outcome, route, hashed client/subject, ISO time (`src/lib/securityLog.ts`). |
| 16.2.5 | 2 | when logging sensitive data, the application enforces logging based on the data's protection level. For exampl… | Done | Scrubbing (unit-security `F4 logs …`, `Security log lines: … no PII …`). |
| 16.3.1 | 2 | all authentication operations are logged, including successful and unsuccessful attempts. Additional metadata,… | Done | `portal.auth` success/failure/sign-out (F9). Payload admin login failures: Payload lockout counters, no separate log line. |
| 16.3.2 | 2 | failed authorization attempts are logged. For L3, this must include logging all authorization decisions, inclu… | Done | `portal.refused` for pre-service refusals; denials in `portal.audit_events` kept after rollback (DB (portal_app) `idor: customer requesting another org journey gets not-available and a sanitised audit row`). |
| 16.3.3 | 2 | the application logs the security events that are defined in the documentation and also logs attempts to bypas… | Done | Rate-limit refusals logged (`portal.refused` reason `rate-limit`; `portal.auth` reason `rate-limit`). |
| 16.4.1 | 2 | all logging components appropriately encode data to prevent log injection. | Done | JSON-encoded single lines (unit-security `Security log lines: one JSON line, no PII, no log injection …`). |
| 16.4.2 | 2 | logs are protected from unauthorized access and cannot be modified. | Partial | `audit_events` append-only for the app role (DB (portal_app) `rls: append-only tables cannot be updated or deleted by the app role`); stdout log protection: Requires Mark. |
| 16.4.3 | 2 | logs are securely transmitted to a logically separate system for analysis, detection, alerting, and escalation… | Requires Mark | No log shipping in the prototype. |
| 16.5.1 | 2 | a generic message is returned to the consumer when an unexpected or security-sensitive error occurs, ensuring … | Done | Generic errors from `handler()`; DB errors scrubbed; e2e-faults (database down → error boundary). |
| 16.5.2 | 2 | the application continues to operate securely when external resource access fails, for example, by using patte… | Done | IdP down → signed out (`refreshIfDue` fail closed); e2e-faults 3/3. |
| 16.5.3 | 2 | the application fails gracefully and securely, including when an exception occurs, preventing fail-open condit… | Done | Fail closed on auth/scope errors (no scope → zero rows: DB (portal_app) `rls: with no scope set, every tenant table returns zero rows`). |

## Summary

Done: 103, N/A: 14, Partial: 11, Requires Mark: 11, UNTESTED: 6 (of 145 listed requirements). M12: 7.4.1 Partial → Done (server-side session revocation, run 53084018266).
