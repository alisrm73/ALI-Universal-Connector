# Single-user email/password login

The Render host can optionally expose `POST /auth/login` for the one configured owner account. The existing authenticated MCP endpoint remains `POST /mcp`.

## Provisioning

1. On a trusted interactive Node.js terminal, run:

   ```sh
   node scripts/generate-login-password-hash.js
   ```

   The script asks for the password twice without echoing it and prints only a salted scrypt hash. The password must be exactly eight ASCII English letters or digits. Never paste the password into chat, source control, shell command arguments, or logs.

2. In the Render service Environment page, set:
   - `MCP_LOGIN_EMAIL=alisrm73@gmail.com`
   - `MCP_LOGIN_PASSWORD_HASH` to the generated hash.

3. Keep the existing `MCP_PRINCIPAL_ID`, `MCP_BEARER_TOKEN`, and `MCP_TOKEN_EXPIRES_AT` values because the current host bootstrap still validates them. When password login is enabled, however, the static legacy bearer is **not accepted** by the public `/mcp` endpoint. It remains a compatibility fallback only when password login is not configured.

4. Deploy the reviewed code, then test login over the public HTTPS service. Do not send the password or returned bearer token to support/chat.

## Login protocol

Send JSON to `POST /auth/login`:

```json
{"email":"alisrm73@gmail.com","password":"<entered locally>"}
```

A successful response contains `access_token`, `token_type` (`Bearer`), and `expires_at`. Send the returned token as `Authorization: Bearer <token>` to `POST /mcp`.

Sessions expire after 12 hours and are held in memory as SHA-256 digests. A service restart invalidates all password-login sessions; sign in again. Login responses are marked `Cache-Control: no-store`. Invalid credentials receive a generic response. Repeated failures from the same client address are temporarily rate-limited for 60 seconds. On Render, the limiter uses the single valid `CF-Connecting-IP` value supplied by Render's edge; it ignores `X-Forwarded-For`. If that edge header is absent or invalid (such as in local tests), it falls back to the socket address.

## Security and migration notes

- The password hash uses Node.js built-in scrypt (N=32768, r=8, p=1, 16-byte random salt); no new package or paid service is required.
- The eight-character alphanumeric password has limited entropy. The login endpoint applies a temporary lockout after five failures from one client address; on Render this is keyed by the edge-provided `CF-Connecting-IP`, avoiding a shared reverse-proxy socket address. The app deliberately does not trust caller-controlled `X-Forwarded-For`. Keep the service behind Render's ingress; do not expose the app listener directly or assume this edge header is trustworthy on another hosting platform. The existing host request limit also applies.
- The host does not send email, implement OAuth, or create additional accounts.
- Login is intended for the Render HTTPS endpoint. Do not expose it over plain public HTTP.
- With password login configured, `/mcp` accepts only an in-memory session bearer issued by `/auth/login`; the static `MCP_BEARER_TOKEN` cannot bypass the login. If password login is disabled, the legacy static bearer remains the authenticator. The session bearer is the bearer credential used for MCP access after successful email/password login.
- No Render environment variables were changed and no deployment was triggered as part of this code change.

## Production activation and verification (2026-12-06)

The single-owner password login was enabled on the production Render service after the login implementation was merged to `main`.

- Production service: `ALI-Universal-Connector` (`https://ali-universal-connector.onrender.com`).
- Deployed application commit: `9ae49b445891339ae895c740587911c9e463abba`.
- Successful production deployment: `dep-dcaser0jo6nc73cgop40` (Render status: `live`).
- Render environment key audit confirmed both `MCP_LOGIN_EMAIL` and `MCP_LOGIN_PASSWORD_HASH` are configured. Secret values are intentionally not recorded here.
- Owner-run production smoke test returned `LOGIN_HTTP: 200`, `LOGIN: SUCCESS`, `MCP_HTTP: 200`, and `MCP_RESULT: INITIALIZED` using the session token returned by the login endpoint.
- The separate free login-test service had previously passed the same login and MCP initialization flow. It remains separate from production.

This records a successful production login and MCP initialization check; it does not claim a full external security audit or continuous-availability guarantee. Passwords, password hashes, bearer tokens, and other secret values must not be committed to this repository.
