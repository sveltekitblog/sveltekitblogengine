# 보안·프라이버시 및 셀프 감사 가이드

🌐 **[English](./SECURITY_ARCHITECTURE.md)** | **[README로 돌아가기](../README.kr.md)**

이 문서는 **SvelteKit Blog Engine (SKBE)**의 인증 구조, 데이터 격리, 시크릿 처리, 외부 네트워크 통신 내역을 정리하고, 사용자가 배포 전 소스코드에서 직접 모든 내용을 검증할 수 있는 방법을 안내합니다.

---

## 1. 데이터 주권 및 텔레메트리 배제

SKBE는 전적으로 사용자 본인의 Cloudflare 계정 내부에서만 동작합니다.

- **텔레메트리·임의 전송 없음**: 제작자 서버로 보내는 숨은 버전 체크, 사용량 분석, 오류 리포트, 백그라운드 콜백이 존재하지 않습니다.
- **모든 데이터는 사용자 계정에만 저장**:
  - `BLOG_DB` (Cloudflare D1): 게시글, 카테고리, 디자인 슬롯, 설정, 통계 스냅샷, 관리자 세션 해시.
  - `USER_DB` (Cloudflare D1): 방문자 계정, OAuth 연동 정보, 세션, 댓글, 방명록, 좋아요.
  - `IMAGES_KV` (Cloudflare KV): 업로드된 미디어(기본 어댑터) 및 단기 로그인 레이트 리밋 카운터.
  - 시크릿 (`ADMIN_PASSWORD`, `BETTER_AUTH_SECRET`, OAuth 키, API 토큰): 로컬 `.dev.vars`에서 공식 `wrangler` CLI를 통해 사용자 본인의 Cloudflare Pages 프로젝트로 직접 업로드됩니다.

---

## 2. 외부 네트워크 호출 전수 목록 (Outbound Network Inventory)

코드베이스 전체에서 외부로 나가는 모든 `fetch()` 호출 목록입니다. 외부 서비스 연동은 모두 **Opt-in(선택 활성화)** 방식이며, 사용자가 직접 인증 키를 입력하거나 기능을 켜지 않으면 호출되지 않습니다.

| 대상 도메인 / 엔드포인트 | 용도 | 동작 조건 / 기본값 | 소스 파일 |
| :--- | :--- | :--- | :--- |
| `api.cloudflare.com/client/v4/graphql` | 본인 사이트의 Cloudflare Web Analytics(RUM) 일별 통계 수집 | 본인 `CF_API_TOKEN`과 `CF_WEB_ANALYTICS_SITE_TAG`로 `apps/cfa-sync`를 배포한 경우에만 실행 | `apps/cfa-sync/src/index.ts`, `scripts/deploy-cfa-sync.js` |
| `api.cloudflare.com/client/v4/zones/.../purge_cache` | 글 발행·수정 후 Cloudflare Edge 캐시 퍼지 | `enable_cdn_cache`를 켜고 본인 Zone ID / API 토큰을 설정한 경우에만 실행 | `packages/shared/src/utils/cloudflare.ts` |
| `api.cloudflare.com/client/v4/accounts/.../workers/scripts/...` | 배포 시 본인 계정에 `cfa-sync` 워커가 이미 존재하는지 확인 | `scripts/deploy-cfa-sync.js` 로컬 실행 시 본인 Cloudflare 토큰으로 조회 | `scripts/deploy-cfa-sync.js` |
| `www.cloudflare.com/cdn-cgi/trace` | 로컬 시크릿 동기화 시 `ALLOWED_IP` 안내용으로 현재 공인 IP 조회 | `scripts/sync-secrets.js` 로컬 실행 중 `ALLOWED_IP` 확인 단계에서만 호출 | `scripts/sync-secrets.js` |
| `oauth2.googleapis.com/token`, `analyticsdata.googleapis.com` | 관리자 대시보드 내 GA4 트래픽 리포트 조회 | Opt-in: Google 서비스 계정 키를 설정한 경우에만 실행 | `apps/admin/src/lib/server/ga4.ts` |
| `oauth2.googleapis.com/token`, `adsense.googleapis.com` | 관리자 대시보드 내 AdSense 수익 리포트 조회 | Opt-in: AdSense OAuth 키를 설정한 경우에만 실행 | `apps/admin/src/lib/server/adsense.ts` |
| `upload.imagekit.io`, `api.imagekit.io` | 미디어 파일 업로드·목록 조회·삭제 | Opt-in: 스토리지를 `ImageKit`으로 전환한 경우에만 실행 | `packages/shared/src/storage/imagekit-adapter.ts` |
| `<본인-프로젝트>.supabase.co/storage/v1/...` | 미디어 파일 업로드·목록 조회·삭제 | Opt-in: 스토리지를 `Supabase`로 전환한 경우에만 실행 | `packages/shared/src/storage/supabase-adapter.ts` |
| 설정된 소셜 OAuth 공급자 (Google, GitHub 등) | Better Auth 기반 방문자 소셜 로그인 | Opt-in: 관리자 설정에서 활성화하고 본인 Client ID/Secret을 넣은 공급자만 동작 | `apps/blog/src/lib/auth.ts` |
| `hub.sveltekitblog.com/api/v1/posts/ingest` | 공개 포스트 요약을 커뮤니티 Hub 피드에 제출 | **Opt-in (기본 꺼짐)**: 관리자 설정에 Hub API Key를 입력하고, 글 작성 시 "허브 자동 제출"을 체크한 글만 전송 | `apps/admin/src/lib/server/hub.ts` |

> **Hub 연동 관련 안내**: 관리자 설정의 `board_api_key`가 비어 있으면 `hub.sveltekitblog.com`으로 어떠한 요청도 발생하지 않습니다. 활성화한 경우에도 사용자가 체크한 공개 글의 공개 메타데이터(제목, URL/슬러그, 카테고리, 본문 텍스트, 작성자 표시명)만 전송되며, 인증 정보·초안·방문자 데이터는 전송되지 않습니다.

---

## 3. CLI 설치·배포 스크립트 투명성 (`scripts/`)

프로비저닝 및 배포 스크립트(`scripts/setup.js`, `scripts/sync-secrets.js`, `scripts/deploy-multi.js`, `scripts/migrate-blog-db.js`)는 사용자 로컬 PC에서 실행되며, 공식 **`wrangler` CLI**를 통해 인증된 본인 Cloudflare 계정에만 명령을 전달합니다.

- **로컬 시크릿 보호**: `.dev.vars`, `.deploy-accounts.json`, `wrangler.json`은 `.gitignore`에 등록되어 있어 Git 저장소로 커밋되지 않습니다.
- **중간 서버 미경유**: 시크릿은 `wrangler pages secret bulk` / `wrangler secret put`으로 사용자 PC에서 Cloudflare로 직접 전송됩니다.

---

## 4. 3계층 인증 및 접근 제어 구조

```mermaid
flowchart TD
    Req["HTTP 요청 수신"] --> App{"대상 배포 앱"}

    App -- "apps/admin" --> IPCheck{"ALLOWED_IP 설정 여부"}
    IPCheck -- "불일치 (외부 IP)" --> DashOnly{"/dashboard* 경로인가?"}
    DashOnly -- "아니오 (/login, /posts, /settings, /api/*)" --> Block403["403 Forbidden 차단"]
    DashOnly -- "예" --> DashSess["dashboard_session 검증 (D1 SHA-256)\nadmin_session 무시 · 읽기 전용 강제"]

    IPCheck -- "ALLOWED_IP 일치\n(또는 미설정)" --> AdminSess["admin_session 검증 (D1 SHA-256)\n상수 시간 로그인 + KV 레이트 리밋"]

    App -- "apps/blog" --> BlogAuth["Better Auth (USER_DB)\nPBKDF2-SHA256 / 선택적 OAuth\n전역 IP 수집 기본 꺼짐"]
```

### 4.1 관리자 PC (`apps/admin`)
- **보안 위협 범위 축소 (`ALLOWED_IP`)**: `ALLOWED_IP`는 공용 네트워크나 ISP IP 변동 등 IP 기반 제어의 특성상 단독으로 완벽한 보안을 보장하는 장치는 아닙니다. 다만 화이트리스트 외 IP가 `/login`, `/posts`, `/settings` 및 모든 `/api/*` 경로에 도달하기 전에 `403 Forbidden`으로 사전 차단함으로써 노출 범위(공격 표면)를 실질적으로 줄여주는 1차 필터 역할을 합니다 (`apps/admin/src/hooks.server.ts`).
- **상수 시간(Constant-Time) 비밀번호 검증**: 로그인 시 입력값과 `ADMIN_PASSWORD`의 SHA-256 다이제스트를 상수 시간으로 비교해 타이밍 공격을 완화합니다 (`apps/admin/src/routes/login/+page.server.ts`).
- **해시 기반 서버 세션**: 로그인 성공 시 랜덤 UUID 토큰을 쿠키로 발급하고, D1 `admin_sessions` 테이블에는 **SHA-256 해시(`token_hash`)만 저장**합니다. DB가 열람되더라도 저장된 해시값만으로 세션을 재현할 수 없습니다 (`apps/admin/src/lib/server/adminSession.ts`).
- **브루트포스 레이트 리밋**: 로그인 실패 횟수를 `IMAGES_KV`(`rl:admin-login:<ip>`)에 기록하며, 5회 연속 실패 시 15분(`900초`) 동안 `429 Too Many Requests`를 반환합니다.
- **쿠키 보안 속성**: 세션 쿠키는 `HttpOnly`, `SameSite=Strict`, HTTPS 환경 `Secure` 플래그로 발급됩니다.

### 4.2 관리자 모바일 읽기 전용 뷰어 (`/dashboard`)
- 화이트리스트 외 IP에서는 `/dashboard`와 `/dashboard/login`만 통과되며, 모든 쓰기 경로와 CMS API는 `403 Forbidden`으로 차단됩니다.
- 외부 IP 요청에서는 `admin_session` 쿠키가 존재하더라도 무시하고, 별도의 PBKDF2 비밀번호(`dashboard_password_hash`)와 독립된 KV 레이트 리밋으로 발급된 `dashboard_session`만 인정합니다.
- `event.locals.isDashboardOnly = true` 플래그를 통해 관리자 메뉴나 변경 액션이 노출되지 않는 읽기 전용 모드로 동작합니다.

### 4.3 블로그 방문자 (`apps/blog`)
- **데이터베이스 물리 분리**: 방문자 계정, 세션, OAuth 토큰, 댓글/방명록은 `BLOG_DB`와 분리된 `USER_DB`에 저장됩니다.
- **비밀번호 해싱**: 이메일/비밀번호 회원가입은 Web Crypto **PBKDF2-SHA256** (16바이트 랜덤 솔트, `100,000`회 반복)을 사용합니다 (`apps/blog/src/lib/auth.ts`).
- **신뢰 오리진 고정**: Better Auth의 `baseURL`과 `trustedOrigins`는 요청 헤더(`Host`/`Origin`)가 아닌 환경변수 `BETTER_AUTH_URL`을 기준으로 고정합니다.
- **전역 IP 수집 제어 (`enable_ip_logging`)**: 기본값은 `false`(수집 안 함)입니다. 꺼져 있을 때는 `apps/blog/src/hooks.server.ts` 단계에서 `cf-connecting-ip`, `x-forwarded-for`, `x-real-ip` 헤더를 제거하고 `getClientAddress()`를 빈 문자열로 덮어쓰며, Better Auth에도 `disableIpTracking: true`를 전달합니다.

---

## 5. 콘텐츠·미디어 및 HTTP 보안 설정

- **HTTP 보안 헤더**:
  - `apps/blog`: `Content-Security-Policy`, `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-XSS-Protection: 1; mode=block`, 로그인 상태 HTML 응답에 `Cache-Control: private, no-store` 적용.
  - `apps/admin`: `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, 모든 HTML 응답에 `Cache-Control: private, no-store` 적용.
- **미디어 서빙**: `/images/[...path]` 응답에 `X-Content-Type-Options: nosniff`를 적용하며, SVG 파일에는 스크립트 실행을 막는 샌드박스 CSP를 부여합니다.
- **SQL 인젝션 방어**: 모든 DB 조회·저장은 Drizzle ORM 또는 D1 파라미터 바인딩(`db.prepare(...).bind(...)`)을 사용합니다.
- **오류 정보 비노출**: 서버 예외 발생 시 상세 스택은 서버 콘솔에만 기록하고, 클라이언트에는 일반화된 `"Internal Error"` 메시지만 반환합니다.

---

## 6. 5분 셀프 감사 체크리스트

문서의 내용을 그대로 믿지 않고, 저장소를 클론한 뒤 아래 명령어로 직접 확인할 수 있습니다.

```bash
# 1. 앱·공통 패키지·CLI 스크립트 전체의 외부 fetch() 호출 확인
git grep -n "fetch(" apps/ packages/ scripts/

# 2. hub.sveltekitblog.com 참조 위치 및 Opt-in 분기 확인
git grep -n "hub.sveltekitblog.com" apps/ packages/ scripts/

# 3. 로컬 시크릿 파일이 .gitignore로 정상 제외되는지 확인
git check-ignore -v apps/admin/.dev.vars apps/blog/.dev.vars .deploy-accounts.json apps/admin/wrangler.json

# 4. 핵심 인증 및 접근 제어 파일 직접 검토
# - apps/admin/src/hooks.server.ts
# - apps/admin/src/lib/server/adminSession.ts
# - apps/admin/src/routes/login/+page.server.ts
# - apps/blog/src/hooks.server.ts
# - apps/blog/src/lib/auth.ts
```

문서에 기재되지 않은 외부 통신이나 보안 취약점을 발견하신 경우 GitHub Issues로 제보해 주세요.

---

## 7. `npm audit` 의존성 경고 안내 (`@sveltejs/kit <=3.1.0`)

실제 대응 가능한 의존성 취약점(`xlsx`, `undici`, `ws`, `wrangler`, `postcss-selector-parser`, `@sveltejs/adapter-cloudflare`)은 모두 `package.json` / `package-lock.json`에 패치되어 있습니다.

`v1.0.x` 라인에서 `npm audit` 실행 시 `@sveltejs/kit <=3.1.0` 관련 **`high` 경고 1건**(`GHSA-27mw-82g8-phjj`, `GHSA-3r8g-jcqq-3p5j`, `GHSA-6cf5-gc4q-fm3x`, `GHSA-pfhg-q3qv-9q6r`)이 표시될 수 있으나, SKBE 기준 실제 영향은 다음과 같습니다.

- **SKBE 영향 없음 근거**:
  - `prerender`를 사용하지 않으므로(`export const prerender = false`) 프리렌더 페이지 `cache-control` XSS(`GHSA-27mw-82g8-phjj`)는 해당하지 않습니다.
  - 두 `svelte.config.js` 모두 `experimental.remoteFunctions`가 비활성이므로 Remote Functions 관련 2건(`GHSA-3r8g-jcqq-3p5j`, `GHSA-6cf5-gc4q-fm3x`)은 실행 경로가 존재하지 않습니다.
  - 신뢰할 수 없는 외부 URL로 리다이렉트하는 `use:enhance` 폼 액션이 없습니다(`GHSA-pfhg-q3qv-9q6r`).
- **`npm audit fix --force` 실행 금지**: `--force`를 실행하면 `@sveltejs/kit`이 `3.x`로, `@sveltejs/adapter-cloudflare`가 `9.x`(Cloudflare Pages 지원 종료·Vite 8 전용)로 강제 업그레이드되어 `v1.0.x` 빌드가 실패합니다(`parseSync` 오류). SvelteKit 3 / Vite 8 / Workers 전환은 추후 메이저 버전에서 별도 마이그레이션으로 진행할 예정입니다.
