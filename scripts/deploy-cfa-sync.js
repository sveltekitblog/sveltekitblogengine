/**
 * Copyright (C) 2026 SvelteKit Blog Engine
 *
 * Deploy the scheduled CFA synchronizer Worker.
 * Reads all configuration from .deploy-accounts.json (same pattern as deploy-multi.js).
 * No longer depends on apps/admin/.dev.vars or apps/blog/wrangler.json.
 *
 * Usage:
 *   npm run deploy:cfa-sync <account-key>   — deploy for a specific account
 *   npm run deploy:cfa-sync --all            — deploy for all accounts with cfa config
 */

import { existsSync, readFileSync, writeFileSync, rmSync, mkdirSync } from 'fs';
import { resolve, dirname } from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { syncAccounts } from './sync-accounts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');
const MIGRATION_FILE = resolve(ROOT, 'packages/shared/migrations/schema-blog-db.sql');
const WORKER_DIR = resolve(ROOT, 'apps/cfa-sync');
const args = process.argv.slice(2);

export async function checkWorkerExists(accountId, workerName, token, env = {}) {
    try {
        const isWin = process.platform === 'win32';
        const npxCmd = isWin ? 'npx.cmd' : 'npx';
        execSync(`${npxCmd} wrangler deployments list --name ${workerName}`, {
            stdio: 'pipe',
            env: { ...process.env, ...env }
        });
        return true;
    } catch {
        try {
            const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${workerName}`, {
                headers: { Authorization: `Bearer ${token}` }
            });
            return res.status === 200;
        } catch {
            return false;
        }
    }
}

export async function autoDetectSiteTag(accountId, token) {
    try {
        const today = new Date();
        const to = today.toISOString();
        const fromDate = new Date(today);
        fromDate.setUTCDate(today.getUTCDate() - 30);
        const from = fromDate.toISOString();
        const query = `query GetAllRum($accountTag: String!, $from: Time!, $to: Time!) {
          viewer {
            accounts(filter: {accountTag: $accountTag}) {
              traffic: rumPageloadEventsAdaptiveGroups(filter: {datetime_geq: $from, datetime_leq: $to}, limit: 5) {
                dimensions { siteTag }
              }
            }
          }
        }`;
        const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ query, variables: { accountTag: accountId, from, to } })
        });
        if (!res.ok) return null;
        const data = await res.json();
        const items = data.data?.viewer?.accounts?.[0]?.traffic || [];
        return items[0]?.dimensions?.siteTag || null;
    } catch {
        return null;
    }
}

export async function syncInitialDataToD1(acc, blogDb, siteTag, cfaToken, env, accountId) {
    const effectiveAccId = accountId || acc.cfa?.accountId || acc.accountId;
    console.log(`\n📊 [${acc.name || 'CFA'}] 초회 7일치 CFA 데이터 D1 동기화 시작...`);
    try {
        let timeZone = acc.timezone || '';
        let hostFilterMode = 'site_only';
        let rawSiteUrl = '';
        try {
            const cfgOut = execSync(`npx wrangler d1 execute ${blogDb.name} --remote --command="SELECT key, value FROM blog_settings WHERE key IN ('timezone', 'cfa_host_filter', 'siteUrl');" --json`, {
                cwd: ROOT,
                stdio: 'pipe',
                env
            }).toString();
            const parsed = JSON.parse(cfgOut);
            for (const row of parsed?.[0]?.results || []) {
                if (row.key === 'timezone' && !timeZone && row.value?.trim()) timeZone = row.value.trim();
                if (row.key === 'cfa_host_filter' && row.value === 'all') hostFilterMode = 'all';
                if (row.key === 'siteUrl' && row.value) {
                    try {
                        const p = JSON.parse(row.value);
                        rawSiteUrl = typeof p === 'string' ? p : '';
                    } catch {
                        rawSiteUrl = String(row.value);
                    }
                }
            }
        } catch {}
        if (!timeZone) timeZone = 'UTC';

        let filterHost = null;
        let scopeKey = 'all';
        if (hostFilterMode !== 'all') {
            const trimmed = rawSiteUrl.trim();
            const candidate = /^https?:\/\//i.test(trimmed)
                ? trimmed
                : (trimmed.includes('.') ? `https://${trimmed}` : '');
            if (candidate) {
                try {
                    const hostname = new URL(candidate).hostname.trim().toLowerCase();
                    if (hostname) {
                        filterHost = hostname;
                        scopeKey = `site_only:${hostname}`;
                    }
                } catch {}
            }
        }

        const getTimezoneOffsetMs = (tz, refDate) => {
            try {
                const utcDate = new Date(refDate.toLocaleString('en-US', { timeZone: 'UTC' }));
                const tzDate = new Date(refDate.toLocaleString('en-US', { timeZone: tz }));
                return tzDate.getTime() - utcDate.getTime();
            } catch {
                return 0;
            }
        };

        const getSiteDateStr = (offsetDays) => {
            const d = new Date(Date.now() + offsetDays * 86400 * 1000);
            return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
        };
        const dates = Array.from({ length: 7 }, (_, i) => getSiteDateStr(-(7 - i - 1)));

        const getSiteDayRangeUtc = (dateStr) => {
            const [y, m, d] = dateStr.split('-').map(Number);
            const baseUtc = Date.UTC(y, m - 1, d, 0, 0, 0);
            const offsetMs = getTimezoneOffsetMs(timeZone, new Date(baseUtc));
            const fromUtc = new Date(baseUtc - offsetMs);
            const toUtc = new Date(baseUtc + 86400 * 1000 - 1 - offsetMs);
            const now = new Date();
            return { from: fromUtc.toISOString(), to: (toUtc > now ? now : toUtc).toISOString() };
        };

        const hostDecl = filterHost ? ', $requestHost: String!' : '';
        const hostFilter = filterHost ? ', requestHost: $requestHost' : '';
        const query = `query GetDailyRum($accountTag: String!, $siteTag: String!${hostDecl}, $from: Time!, $to: Time!) {
          viewer {
            accounts(filter: {accountTag: $accountTag}) {
              traffic: rumPageloadEventsAdaptiveGroups(filter: {siteTag: $siteTag${hostFilter}, datetime_geq: $from, datetime_leq: $to}, limit: 100) {
                count sum { visits } avg { sampleInterval }
              }
              pages: rumPageloadEventsAdaptiveGroups(filter: {siteTag: $siteTag${hostFilter}, datetime_geq: $from, datetime_leq: $to}, limit: 1000) {
                count sum { visits } avg { sampleInterval } dimensions { requestPath }
              }
              referrers: rumPageloadEventsAdaptiveGroups(filter: {siteTag: $siteTag${hostFilter}, datetime_geq: $from, datetime_leq: $to}, limit: 1000) {
                count sum { visits } avg { sampleInterval } dimensions { refererHost }
              }
              countries: rumPageloadEventsAdaptiveGroups(filter: {siteTag: $siteTag${hostFilter}, datetime_geq: $from, datetime_leq: $to}, limit: 1000) {
                count sum { visits } avg { sampleInterval } dimensions { countryName }
              }
              devices: rumPageloadEventsAdaptiveGroups(filter: {siteTag: $siteTag${hostFilter}, datetime_geq: $from, datetime_leq: $to}, limit: 1000) {
                count sum { visits } avg { sampleInterval } dimensions { deviceType }
              }
              browsers: rumPageloadEventsAdaptiveGroups(filter: {siteTag: $siteTag${hostFilter}, datetime_geq: $from, datetime_leq: $to}, limit: 1000) {
                count sum { visits } avg { sampleInterval } dimensions { userAgentBrowser }
              }
              os: rumPageloadEventsAdaptiveGroups(filter: {siteTag: $siteTag${hostFilter}, datetime_geq: $from, datetime_leq: $to}, limit: 1000) {
                count sum { visits } avg { sampleInterval } dimensions { userAgentOS }
              }
              hosts: rumPageloadEventsAdaptiveGroups(filter: {siteTag: $siteTag${hostFilter}, datetime_geq: $from, datetime_leq: $to}, limit: 1000) {
                count sum { visits } avg { sampleInterval } dimensions { requestHost }
              }
            }
          }
        }`;

        const byDate = new Map();
        const dimensionMap = {
            pages: 'requestPath', referrers: 'refererHost', countries: 'countryName',
            devices: 'deviceType', browsers: 'userAgentBrowser', os: 'userAgentOS',
            hosts: 'requestHost'
        };

        await Promise.all(dates.map(async (date) => {
            const { from, to } = getSiteDayRangeUtc(date);
            const variables = { accountTag: effectiveAccId, siteTag, from, to };
            if (filterHost) variables.requestHost = filterHost;
            const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfaToken}` },
                body: JSON.stringify({ query, variables })
            });
            if (!res.ok) return;
            const payload = await res.json();
            if (payload.errors?.length) {
                console.warn('[CFA init] GraphQL errors:', payload.errors.map((e) => e.message).join(', '));
            }
            const data = payload.data?.viewer?.accounts?.[0];
            if (!data) return;

            const snapshot = {
                date,
                pageViews: 0,
                visitors: 0,
                details: { pages: [], referrers: [], countries: [], devices: [], browsers: [], os: [], hosts: [] },
                sampleInterval: 1,
                isExact: 1
            };
            for (const row of data.traffic || []) {
                snapshot.pageViews += Number(row.count) || 0;
                snapshot.visitors += Number(row.sum?.visits) || 0;
            }
            for (const [dimKey, field] of Object.entries(dimensionMap)) {
                for (const row of data[dimKey] || []) {
                    const rawName = String(row.dimensions?.[field] ?? '').trim();
                    const fallback = dimKey === 'referrers' ? 'Direct / None' : 'Unknown';
                    snapshot.details[dimKey].push({
                        name: rawName || fallback,
                        views: Number(row.count) || 0,
                        visitors: Number(row.sum?.visits) || 0,
                        sampleInterval: Number(row.avg?.sampleInterval) || 1
                    });
                }
            }
            byDate.set(date, snapshot);
        }));

        const now = new Date().toISOString();
        const crypto = await import('crypto');
        const sqlStatements = [];

        for (const snapshot of byDate.values()) {
            const detailsJson = JSON.stringify(snapshot.details);
            const dataHash = crypto.createHash('sha256').update(JSON.stringify({
                pageViews: snapshot.pageViews,
                visitors: snapshot.visitors,
                details: snapshot.details,
                sampleInterval: snapshot.sampleInterval,
                isExact: snapshot.isExact === 1
            })).digest('hex');

            const safeDetails = detailsJson.replace(/'/g, "''");
            sqlStatements.push(`INSERT INTO cf_daily_snapshots (date, page_views, visitors, details_json, data_hash, sample_interval, is_exact, fetched_at) VALUES ('${snapshot.date}', ${snapshot.pageViews}, ${snapshot.visitors}, '${safeDetails}', '${dataHash}', ${snapshot.sampleInterval}, ${snapshot.isExact}, '${now}') ON CONFLICT(date) DO UPDATE SET page_views = excluded.page_views, visitors = excluded.visitors, details_json = excluded.details_json, data_hash = excluded.data_hash, sample_interval = excluded.sample_interval, is_exact = excluded.is_exact, fetched_at = excluded.fetched_at;`);
            sqlStatements.push(`INSERT INTO visitor_stats (date, unique_visitors, page_views) VALUES ('${snapshot.date}', ${snapshot.visitors}, ${snapshot.pageViews}) ON CONFLICT(date) DO UPDATE SET unique_visitors = excluded.unique_visitors, page_views = excluded.page_views;`);
        }

        sqlStatements.push(`INSERT INTO cf_sync_state (id, initialized_at, last_synced_at, last_error) VALUES (1, '${now}', '${now}', NULL) ON CONFLICT(id) DO UPDATE SET last_synced_at = excluded.last_synced_at, last_error = NULL;`);
        sqlStatements.push(`INSERT INTO blog_settings (key, value, updated_at) VALUES ('cfa_synced_timezone', '${timeZone.replace(/'/g, "''")}', '${now}') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`);
        sqlStatements.push(`INSERT INTO blog_settings (key, value, updated_at) VALUES ('cfa_synced_host_scope', '${scopeKey.replace(/'/g, "''")}', '${now}') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at;`);

        const tempSqlPath = resolve(ROOT, `.cfa-init-${Date.now()}.sql`);
        writeFileSync(tempSqlPath, sqlStatements.join('\n'), 'utf8');

        try {
            execSync(`npx wrangler d1 execute ${blogDb.name} --remote --yes --file=${tempSqlPath}`, {
                cwd: ROOT,
                stdio: 'pipe',
                env
            });
            console.log(`✨ [${acc.name || 'CFA'}] 초회 7일치 CFA 데이터 D1 적재 성공! (${byDate.size}일치 적재 완료)`);
            return true;
        } finally {
            if (existsSync(tempSqlPath)) rmSync(tempSqlPath, { force: true });
        }
    } catch (e) {
        console.warn(`⚠ 초회 CFA 데이터 동기화 중 오류 (무시하고 계속):`, e.message);
        return false;
    }
}

export async function deployCfaSyncAccount(key, acc, options = {}) {
    console.log(`\n======================================================`);
    console.log(`🚀 [${acc.name || key}] CFA Sync Worker 배포 시작`);
    console.log(`======================================================`);

    // ── 계정 기본 정보 검증 ──────────────────────────────────────────────
    const isPlaceholder = (val) => !val || val.includes('YOUR_') || val.includes('여기에_');
    let cfa = acc.cfa || {};
    const effectiveAccountId = (!isPlaceholder(cfa.accountId)) ? cfa.accountId : acc.accountId;
    const effectiveToken = (!isPlaceholder(cfa.cfApiToken)) ? cfa.cfApiToken : acc.token;

    if (isPlaceholder(effectiveToken) || isPlaceholder(effectiveAccountId)) {
        console.log(`ℹ [${key}] [KO] CFA 설정이 완료되지 않아 CFA Sync Worker 배포를 건너뜁니다.`);
        console.log(`  [EN] Skipping CFA Sync Worker deployment (CFA configuration is not set).`);
        return;
    }

    const workerName = acc.cfa?.workerName || `${key}-cfa-sync`;
    const isForce = Boolean(options.force || args.includes('--force'));

    // ── CFA 섹션 검증 및 자동 감지 ──────────────────────────────────────
    const cfaToken = effectiveToken;
    let siteTag = cfa.cfSiteTag;

    if (!siteTag) {
        console.log(`🔍 [${key}] cfSiteTag가 없어 Cloudflare에서 활성 사이트 태그 자동 탐색 중...`);
        siteTag = await autoDetectSiteTag(effectiveAccountId, cfaToken);
        if (siteTag) {
            console.log(`✅ [${key}] 활성 siteTag 자동 감지 성공: ${siteTag}`);
        } else {
            console.error(`❌ [${key}] siteTag 자동 감지 실패. .deploy-accounts.json의 cfa.cfSiteTag를 확인하세요.`);
            return;
        }
    }

    // ── BLOG_DB 정보 추출 ────────────────────────────────────────────────
    const blogDb = acc.d1?.BLOG_DB;
    if (!blogDb?.name || !blogDb?.id) {
        console.error(`❌ [${key}] d1.BLOG_DB의 name 또는 id가 설정되지 않았습니다.`);
        return;
    }

    const generatedConfig = resolve(WORKER_DIR, 'wrangler.generated.json');
    const secretsFile = resolve(WORKER_DIR, 'secrets.generated.json');

    const wranglerConfig = {
        name: workerName,
        account_id: effectiveAccountId,
        main: 'src/index.ts',
        compatibility_date: '2026-09-03',
        workers_dev: false,
        triggers: { crons: ['0 */1 * * *'] },
        d1_databases: [{ binding: 'BLOG_DB', database_name: blogDb.name, database_id: blogDb.id }]
    };

    // 웹 로그인 계정(main)인지, API 토큰 서브 계정인지 판별
    const isWebLogin = isPlaceholder(acc.token);

    // 계정 격리용 env (API 토큰 계정일 때만 환경변수 격리 적용)
    const isolatedTempDir = resolve(ROOT, '.wrangler-multi-temp');
    if (!isWebLogin && !existsSync(isolatedTempDir)) mkdirSync(isolatedTempDir, { recursive: true });

    const env = isWebLogin
        ? {
            ...process.env,
            CI: 'true',
            CLOUDFLARE_ACCOUNT_ID: effectiveAccountId
        }
        : {
            ...process.env,
            CI: 'true',
            APPDATA: isolatedTempDir,
            LOCALAPPDATA: isolatedTempDir,
            CLOUDFLARE_API_TOKEN: acc.token,
            CLOUDFLARE_ACCOUNT_ID: acc.accountId
        };

    // ── 1. 중복 생성 방지: 워커 사전 존재 확인 ─────────────────────────
    if (!isForce) {
        const exists = await checkWorkerExists(effectiveAccountId, workerName, effectiveToken, env);
        if (exists) {
            console.log(`⏩ [${key}] [KO] CFA Sync Worker ("${workerName}")가 이미 등록되어 정상 작동 중입니다. 배포를 건너뜁니다.`);
            console.log(`   [EN] CFA Sync Worker ("${workerName}") is already active. Skipping deployment.`);
            console.log(`   [KO] 강제 재배포 필요 시: --force / [EN] For forced redeployment: --force`);
            return;
        }
    }

    try {
        writeFileSync(generatedConfig, JSON.stringify(wranglerConfig, null, 2));

            // 1. D1 스키마 마이그레이션 (옵션에 따라 중복 건너뛰기)
            if (!options.skipMigration) {
                console.log(`\n📦 [${key}] D1 스키마 마이그레이션 중... (${blogDb.name})`);
                execSync(
                    `npx wrangler d1 execute ${blogDb.name} --remote --yes --file=${MIGRATION_FILE}`,
                    { cwd: ROOT, stdio: 'inherit', env }
                );
            }

            // 2. Worker 배포 (코드 및 크론 트리거 등록)
            console.log(`\n🌎 [${key}] Worker 배포 중... (${workerName})`);
            execSync(
                `npx wrangler deploy --config ${generatedConfig}`,
                { cwd: WORKER_DIR, stdio: 'inherit', env }
            );

            // 3. Worker Secrets 주입 (임시 파일 경유 — Windows pipe 호환성)
            console.log(`\n🔐 [${key}] Worker Secrets 주입 중...`);
            writeFileSync(secretsFile, JSON.stringify({
                CF_ACCOUNT_ID: effectiveAccountId,
                CF_API_TOKEN: cfaToken,
                CF_WEB_ANALYTICS_SITE_TAG: siteTag
            }));
            execSync(
                `npx wrangler secret bulk --config ${generatedConfig} --file ${secretsFile}`,
                { cwd: WORKER_DIR, stdio: 'inherit', env }
            );

            console.log(`\n✨ [${acc.name || key}] CFA Sync Worker 배포 완료! 🎉`);
            console.log(`   Worker 이름: ${workerName}`);
            console.log(`   실행 주기: 매시간 정각 (cron: 0 */1 * * *)`);
            console.log(`   외부 도메인: 비활성화 (workers_dev: false, 외부 차단)`);

        // 4. [핵심] 초회 7일치 CFA 데이터 D1 직접 적재
        await syncInitialDataToD1(acc, blogDb, siteTag, cfaToken, env, effectiveAccountId);

    } finally {
        if (existsSync(generatedConfig)) rmSync(generatedConfig);
        if (existsSync(secretsFile)) {
            try { rmSync(secretsFile); } catch (e) {}
        }
        if (existsSync(isolatedTempDir)) {
            try { rmSync(isolatedTempDir, { recursive: true, force: true }); } catch (e) {}
        }
    }
}

async function main() {
    // 🔄 실행 시 백업 파일 기반 계정 정보 자동 동기화
    const accounts = syncAccounts(true);
    const target = args[0];

    if (!target) {
        console.log('\n📖 [사용법]');
        console.log('  npm run deploy:cfa-sync -- <계정키>');
        console.log('  npm run deploy:cfa-sync -- --all');
        console.log('\n📋 [계정 목록 및 CFA 설정 상태]');
        Object.entries(accounts).forEach(([key, acc]) => {
            const hasToken = acc.token && !acc.token.includes('여기에_');
            const hasCfa = acc.cfa?.cfApiToken && acc.cfa?.cfSiteTag;
            const status = !hasToken ? '🟡 token 미설정' : !hasCfa ? '🔴 cfa 섹션 없음' : '🟢 배포 준비 완료';
            console.log(`  - ${key} (${acc.name || '이름 없음'}): ${status}`);
        });
        console.log('\n💡 .deploy-accounts.json의 각 계정에 "cfa" 섹션을 추가하세요.');
        console.log('   예: "cfa": { "cfApiToken": "...", "cfSiteTag": "...", "workerName": "my-cfa-sync" }');
        console.log('');
        process.exit(0);
    }

    if (target === '--all') {
        const cfaAccounts = Object.entries(accounts).filter(([, acc]) => acc.cfa?.cfApiToken || acc.token);
        if (cfaAccounts.length === 0) {
            console.error('\n❌ 배포 가능한 계정이 없습니다.');
            process.exit(1);
        }
        console.log(`\n🌐 총 ${cfaAccounts.length}개 계정 CFA Sync Worker 배포를 시작합니다.`);
        for (const [key, acc] of cfaAccounts) {
            await deployCfaSyncAccount(key, acc);
        }
        console.log(`\n🎉 모든 계정의 CFA Sync Worker 처리가 완료되었습니다!`);
    } else if (accounts[target]) {
        await deployCfaSyncAccount(target, accounts[target]);
    } else {
        console.error(`\n❌ 등록되지 않은 계정입니다: "${target}"`);
        console.error(`👉 가능한 대상: ${Object.keys(accounts).join(', ')}, --all\n`);
        process.exit(1);
    }
}

const isDirectRun = Boolean(process.argv[1]) && resolve(process.argv[1]) === resolve(__filename);
if (isDirectRun) {
    main();
}
