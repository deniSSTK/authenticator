# Authenticator

Authenticator is a B2B2C two-factor authentication (2FA) project based on RFC 6238. Third-party services redirect users to our frontend to connect an authenticator or confirm a sign-in using a time-based one-time password (TOTP). Code entry and verification happen exclusively through our frontend and backend. Integrators create sessions and retrieve verified results through a server-to-server API; they never collect TOTP codes or submit them for verification.

## Project status

- **Backend** - The Axum server reads configuration from environment variables, opens a PostgreSQL connection pool at startup, and serves `GET /healthz`. The health endpoint returns `{"status":"ok"}` as a liveness check.
- **Authentication** - The `register`, `login`, `refresh`, and `me` routes are wired with typed response DTOs and shared JSON errors. They return `501 Not Implemented` after any initial input checks. An SQL insert for users exists, and the registration service has draft types. Password hashing, token issuance, and session management are pending.
- **Database** - Docker Compose configures PostgreSQL 18. The initial migration defines `users`, `user_sessions`, `applications`, `api_keys`, and `totp_enrollments`. Redirect allowlists, browser flow sessions, result codes, and webhook delivery storage are planned.
- **Frontend** - `frontend/` is a placeholder for the planned Angular client. The DTOs below are intended for frontend mocks.
- **Integration demo** - `integration-demo/` is a Git submodule for a planned example application. Its pinned revision currently contains a license only.
- **Integrations** - Redirect-based enrollment and sign-in confirmation, result exchange, and webhooks are planned. The contracts below replace the earlier direct verification design; compatibility with that unimplemented design is not required.

## Technology stack

- **Backend** - Rust (2024 edition), Axum 0.8, and Tokio.
- **Database** - PostgreSQL 18 and SQLx 0.9.1.
- **Cryptography** - Argon2id for password hashing, AES-256-GCM for envelope encryption, HMAC-SHA256 for webhook signatures, and `totp-rs` for TOTP are planned.
- **Frontend** - Angular is planned.

## Planned frontend

1. **Application dashboard** - Manage the applications you own, their settings, and their API keys.
2. **Personal code vault** - View your own current TOTP codes for linked services.
3. **Authentication** - Create an account and sign in to access the dashboard and your codes.

## Repository structure

```text
authenticator/
├── .env.example              # Docker Compose database settings
├── .gitignore
├── .gitmodules               # Integration demo submodule configuration
├── docker-compose.yml        # Local PostgreSQL service
├── LICENSE
├── README.md
├── backend/
│   ├── .env.example          # Backend environment settings
│   ├── Cargo.toml
│   ├── Cargo.lock
│   ├── migrations/           # PostgreSQL schema migrations
│   └── src/
│       ├── api.rs             # Shared HTTP response and error exports
│       ├── api/               # JSON errors and response helpers
│       ├── auth.rs            # Authentication module and router export
│       ├── auth/
│       │   ├── http.rs        # HTTP module declarations
│       │   ├── http/          # Auth routes and request and response DTOs
│       │   ├── repo.rs        # SQL queries for authentication
│       │   └── service.rs     # Draft registration service types
│       ├── config.rs          # Environment configuration
│       ├── state.rs           # Shared PostgreSQL pool
│       └── main.rs            # HTTP server entry point
├── frontend/
│   └── .gitkeep              # Placeholder for the Angular client
└── integration-demo/         # Git submodule for an example integration
```

Initialize the integration demo after cloning, or clone with `git clone --recurse-submodules <repository-url>`.

```bash
git submodule update --init --recursive
```

The demo is maintained in [authenticator-integration-demo](https://github.com/deniSSTK/authenticator-integration-demo). Its implementation and startup instructions will live in that repository.

## Planned architecture and security

The following design describes planned behavior. Authentication, encryption, TOTP, and webhook delivery are not yet implemented.

1. **User plane (`/v1/auth/*`, `/v1/applications/*`, `/v1/vault/*`)** - The browser sends a short-lived JWT access token and a rotating refresh token in `HttpOnly` cookies scoped to their respective routes.
2. **B2B runtime plane (`/v1/totp/*`)** - Third-party backends authenticate server-to-server requests with `X-API-Key`. The API checks the key's application and scopes for each operation. Keys stay on the integrator's backend and never appear in browser code or URLs. These routes create browser sessions, exchange result codes, and manage enrollment state. There is no integrator-facing endpoint for checking a TOTP code.

### Envelope encryption

- **Key encryption key (KEK)** - `KEY_ENCRYPTION_KEY` is a standard Base64-encoded 32-byte master key. Decode and validate it at startup, then hold the decoded key in process memory. It protects both enrollment DEKs and webhook signing secrets.
- **Data encryption key (DEK)** - Each TOTP enrollment gets its own 32-byte key. AES-256-GCM encrypts the TOTP secret with the DEK, and the KEK encrypts the DEK.
- **Additional authenticated data (AAD)** - The user ID and enrollment ID bind the ciphertext to its enrollment record.
- **Webhook signing secrets** - Encrypt each configured secret directly with AES-256-GCM using the KEK, and store the ciphertext with authentication tag in `encrypted_webhook_secret` and the 12-byte nonce in `webhook_secret_nonce`. Both fields are nullable and must be either present together or absent together. Use `webhook_secret:<application_id>` as AAD. Generate a fresh random nonce for every encryption; never reuse a nonce with the same key, including across DEK and webhook-secret encryption. Keep the KEK outside the database. KEK rotation must cover both kinds of encrypted data.

### TOTP replay protection

TOTP codes will use a 30-second time step by default. Our backend accepts a matching step only if it is newer than `last_verified_step` for that enrollment, using an atomic PostgreSQL update. The replay-protection update, confirmation session completion, and result-code issuance must commit in the same transaction so concurrent submissions cannot complete the flow twice.

```sql
UPDATE totp_enrollments
SET last_verified_step = $1, updated_at = NOW()
WHERE id = $2
  AND status = 1
  AND deleted_at IS NULL
  AND (last_verified_step IS NULL OR last_verified_step < $1)
RETURNING id;
```

## Planned browser flows

The integrator identifies its user by an opaque `external_user_id`, scoped to its application. Linking does not disclose the user's Authenticator email or login to the integrator. Connecting an authenticator and confirming a sign-in are separate operations with separate session types and result purposes.

### Connect an authenticator

1. After authenticating its user, the integrator's backend calls `POST /v1/totp/connect-sessions` with `X-API-Key`, `external_user_id`, `account_label`, a registered `redirect_url`, and a fresh `state`. It stores the returned session ID with the expected user, purpose, and state in its own browser session.
2. The integrator redirects the browser to the returned `connect_url`, `https://<frontend_url>/connect/{connect_id}?token={connect_token}`. After Authenticator sign-in, our frontend loads the preview and asks the user to approve the application link.
3. Our backend atomically consumes the connect session, creates the active enrollment and its encrypted TOTP secret, and issues a result code with purpose `connect`. The enrollment binds the integrator's application and external user to the signed-in Authenticator user. An optional `totp.connected` webhook is queued for asynchronous notification.
4. Our frontend navigates to the registered callback with `code` and the original `state`. The integrator validates state and exchanges the code as described below before treating the connection flow as complete. A `connect` result never serves as a sign-in confirmation.

### Confirm a sign-in

1. After its primary authentication step, the integrator's backend calls `POST /v1/totp/confirmation-sessions` with `X-API-Key`, the expected `external_user_id`, a registered `redirect_url`, and a fresh `state`. An active enrollment must already exist. The integrator stores the session ID, expected user, purpose, and state with the pending sign-in.
2. The browser follows `confirmation_url`, `https://<frontend_url>/confirm/{confirmation_id}?token={confirmation_token}`. Our frontend requires an Authenticator session belonging to the enrollment's owner and displays the application and account being confirmed.
3. The user enters the TOTP code only on our frontend. It submits the code to our browser-only Vault endpoint. Our backend verifies the code, checks replay protection and the active enrollment, and atomically completes the session and issues a result code with purpose `login`.
4. Our frontend navigates back with `code` and `state`. The integrator's backend validates state and exchanges the result code before completing that specific pending sign-in. No webhook is needed to finish this browser flow.

### Callback and result exchange

- A browser session expires five minutes after creation and can complete once. Its random token has at least 128 bits of entropy and is stored only as a hash. Expired, completed, or invalidated sessions cannot issue another result code.
- Application owners register exact callback URLs in `allowed_redirect_urls`. Require HTTPS in production; HTTP is allowed only for explicitly registered localhost development URLs. Reject wildcards, fragments, credentials, and registered URLs containing reserved `code` or `state` query parameters. Validate an exact allowlist match at session creation and again at completion. Preserve any registered query parameters and safely append URL-encoded `code` and `state`; never accept a replacement callback from the browser.
- `state` is required, opaque, and generated by the integrator with at least 128 bits of randomness. It is stored unchanged in the flow session and echoed in the callback. Before exchange, the integrator must match it to the initiating browser session and pending operation, then consume it once. The session token and result code do not replace this check.
- A successful callback looks like `https://integrator.example/authenticator/callback?code=<opaque-result-code>&state=<original-state>`. The result code is random, has at least 128 bits of entropy, is stored only as a hash, expires **60 seconds after issuance**, and can be exchanged **once**. It is distinct from the TOTP code and conveys no readable user data.
- The backend binds each result to the application, flow session, purpose, enrollment, Authenticator user, and `external_user_id`. Only an active API key for that same application with the result-exchange scope can redeem it through `POST /v1/totp/results/exchange`. The exchange must match the supplied session ID and purpose and consume the code atomically. Wrong-application or mismatched requests must not consume another flow's code.
- The integrator compares the exchanged `application_id`, `session_id`, `purpose`, and `external_user_id` with its stored pending operation. It must never select the user to sign in from browser-supplied identity data. A redirect, query flag, browser response, or webhook alone is not proof of successful confirmation.
- If the user cancels or the flow fails, no success code is issued. The integrator keeps the sign-in unconfirmed; a missing, expired, already exchanged, or invalid result code cannot complete it. A failed or lost exchange requires starting a new flow rather than replaying the code.
- Our frontend and callback pages use `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, avoid third-party resources that could receive tokens, redact tokens/codes from logs, and remove sensitive query parameters from browser history after processing.

## Database schema

- **`users`** - Authenticator accounts (`id`, `email`, `password_hash`, `status`).
- **`user_sessions`** - Client sessions (`id`, `user_id`, `refresh_token_hash`, `device_name`, `ip_address`, `expires_at`).
- **`applications`** - Registered third-party services (`id`, `owner_user_id`, `issuer_name`, `webhook_url`, `is_active`). `allowed_redirect_urls`, nullable `encrypted_webhook_secret`, and nullable `webhook_secret_nonce` are planned. `webhook_secret` names the original signing key returned during setup/rotation; no plaintext secret column is needed.
- **`api_keys`** - Scoped B2B API keys (`id`, `application_id`, `key_prefix`, `key_hash`, `scopes`, `expires_at`, `revoked_at`, `last_used_at`).
- **`connect_sessions` (planned)** - One-time enrollment sessions (`id`, `application_id`, `external_user_id`, `account_label`, `token_hash`, `redirect_url`, `state`, `expires_at`, `consumed_at`). Completion records the approving Authenticator user and resulting enrollment.
- **`confirmation_sessions` (planned)** - One-time sign-in sessions (`id`, `application_id`, `external_user_id`, `enrollment_id`, `user_id`, `enrollment_revision`, `token_hash`, `redirect_url`, `state`, `expires_at`, `consumed_at`). Bound to the active enrollment and its revision at creation.
- **`flow_results` (planned)** - Exchangeable result codes (`id`, `code_hash`, `application_id`, `session_id`, `purpose`, `external_user_id`, `user_id`, `enrollment_id`, `enrollment_revision`, `completed_at`, `expires_at`, `consumed_at`). `purpose` is `connect` or `login`; no raw TOTP code is stored here.
- **`webhook_events` / `webhook_deliveries` (planned)** - Durable event payloads and delivery attempts, including event ID, application, event name, occurrence time, enrollment revision, attempt count, next attempt time, and delivery status. Events are recorded transactionally with enrollment changes.
- **`totp_enrollments`** - Linked accounts and encrypted TOTP secrets (`id`, `user_id`, `application_id`, `external_user_id`, `issuer`, `account_label`, `encrypted_secret`, `secret_nonce`, `encrypted_dek`, `dek_nonce`, `key_version`, `algorithm`, `digits`, `period`, `status`, `last_verified_step`, `revision`, `deleted_at`). Both `application_id` and `external_user_id` are required. Status `1` means active and `2` means disabled.

## API contract for frontend mocks

Use the DTOs below for Angular types and mock responses. The Rust server currently implements only `GET /healthz`. The wired auth routes are stubs and do not yet implement these DTOs, cookies, or error codes. Valid auth requests return `501` with `{ "code": "not_implemented" }`; some initial validation failures return `422` with `{ "code": "invalid_input" }`.

### Shared formats

- Use JSON with `snake_case` field names. Send `Content-Type: application/json` with JSON request bodies.
- A successful response has `success: true` and `data`. Use `data: []` for an empty list and `data: null` for a successful operation without a payload.
- An error response has `success: false`, `code`, and an optional `target` from the unified `ApiErrorTarget` type identifying the affected field or resource. Omit `target` when it does not apply. The frontend can map the combination to display copy.
- IDs generated by Authenticator are UUID strings. `external_user_id` is an opaque string supplied by the third-party service.
- Timestamps are ISO 8601 UTC strings such as `2026-11-26T12:00:30Z`.
- A field typed as `T | null` is present in the response and explicitly null when unset. A request field marked with `?` may be omitted.

```ts
type Uuid = string;
type UtcTimestamp = string;
type ApiSuccess<T> = { success: true; data: T };
type ApiError = { success: false; code: ApiErrorCode; target?: ApiErrorTarget };
type ApiResponse<T> = ApiSuccess<T> | ApiError;
```

The tables show the HTTP status and the type of `data` in the **Success** column. In the planned contract, `GET /healthz` returns HTTP 200 with `{ "success": true, "data": { "status": "ok" } }`.

### Authentication

Register and login are public. `/v1/auth/me`, Applications, and Vault use the `access_token` cookie. Refresh and logout use the `refresh_token` cookie.

| Method and path | JSON body | Success |
| --- | --- | --- |
| `POST /v1/auth/register` | `Credentials` | `201 AuthSession` |
| `POST /v1/auth/login` | `Credentials` | `200 AuthSession` |
| `GET /v1/auth/me` | — | `200 null` |
| `POST /v1/auth/refresh` | — | `200 null` |
| `POST /v1/auth/logout` | — | `200 null` |

```ts
type Credentials = {
  email: string;
  password: string;
};

type AuthUser = {
  id: Uuid;
  email: string;
};

type AuthSession = {
  user: AuthUser;
};
```

`GET /v1/auth/me` checks whether the browser has a valid access token. A valid token gets HTTP 200 with `{ "success": true, "data": null }`. A missing, invalid, or expired token gets HTTP 401 with `{ "success": false, "code": "UNAUTHORIZED" }`.

### Session cookies

- Registration and login set both cookies via `Set-Cookie`. Refresh replaces both cookies and invalidates the previous refresh token. Logout revokes the session and clears both cookies, including when the refresh token is missing or already expired or revoked.
- In production, both cookies use `HttpOnly`, `Secure`, and `SameSite=Lax`. The API leaves `Domain` unset. `access_token` uses `Path=/v1` and `refresh_token` uses `Path=/v1/auth`. Logout clears them using the same paths.
- The browser handles the token values. Frontend code works with the JSON DTOs and leaves `localStorage` and `sessionStorage` free of tokens. For separate frontend and API origins within the same site, Angular uses `withCredentials: true`, and the API allows credentials for the configured frontend origin.
- The API checks the `Origin` of browser `POST`, `PATCH`, and `DELETE` requests on user routes against the configured frontend origin and returns `403 FORBIDDEN` for a missing or disallowed origin. Authentication responses use `Cache-Control: no-store`.
- On startup, the client calls `/v1/auth/me`. On `401 UNAUTHORIZED` from a protected route, it tries refresh once and retries the original request after success. Concurrent requests share one refresh attempt. If refresh returns `401 UNAUTHORIZED` with `target: "REFRESH_TOKEN"`, the client returns to sign-in.

### Applications

All routes are scoped to applications owned by the signed-in user.

| Method and path | JSON body | Success |
| --- | --- | --- |
| `POST /v1/applications` | `CreateApplicationRequest` | `201 Application` |
| `GET /v1/applications` | — | `200 Application[]` |
| `PATCH /v1/applications/{app_id}` | `UpdateApplicationRequest` | `200 Application` |
| `DELETE /v1/applications/{app_id}` | — | `200 null` |
| `POST /v1/applications/{app_id}/webhook-secret/rotate` | — | `200 RotateWebhookSecretResponse` |
| `POST /v1/applications/{app_id}/api-keys` | `CreateApiKeyRequest` | `201 CreatedApiKey` |
| `GET /v1/applications/{app_id}/api-keys` | — | `200 ApiKey[]` |
| `DELETE /v1/applications/{app_id}/api-keys/{key_id}` | — | `200 null` |

```ts
type CreateApplicationRequest = {
  issuer_name: string;
  allowed_redirect_urls: string[];
  webhook_url?: string | null;
};

type UpdateApplicationRequest = {
  issuer_name?: string;
  allowed_redirect_urls?: string[];
  webhook_url?: string | null;
  is_active?: boolean;
};

type Application = {
  id: Uuid;
  issuer_name: string;
  allowed_redirect_urls: string[];
  webhook_url: string | null;
  is_active: boolean;
  created_at: UtcTimestamp;
  updated_at: UtcTimestamp;
};

type RotateWebhookSecretResponse = {
  webhook_secret: string;
};

type ApiKeyScope = "totp:enroll" | "totp:confirm" | "totp:result";

type CreateApiKeyRequest = {
  scopes: ApiKeyScope[];
  expires_at?: UtcTimestamp | null;
};

type ApiKey = {
  id: Uuid;
  key_prefix: string;
  scopes: ApiKeyScope[];
  created_at: UtcTimestamp;
  expires_at: UtcTimestamp | null;
  last_used_at: UtcTimestamp | null;
  revoked_at: UtcTimestamp | null;
};

type CreatedApiKey = ApiKey & {
  api_key: string;
};
```

- `issuer_name` is a display name of up to 64 characters. New applications default to `is_active: true` and `webhook_url: null` when the URL is omitted.
- `allowed_redirect_urls` is required on creation and may be empty while configuring an application. An empty list prevents creating or completing browser flows. Updates replace the whole list; removing a URL prevents pending sessions from completing at that URL. Validation follows the callback rules above.
- The integrator selects one registered URL by sending `redirect_url` when creating each connect or confirmation session. Authenticator validates and stores that exact URL with the session, then uses it on completion. The allowlist is a set of permitted destinations, not an ordered list or a rule for automatically selecting a destination.
- For updates, omitted fields keep their current values. Send `webhook_url: null` to clear it.
- `webhook_secret` is optional and initially absent (`NULL` in storage). It is generated by the webhook-secret rotation endpoint, which also creates the first secret; it is not supplied in application create/update requests or exposed in ordinary application responses. Browser flows and result exchange work without it. Delivery is enabled only when both `webhook_url` and a signing secret are configured; never send unsigned webhooks when the secret is absent. Clearing `webhook_url` disables delivery without deleting an existing secret.
- API key scopes must contain at least one value. `totp:enroll` permits creating connect sessions and managing enrollment state; `totp:confirm` permits creating sign-in confirmation sessions; `totp:result` permits result exchange for the key's application. Omitting `expires_at` creates a key with no expiration. Revoked keys stay in the list with `revoked_at` populated. Deleting an already revoked key returns `200` with `data: null`.
- The full key is returned only on creation. The webhook signing secret is returned only by the rotation endpoint. Show them to the owner on those successful responses. Disabling an application rejects B2B runtime requests and browser completion and invalidates all its pending flow sessions and unexchanged results, even if it is later re-enabled.

### Vault, connect approval, and sign-in confirmation

These routes belong to our frontend/backend and require the Authenticator user's access-token cookie. Flow endpoints additionally require the session token. They do not accept `X-API-Key` as user authentication and are not an API for integrators to submit TOTP codes.

| Method and path | JSON body | Success |
| --- | --- | --- |
| `GET /v1/vault/connect-sessions/{connect_id}?token=...` | — | `200 ConnectSessionPreview` |
| `POST /v1/vault/connect-sessions/{connect_id}/approve` | `ApproveConnectRequest` | `200 ApproveConnectResponse` |
| `GET /v1/vault/confirmation-sessions/{confirmation_id}?token=...` | — | `200 ConfirmationSessionPreview` |
| `POST /v1/vault/confirmation-sessions/{confirmation_id}/verify` | `ConfirmSignInRequest` | `200 BrowserCompletion` |
| `GET /v1/vault/items` | — | `200 VaultItem[]` |
| `DELETE /v1/vault/items/{item_id}` | — | `200 null` |

```ts
type ConnectSessionPreview = {
  id: Uuid;
  issuer_name: string;
  account_label: string;
  expires_at: UtcTimestamp;
};

type ApproveConnectRequest = {
  token: string;
};

type BrowserCompletion = {
  // Validated callback URL with the result code and original state appended.
  redirect_url: string;
  result_expires_at: UtcTimestamp;
};

type ApproveConnectResponse = BrowserCompletion & {
  item_id: Uuid;
};

type ConfirmationSessionPreview = {
  id: Uuid;
  issuer_name: string;
  account_label: string;
  expires_at: UtcTimestamp;
};

type ConfirmSignInRequest = {
  token: string;
  code: string; // Six digits, entered only on our frontend.
};

type VaultItem = {
  id: Uuid;
  application_id: Uuid;
  issuer: string;
  account_label: string;
  status: "active" | "disabled";
  code: string | null;
  code_expires_at: UtcTimestamp | null;
};
```

- The frontend opens `/connect/{connect_id}?token=...` or `/confirm/{confirmation_id}?token=...`. After Authenticator sign-in, it uses the same ID and token to load the appropriate preview. Previewing does not consume the token. A confirmation preview and verification are restricted to the Authenticator user who owns the bound enrollment.
- Connect approval consumes the link, creates an enrollment, and returns `ApproveConnectResponse`. Successful sign-in verification consumes the confirmation session and returns `BrowserCompletion`. Both responses contain a callback URL with the result code and state. Our frontend navigates to it; the integrator still has to exchange the code.
- Confirmation checks the session lifetime, token, owner, application, and unchanged active enrollment. Wrong, expired, or replayed TOTP codes return `400 INVALID_TOTP` with `target: "TOTP_CODE"` and do not complete the session. Malformed codes use `400 BAD_REQUEST`. Limit attempts per session and enrollment, with `429 TOO_MANY_REQUESTS` and `Retry-After`; clients must not automatically retry a user-entered code.
- A vault code is a six-character string so values like `"042317"` keep the leading zero. Use `code_expires_at` for the countdown. After expiry, fetch the list again. Disabled items have both code fields set to `null`.
- Approval adds the item to the list. Unlinking removes it, immediately disables the enrollment, increments its revision, invalidates its pending sessions and unexchanged results, and records `totp.disconnected` for asynchronous delivery. A delayed or failed webhook never postpones disconnection.

Example vault response.

```json
{
  "success": true,
  "data": [
    {
      "id": "6c071584-657c-4228-84ed-5f8508f1cd86",
      "application_id": "dfd5f696-a68a-48f9-b9d2-aa9787c63fc2",
      "issuer": "Example Shop",
      "account_label": "Personal account",
      "status": "active",
      "code": "042317",
      "code_expires_at": "2026-11-26T12:00:30Z"
    }
  ]
}
```

### B2B TOTP runtime

These are server-to-server routes. The integrator's backend sends `X-API-Key` and URL-encodes `external_user_id` when using it as a path segment. The Angular client uses the returned browser links and the Vault routes. No B2B route accepts a user's TOTP code.

| Method and path | Required scope | JSON body | Success |
| --- | --- | --- | --- |
| `POST /v1/totp/connect-sessions` | `totp:enroll` | `CreateConnectSessionRequest` | `201 CreatedConnectSession` |
| `POST /v1/totp/confirmation-sessions` | `totp:confirm` | `CreateConfirmationSessionRequest` | `201 CreatedConfirmationSession` |
| `POST /v1/totp/results/exchange` | `totp:result` | `ExchangeResultRequest` | `200 VerifiedFlowResult` |
| `GET /v1/totp/enrollments/{external_user_id}` | `totp:enroll` | — | `200 EnrollmentState` |
| `DELETE /v1/totp/enrollments/{external_user_id}` | `totp:enroll` | — | `200 null` |

```ts
type CreateBrowserSessionRequest = {
  external_user_id: string;
  redirect_url: string;
  state: string;
};

type CreateConnectSessionRequest = CreateBrowserSessionRequest & {
  account_label: string;
};

type CreatedConnectSession = {
  id: Uuid;
  connect_url: string;
  expires_at: UtcTimestamp;
};

type CreateConfirmationSessionRequest = CreateBrowserSessionRequest;

type CreatedConfirmationSession = {
  id: Uuid;
  confirmation_url: string;
  expires_at: UtcTimestamp;
};

type ExchangeResultRequest = {
  code: string; // Opaque result code from the callback, never a TOTP code.
  session_id: Uuid;
  purpose: "connect" | "login";
};

type VerifiedFlowResult = {
  application_id: Uuid;
  session_id: Uuid;
  purpose: "connect" | "login";
  external_user_id: string;
  enrollment_id: Uuid;
  completed_at: UtcTimestamp;
};

type EnrollmentState = {
  external_user_id: string;
  enrollment_id: Uuid | null;
  revision: number | null;
  status: "active" | "disabled" | "not_enrolled";
};
```

`external_user_id` and the connect-only `account_label` are required and limited to 255 characters each. `state` is required and limited to 512 characters. Both browser URLs include their session token. Sessions expire in five minutes; result codes expire 60 seconds after successful completion, even if the original session's lifetime was nearly over. All flow and exchange responses use `Cache-Control: no-store`.

Creating a confirmation session requires an active enrollment for the API key's application and external user. The backend binds it to that enrollment's ID, owner, and revision. Both browser completion and result exchange recheck the application's active status and the enrollment's active status and revision. Disabling or replacing an enrollment invalidates its outstanding sessions and results. Revoked or expired API keys cannot create sessions or exchange results.

Result exchange returns a verified completion record, not an integrator access token. The `login` purpose proves TOTP confirmation for the bound pending sign-in; `connect` proves enrollment approval only. The B2B delete route uses the same immediate invalidation and `totp.disconnected` event behavior as user unlinking, and returns `200` with `data: null` even when the enrollment is already disabled or absent. No duplicate disconnect event is created when no state change occurs.

The enrollment-state response reports the current link, including a disabled link. `enrollment_id` and `revision` are `null` only for `not_enrolled`. A new enrollment gets a new ID, so revisions are compared only within the same enrollment ID.

### Asynchronous webhooks

Webhooks notify integrators about enrollment lifecycle changes, especially when a user unlinks an application in Authenticator. `webhook_url` is optional and independent of the callback allowlist. Require HTTPS in production and validate delivery destinations against SSRF, including on redirects; localhost is only for an explicitly enabled development setup. No webhook is required for browser completion or result exchange.

Every webhook uses an extensible JSON envelope requiring `id`, `event`, `occurred_at`, `application_id`, and an event-specific `data` object. It is separate from the HTTP API's `success`/`data` response envelope:

```json
{
  "id": "415f83ee-8f21-4c64-8ba4-5e0c1a93af55",
  "event": "totp.disconnected",
  "occurred_at": "2026-12-15T12:00:00Z",
  "application_id": "dfd5f696-a68a-48f9-b9d2-aa9787c63fc2",
  "data": {
    "enrollment_id": "6c071584-657c-4228-84ed-5f8508f1cd86",
    "external_user_id": "customer-123",
    "revision": 2,
    "status": "disabled",
    "reason": "user_unlinked"
  }
}
```

| `event` | `data` contract | Meaning |
| --- | --- | --- |
| `totp.connected` | `enrollment_id`, `external_user_id`, `revision`, `status: "active"` | The user approved a new application link. An asynchronous notification, not a sign-in result. |
| `totp.disconnected` | `enrollment_id`, `external_user_id`, `revision`, `status: "disabled"`, `reason` | The link was disabled. Initially `reason` is `user_unlinked` or `integration_unlinked`; consumers must tolerate future reason values. |

- `id` identifies the event and stays unchanged on every delivery attempt. `occurred_at` is the UTC time of the committed change. `application_id` scopes the event; `external_user_id` identifies the integrator's user within that application. `revision` is a positive integer that increases for each lifecycle change to the same enrollment. IDs are UUID strings, and the other data fields in the table are strings.
- Treat `event` as an open string. Consumers ignore unknown event names and unknown envelope or `data` fields and return `2xx` after authenticating the webhook. Adding a new event or optional field does **not** require an API version change. Existing event meanings, required fields, types, and guarantees remain stable; breaking changes require an explicitly versioned contract or migration. A new event name does not authorize breaking an existing event.
- Record the state change and event in the same database transaction and deliver asynchronously with a durable worker. Disconnection takes effect when that transaction commits, regardless of whether a webhook is configured, reachable, or successfully delivered. A webhook failure cannot restore the link.
- Delivery is at least once and may be out of order. Retry timeouts and non-`2xx` responses with exponential backoff and jitter for up to 24 hours, then mark the delivery failed for operator inspection or retry. Retries keep the event ID and body unchanged. There is no exactly-once delivery guarantee.
- Receivers verify the signature before parsing or processing, check that `application_id` matches their configured application, and durably accept the event before returning `2xx`. Deduplicate by event `id` (retained at least seven days and longer than any manual replay window). Apply enrollment revisions monotonically so a delayed `totp.connected` cannot undo a newer disconnection. When reconciling a replaced enrollment, use the enrollment-state API as the authority. An already processed event also gets `2xx`.

#### HMAC signature

`webhook_secret` is a shared signing key known to Authenticator and the integrator's backend. It authenticates webhook messages; it does not encrypt their JSON payload. Generate it using a cryptographically secure random source. Store it encrypted at rest using `KEY_ENCRYPTION_KEY` and the nonce/AAD rules in Envelope encryption above. Authenticator must recover the original secret to sign deliveries, so a one-way hash is insufficient. This storage protection is planned, not implemented in the current backend.

Each delivery has `X-Webhook-Timestamp` (Unix seconds for that attempt) and `X-Signature-HMAC-SHA256` (lowercase hex). Use the UTF-8 bytes of the returned `webhook_secret` string as the HMAC key. Compute the signature with the application's webhook secret:

```text
HMAC-SHA256(webhook_secret, ASCII(X-Webhook-Timestamp) + "." + raw_request_body)
```

Verify using the exact received bytes and a constant-time comparison; do not reserialize JSON. Reject missing/invalid signatures or a timestamp more than five minutes from the receiver's clock. Retries get a fresh timestamp and signature while retaining the event ID, `occurred_at`, and body, so delayed delivery is compatible with timestamp checks. Timestamp validation limits request replay; event-ID deduplication handles legitimate retries. Secret rotation takes effect immediately, and future attempts use the current secret; coordinate receiver configuration during rotation.

### Error codes for mocks

```ts
type ApiErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "ALREADY_EXISTS"
  | "ALREADY_CONSUMED"
  | "EXPIRED"
  | "INVALID_TOTP"
  | "TOO_MANY_REQUESTS"
  | "INTERNAL_ERROR";

type ApiErrorTarget =
  | "EMAIL"
  | "CREDENTIALS"
  | "ACCESS_TOKEN"
  | "REFRESH_TOKEN"
  | "API_KEY"
  | "ORIGIN"
  | "APPLICATION"
  | "ENROLLMENT"
  | "CONNECT_SESSION"
  | "CONFIRMATION_SESSION"
  | "RESULT_CODE"
  | "REDIRECT_URL"
  | "TOTP_CODE";
```

The following pairs define the mock responses. For input errors, use a target when the affected field is represented in `ApiErrorTarget`. Omit it for malformed JSON and errors that cannot be attributed to a single target. Login returns the same credentials error for an unknown email and an incorrect password.

| HTTP status | `code` | `target` | When to return it |
| --- | --- | --- | --- |
| `400` | `BAD_REQUEST` | optional | Malformed JSON, missing required input, or invalid input values |
| `400` | `BAD_REQUEST` | `REDIRECT_URL` | Callback URL is invalid or not an exact match in the application's allowlist |
| `400` | `INVALID_TOTP` | `TOTP_CODE` | Well-formed but incorrect, expired, or replayed code submitted through our frontend |
| `401` | `UNAUTHORIZED` | `ACCESS_TOKEN` or omitted | Missing, invalid, or expired access token |
| `401` | `UNAUTHORIZED` | `API_KEY` | Missing, invalid, revoked, or expired API key |
| `401` | `UNAUTHORIZED` | `CREDENTIALS` | Login credentials are incorrect |
| `401` | `UNAUTHORIZED` | `REFRESH_TOKEN` | Refresh token is missing, invalid, revoked, or expired |
| `403` | `FORBIDDEN` | `ORIGIN` | Browser origin is missing or disallowed |
| `403` | `FORBIDDEN` | `API_KEY` | API key lacks the required scope |
| `403` | `FORBIDDEN` | `APPLICATION` | The flow's or API key's application is disabled |
| `403` | `FORBIDDEN` | `ENROLLMENT` | The enrollment was disabled or its revision changed before completion or exchange |
| `404` | `NOT_FOUND` | optional | Resource is missing, belongs to another user, or a flow session ID and token do not match |
| `404` | `NOT_FOUND` | `ENROLLMENT` | No active enrollment exists when creating a confirmation session |
| `404` | `NOT_FOUND` | `RESULT_CODE` | Result code is unknown, belongs to another application, or does not match the supplied session and purpose |
| `409` | `ALREADY_EXISTS` | `EMAIL` | Registration email is already in use |
| `409` | `ALREADY_EXISTS` | `ENROLLMENT` | An active enrollment already exists for this application and external user |
| `409` | `ALREADY_CONSUMED` | `CONNECT_SESSION` | The connect session was already approved |
| `409` | `ALREADY_CONSUMED` | `CONFIRMATION_SESSION` | The confirmation session was already completed |
| `409` | `ALREADY_CONSUMED` | `RESULT_CODE` | The result code was already exchanged |
| `410` | `EXPIRED` | `CONNECT_SESSION` | The connect link has expired |
| `410` | `EXPIRED` | `CONFIRMATION_SESSION` | The confirmation link has expired |
| `410` | `EXPIRED` | `RESULT_CODE` | The result code has expired |
| `429` | `TOO_MANY_REQUESTS` | `TOTP_CODE` | Confirmation attempt limit reached; include `Retry-After` |
| `500` | `INTERNAL_ERROR` | omitted | Unexpected server error |

For example, an email lookup that cannot find an account may return `{ "success": false, "code": "NOT_FOUND", "target": "EMAIL" }`. The login endpoint uses `UNAUTHORIZED` and `CREDENTIALS` for either incorrect credential.

For frontend development, the mock can simulate the session in memory. Include `/v1/auth/me` with and without a valid session, an expired access token followed by successful refresh, and logout followed by `401 UNAUTHORIZED` from `/v1/auth/me`. Include empty and populated lists, connect and confirmation links in pending, expired, consumed, and invalidated states, a confirmation owned by another Authenticator user, invalid/replayed TOTP codes, and attempt limits. Mock callback navigation separately from server-side result exchange, including state mismatch, wrong application/session/purpose, expired/already exchanged codes, and disconnection before exchange. Generate expiry timestamps relative to the mock clock so countdowns work during development.

## Required backend changes (not implemented)

This README is the target contract. The current backend remains the scaffold described in Project status; the items below are implementation work, not completed features. The earlier direct verification API was only a plan, so no compatibility endpoint or legacy scope is required.

1. **Schema and API-key scopes** - Add application callback allowlists and nullable encrypted webhook secrets with their nonces; connect sessions, confirmation sessions, hashed result codes with their bindings and lifetimes; and durable webhook events/delivery attempts. Use a new migration to replace the obsolete `totp:verify` scope default with the planned scopes (`totp:enroll`, `totp:confirm`, `totp:result`); for existing keys, replace `totp:verify` with `totp:confirm` and `totp:result` while preserving other scopes and removing duplicates. Validate scopes in API-key DTOs and authorization. Do not edit an already applied migration. Enforce one current enrollment per application/external user and record revisions so disable/reconnect cannot revive old results.
2. **Connect flow** - Implement server-side connect-session creation, authenticated browser preview/approval, encrypted enrollment creation, and atomic one-time session consumption plus result issuance. Validate callbacks and store/echo state. Return the callback with a purpose-bound result code rather than relying on a webhook to complete enrollment.
3. **Sign-in confirmation** - Implement server-side confirmation-session creation and our authenticated browser preview/verification routes. Bind them to the expected user and enrollment revision; implement TOTP verification, attempt limits, and replay protection. Keep code entry and submission on our frontend/backend. Do not implement `POST /v1/totp/verify` or any other integrator-facing TOTP-code verification route.
4. **Result exchange** - Implement `POST /v1/totp/results/exchange` with application-scoped API-key authentication, scope checks, session/purpose matching, 60-second expiry, and atomic single-use consumption. Recheck active application/enrollment and revision. Return the bound result DTO; do not treat the redirect as success or issue an integrator login token.
5. **Immediate unlinking** - Make browser unlinking and B2B enrollment deletion disable the link, advance its revision, invalidate pending sessions/unexchanged results, and record the disconnect event in one transaction. Serialize these checks with completion/exchange to prevent races. Webhook delivery must not gate the change. The same invalidation rules apply when replacing an enrollment or disabling an application.
6. **Webhook delivery** - Implement the open `event`/`data` envelope, stable event IDs and payloads, HMAC over timestamp plus raw body, retries with fresh delivery signatures, and delivery status tracking. Emit `totp.connected` and `totp.disconnected` for actual lifecycle transitions. Keep browser results independent of webhook delivery and validate webhook destinations.
7. **Shared HTTP behavior** - Implement the documented authentication cookies, browser-origin checks, DTOs, errors, no-store responses, redirect validation, and token/code log redaction. Keep API keys server-side and browser routes authenticated as the Authenticator user. Update the health response envelope if adopting the shared planned response format.
8. **Verification before release** - Test session expiry and ownership; exact callback allowlists and state round-tripping; application/session/user/purpose bindings; concurrent session completion, TOTP replay, and result exchange; result expiry; disable/reconnect races; revoked keys; and confirmation attempt limits. Test webhook signatures, duplicate/out-of-order events, unknown events/fields, retries, and failed delivery while disconnection remains effective. The integrator demo should validate state and the exchanged result against its stored pending operation before completing sign-in.

## Local development

Use Rust and Cargo, Docker Compose, and the SQLx CLI with PostgreSQL support. The server requires PostgreSQL at startup and reads `DATABASE_URL` and `KEY_ENCRYPTION_KEY` from the environment. `BIND_ADDR` defaults to `127.0.0.1:3000`. The example encryption key is a placeholder. From the repository root, create the local environment files and start PostgreSQL. If the files already exist, keep your local settings and make sure the credentials and port match `DATABASE_URL`.

```bash
test -f .env || cp .env.example .env
test -f backend/.env || cp backend/.env.example backend/.env
docker compose up -d --wait postgres
```

On first setup, generate a 32-byte encryption key with `openssl rand -base64 32` and put the output into `KEY_ENCRYPTION_KEY` in `backend/.env`. The target configuration requires valid standard Base64 decoding to exactly 32 bytes. Keep this key stable between restarts and out of version control; replacing it after encrypted data exists requires a key-rotation and re-encryption procedure.

From `backend/`, export the backend settings, apply the migrations, and start the server.

```bash
cd backend
set -a
. ./.env
set +a
sqlx migrate run
cargo run
```

With the default bind address, check the server from another terminal. The current response is `{ "status": "ok" }`; the response envelope in the planned contract has not been implemented.

```bash
curl http://127.0.0.1:3000/healthz
```

The Compose file currently reads the optional host port from `DATABASE_POST`, defaulting to `5432`. If you set it, update the port in `backend/.env` as well.
