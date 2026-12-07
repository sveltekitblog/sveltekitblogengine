#!/usr/bin/env node

/**
 * Copyright (C) 2026 SvelteKit Blog Engine
 *
 * Idempotent BLOG_DB D1 Migration Runner
 * - 1) Executes packages/shared/migrations/schema-blog-db.sql (CREATE TABLE IF NOT EXISTS)
 * - 2) Inspects PRAGMA table_info(posts) and adds missing columns (e.g. hub_category)
 */

import { execSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');

function resolveDefaultBlogDbName() {
    const wranglerPaths = [
        resolve(ROOT, 'apps/blog/wrangler.json'),
        resolve(ROOT, 'apps/admin/wrangler.json')
    ];
    for (const p of wranglerPaths) {
        if (existsSync(p)) {
            try {
                const w = JSON.parse(readFileSync(p, 'utf8'));
                const found = w.d1_databases?.find((d) => d.binding === 'BLOG_DB')?.database_name;
                if (found) return found;
            } catch (e) {}
        }
    }
    const backupPath = resolve(ROOT, 'wrangler.backup.json');
    if (existsSync(backupPath)) {
        try {
            const b = JSON.parse(readFileSync(backupPath, 'utf8'));
            if (b?.d1?.BLOG_DB?.name) return b.d1.BLOG_DB.name;
        } catch (e) {}
    }
    const accountsPath = resolve(ROOT, '.deploy-accounts.json');
    if (existsSync(accountsPath)) {
        try {
            const accs = JSON.parse(readFileSync(accountsPath, 'utf8'));
            if (accs?.main?.d1?.BLOG_DB?.name) return accs.main.d1.BLOG_DB.name;
        } catch (e) {}
    }
    return '';
}

const dbName = process.argv[2]?.trim() || resolveDefaultBlogDbName();
if (!dbName || !/^[a-zA-Z0-9_-]+$/.test(dbName)) {
    console.error('❌ [migrate-blog-db] 유효한 D1 데이터베이스 이름을 찾지 못했습니다. 인자로 전달하거나 먼저 setup을 실행하세요. 예: node scripts/migrate-blog-db.js my-blog-db');
    process.exit(1);
}

const execOpts = {
    cwd: ROOT,
    env: process.env,
};

console.log(`🔄 [migrate-blog-db] 기본 스키마 적용 시작 (${dbName})...`);
execSync(
    `npx wrangler d1 execute ${dbName} --remote --yes --file=packages/shared/migrations/schema-blog-db.sql`,
    { ...execOpts, stdio: 'inherit' }
);

console.log(`🔍 [migrate-blog-db] posts 테이블 컬럼 점검 (${dbName})...`);
const rawOutput = execSync(
    `npx wrangler d1 execute ${dbName} --remote --yes --json --command="PRAGMA table_info(posts);"`,
    { ...execOpts, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
);

const jsonStart = rawOutput.indexOf('[');
const jsonEnd = rawOutput.lastIndexOf(']');
if (jsonStart === -1 || jsonEnd === -1 || jsonEnd < jsonStart) {
    throw new Error(`[migrate-blog-db] PRAGMA table_info(posts) JSON 파싱 실패: ${rawOutput}`);
}

const parsed = JSON.parse(rawOutput.slice(jsonStart, jsonEnd + 1));
const columns = Array.isArray(parsed)
    ? parsed.flatMap((entry) => (Array.isArray(entry?.results) ? entry.results : []))
    : [];
const existingColumnNames = new Set(columns.map((col) => String(col?.name || '').trim()));

if (!existingColumnNames.has('hub_category')) {
    console.log(`➕ [migrate-blog-db] posts.hub_category 컬럼 추가 중 (${dbName})...`);
    execSync(
        `npx wrangler d1 execute ${dbName} --remote --yes --command="ALTER TABLE posts ADD COLUMN hub_category TEXT;"`,
        { ...execOpts, stdio: 'inherit' }
    );
} else {
    console.log(`✅ [migrate-blog-db] posts.hub_category 컬럼 이미 존재 (${dbName})`);
}
