# Security, Privacy & Self-Audit Guide

🌐 **[한국어](./SECURITY_ARCHITECTURE.kr.md)** | **[Back to README](../README.md)**

This document explains how **SvelteKit Blog Engine (SKBE)** handles authentication, data isolation, secrets, and outbound network traffic — and how you can verify every claim directly in the source code before deploying.

---

## 1. Data Sovereignty & Zero Telemetry

SKBE runs entirely inside your own Cloudflare account.

- **No telemetry or phone-home**: There are no background version checks, usage analytics, crash reporters, or hidden callbacks to author-controlled servers.
- **All data stays in your account**:
  - `BLOG_DB` (Cloudflare D1): Posts, categories, design slots, settings, analytics snapshots, and admin session hashes.
  - `USER_DB` (Cloudflare D1): Visitor accounts, OAuth tokens, sessions, comments, guestbook entries, and likes.
  - `IMAGES_KV` (Cloudflare KV): Uploaded media (default adapter) and short-lived login rate-limit counters.
  - Secrets (`ADMIN_PASSWORD`, `BETTER_AUTH_SECRET`, OAuth keys, API tokens): Uploaded directly from your local `.dev.vars` to your Cloudflare Pages project via the official `wrangler` CLI.

---

## 2. Complete Outbound Network Inventory

Every outbound `fetch()` call in the codebase is listed below. Any integration that targets a third-party or external service is **opt-in** and stays inactive unless you configure its credentials or explicitly enable it.

| Destination | Purpose | Trigger / Default | Source File |
| :--- | :--- | :--- | :--- |
| `api.cloudflare.com/client/v4/graphql` | Fetch Cloudflare Web Analytics (RUM) daily snapshots for your own site | Runs only when `apps/cfa-sync` is deployed with your `CF_API_TOKEN` & `CF_WEB_ANALYTICS_SITE_TAG` | `apps/cfa-sync/src/index.ts`, `scripts/deploy-cfa-sync.js` |
| `api.cloudflare.com/client/v4/zones/.../purge_cache` | Purge Cloudflare Edge Cache after publishing/updating posts | Runs only when `enable_cdn_cache` is enabled and your Zone ID / API Token are configured | `packages/shared/src/utils/cloudflare.ts` |
| `api.cloudflare.com/client/v4/accounts/.../workers/scripts/...` | Check whether your `cfa-sync` Worker already exists during deployment | Runs locally during `scripts/deploy-cfa-sync.js` using your own Cloudflare token | `scripts/deploy-cfa-sync.js` |
| `www.cloudflare.com/cdn-cgi/trace` | Detect your current public IP address to suggest `ALLOWED_IP` during local secret sync | Runs locally during `scripts/sync-secrets.js` only when prompting/checking `ALLOWED_IP` | `scripts/sync-secrets.js` |
| `oauth2.googleapis.com/token`, `analyticsdata.googleapis.com` | Read GA4 traffic reports inside Admin Dashboard | Opt-in: runs only if you configure Google Service Account credentials | `apps/admin/src/lib/server/ga4.ts` |
| `oauth2.googleapis.com/token`, `adsense.googleapis.com` | Read AdSense revenue reports inside Admin Dashboard | Opt-in: runs only if you configure AdSense OAuth credentials | `apps/admin/src/lib/server/adsense.ts` |
| `upload.imagekit.io`, `api.imagekit.io` | Upload/list/delete media files | Opt-in: runs only if storage provider is switched to `ImageKit` | `packages/shared/src/storage/imagekit-adapter.ts` |
| `<your-project>.supabase.co/storage/v1/...` | Upload/list/delete media files | Opt-in: runs only if storage provider is switched to `Supabase` | `packages/shared/src/storage/supabase-adapter.ts` |
| Configured OAuth Providers (Google, GitHub, etc.) | Visitor social login via Better Auth | Opt-in: active only for providers you explicitly enable in Admin Settings with your own Client ID/Secret | `apps/blog/src/lib/auth.ts` |
| `hub.sveltekitblog.com/api/v1/posts/ingest` | Submit a published post card to the community Hub directory | **Opt-in (Off by default)**: completely disabled unless you enter a Hub API Key in Admin Settings AND check "Submit to Hub" on a post | `apps/admin/src/lib/server/hub.ts` |

> **Note on Hub Syndication**: If `board_api_key` is empty in Admin Settings, zero requests are sent to `hub.sveltekitblog.com`. Even when enabled, only the posts you explicitly opt in are transmitted (public title, slug/URL, category, plain-text content, and author display name — never credentials, private drafts, or visitor data).

---

## 3. CLI Script Transparency (`scripts/`)

Deployment and provisioning scripts (`scripts/setup.js`, `scripts/sync-secrets.js`, `scripts/deploy-multi.js`, `scripts/migrate-blog-db.js`) run locally on your machine and invoke the official **`wrangler` CLI** directly against your authenticated Cloudflare account.

- **Local secret isolation**: `.dev.vars`, `.deploy-accounts.json`, and `wrangler.json` are excluded in `.gitignore` so credentials are never committed to Git.
- **No external relay**: Secrets are pushed directly from your machine to Cloudflare Pages via `wrangler pages secret bulk` / `wrangler secret put`.

---

## 4. Three-Layer Authentication & Access Control

```mermaid
flowchart TD
    Req["Incoming HTTP Request"] --> App{"Target Deployment"}

    App -- "apps/admin" --> IPCheck{"ALLOWED_IP configured?"}
    IPCheck -- "No match (External IP)" --> DashOnly{"Path is /dashboard*?"}
    DashOnly -- "No (/login, /posts, /settings, /api/*)" --> Block403["403 Forbidden"]
    DashOnly -- "Yes" --> DashSess["Require dashboard_session (D1 SHA-256)\nIgnore admin_session · Read-Only Mode"]

    IPCheck -- "Matches ALLOWED_IP\n(or unset)" --> AdminSess["Require admin_session (D1 SHA-256)\nConstant-time login + KV Rate Limit"]

    App -- "apps/blog" --> BlogAuth["Better Auth (USER_DB)\nPBKDF2-SHA256 / Opt-in OAuth\nGlobal IP Logging Off by Default"]
```

### 4.1 Admin PC (`apps/admin`)
- **Attack surface reduction (`ALLOWED_IP`)**: `ALLOWED_IP` is not intended as a standalone security guarantee, as IP-based controls have inherent limitations (shared networks, ISP changes). Instead, it serves as a practical first-layer filter that narrows the exposure boundary by returning `403 Forbidden` on `/login`, `/posts`, `/settings`, and all `/api/*` endpoints for non-whitelisted IPs (`apps/admin/src/hooks.server.ts`).
- **Constant-time password check**: Login compares SHA-256 digests of the submitted password and `ADMIN_PASSWORD` in constant time to mitigate timing side channels (`apps/admin/src/routes/login/+page.server.ts`).
- **Hashed server-side sessions**: On login, a random UUID token is issued to the browser cookie while only its **SHA-256 digest (`token_hash`)** is stored in D1 (`admin_sessions`). Even if the database is read, stored hashes cannot be replayed as valid session cookies (`apps/admin/src/lib/server/adminSession.ts`).
- **Brute-force rate limiting**: Failed logins are tracked per IP in `IMAGES_KV` (`rl:admin-login:<ip>`). After 5 consecutive failures, further attempts receive `429 Too Many Requests` for 15 minutes (`900s`).
- **Cookie hardening**: Session cookies are set with `HttpOnly`, `SameSite=Strict`, and `Secure` (on HTTPS).

### 4.2 Admin Mobile Read-Only Viewer (`/dashboard`)
- Requests from non-whitelisted IPs can only access `/dashboard` and `/dashboard/login`; all write routes and CMS APIs return `403 Forbidden`.
- External requests ignore `admin_session` completely and require a separate `dashboard_session` authenticated against `dashboard_password_hash` (PBKDF2) with independent KV rate limiting.
- `event.locals.isDashboardOnly = true` enforces read-only rendering without exposing admin navigation or mutation actions.

### 4.3 Blog Visitors (`apps/blog`)
- **Database isolation**: Visitor accounts, sessions, OAuth tokens, and interactions live in `USER_DB`, physically separated from `BLOG_DB`.
- **Password hashing**: Email/password signups use Web Crypto **PBKDF2-SHA256** with a 16-byte random salt and `100,000` iterations (`apps/blog/src/lib/auth.ts`).
- **Strict origin binding**: Better Auth derives `baseURL` and `trustedOrigins` from `BETTER_AUTH_URL`, never from untrusted request `Host` or `Origin` headers.
- **Global IP privacy switch (`enable_ip_logging`)**: Disabled (`false`) by default. When off, `apps/blog/src/hooks.server.ts` strips `cf-connecting-ip`, `x-forwarded-for`, and `x-real-ip` headers, overrides `getClientAddress()` to return `""`, and sets Better Auth's `disableIpTracking: true`.

---

## 5. Content, Media & HTTP Hardening

- **HTTP Security Headers**:
  - `apps/blog`: `Content-Security-Policy`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-XSS-Protection: 1; mode=block`, and `Cache-Control: private, no-store` for authenticated HTML responses.
  - `apps/admin`: `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Cache-Control: private, no-store` on all HTML responses.
- **Media serving**: Uploaded files served via `/images/[...path]` include `X-Content-Type-Options: nosniff`, and SVG assets are served with a sandboxed CSP to prevent script execution.
- **SQL injection defense**: Database queries use Drizzle ORM or D1 parameterized prepared statements (`db.prepare(...).bind(...)`).
- **Error masking**: Unhandled server errors log stack traces only to the server console and return a generic `"Internal Error"` response to clients.

---

## 6. 5-Minute Self-Audit Checklist

You do not need to take this document on faith. After cloning the repository, you can verify the claims yourself with a few commands:

```bash
# 1. Inspect every outbound fetch() call across apps, shared packages, and CLI scripts
git grep -n "fetch(" apps/ packages/ scripts/

# 2. Check all references to hub.sveltekitblog.com (confirm opt-in guard)
git grep -n "hub.sveltekitblog.com" apps/ packages/ scripts/

# 3. Verify that local secret files are ignored by Git
git check-ignore -v apps/admin/.dev.vars apps/blog/.dev.vars .deploy-accounts.json apps/admin/wrangler.json

# 4. Review the exact authentication & access-control entrypoints
# - apps/admin/src/hooks.server.ts
# - apps/admin/src/lib/server/adminSession.ts
# - apps/admin/src/routes/login/+page.server.ts
# - apps/blog/src/hooks.server.ts
# - apps/blog/src/lib/auth.ts
```

If you find a security issue or an undocumented outbound request, please open an issue on GitHub.

---

## 7. Dependency Audit Notice (`@sveltejs/kit <=3.1.0`)

All actionable dependency vulnerabilities (`xlsx`, `undici`, `ws`, `wrangler`, `postcss-selector-parser`, and `@sveltejs/adapter-cloudflare`) are patched in `package.json` / `package-lock.json`.

When running `npm audit` on the `v1.0.x` line, you may still see **1 remaining `high` notice** referencing `@sveltejs/kit <=3.1.0` (4 advisories: `GHSA-27mw-82g8-phjj`, `GHSA-3r8g-jcqq-3p5j`, `GHSA-6cf5-gc4q-fm3x`, `GHSA-pfhg-q3qv-9q6r`):

- **Why SKBE is not affected**:
  - `prerender` is disabled across the codebase (`export const prerender = false`), so prerendered `cache-control` XSS (`GHSA-27mw-82g8-phjj`) does not apply.
  - `experimental.remoteFunctions` is not enabled in either `svelte.config.js`, so Remote Functions advisories (`GHSA-3r8g-jcqq-3p5j`, `GHSA-6cf5-gc4q-fm3x`) have zero execution paths.
  - No `use:enhance` form action redirects to untrusted external URLs (`GHSA-pfhg-q3qv-9q6r`).
- **Do NOT run `npm audit fix --force`**: Running `--force` jumps `@sveltejs/kit` to `3.x` and `@sveltejs/adapter-cloudflare` to `9.x` (which drops Cloudflare Pages support and requires Vite 8), breaking the `v1.0.x` build (`SyntaxError: ... 'vite' does not provide an export named 'parseSync'`). Full migration to SvelteKit 3 / Vite 8 / Workers with Static Assets is planned separately for a future major release.
