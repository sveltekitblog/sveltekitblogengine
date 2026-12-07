#!/usr/bin/env node

/**
 * Copyright (C) 2026 SvelteKit Blog Engine
 *
 * Main Account Dynamic Deployment Runner
 * Resolves main Pages project names from local ignored config files
 * (.deploy-accounts.json or wrangler.backup.json) so package.json stays clean.
 *
 * Usage:
 *   node scripts/deploy-main.js blog
 *   node scripts/deploy-main.js admin
 */

import { execSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');

const target = process.argv[2]?.trim();
if (target !== 'blog' && target !== 'admin') {
    console.error('Usage: node scripts/deploy-main.js <blog|admin>');
    process.exit(1);
}

function resolveMainProjects() {
    let blogProject = '';
    let adminProject = '';

    const accountsPath = resolve(ROOT, '.deploy-accounts.json');
    if (existsSync(accountsPath)) {
        try {
            const accs = JSON.parse(readFileSync(accountsPath, 'utf8'));
            if (accs?.main?.blogProject) blogProject = accs.main.blogProject;
            if (accs?.main?.adminProject) adminProject = accs.main.adminProject;
        } catch (e) {}
    }

    const backupPath = resolve(ROOT, 'wrangler.backup.json');
    if (existsSync(backupPath)) {
        try {
            const backup = JSON.parse(readFileSync(backupPath, 'utf8'));
            if (!blogProject && backup?.blogProjectName) blogProject = backup.blogProjectName;
            if (!adminProject && backup?.adminProjectName) adminProject = backup.adminProjectName;
        } catch (e) {}
    }

    return { blogProject, adminProject };
}

const { blogProject, adminProject } = resolveMainProjects();
const projectName = target === 'blog' ? blogProject : adminProject;

if (!projectName) {
    console.error(`\n❌ [deploy-main] main 계정의 ${target} 프로젝트명을 찾을 수 없습니다.`);
    console.error('   [EN] Could not resolve main project name from .deploy-accounts.json or wrangler.backup.json.');
    console.error('   먼저 "npm run setup" 또는 "npm run restore"를 실행해 주세요.\n');
    process.exit(1);
}

const runStep = (cmd, cwd = ROOT) => {
    execSync(cmd, { cwd, stdio: 'inherit', env: process.env });
};

runStep('npm run migrate:blog-db');
runStep(`node scripts/sync-secrets.js apps/${target} ${projectName}`);
runStep(`npm run build:${target}`);
runStep(`npx wrangler pages deploy .svelte-kit/cloudflare --project-name ${projectName}`, resolve(ROOT, `apps/${target}`));

if (target === 'admin') {
    runStep('node scripts/deploy-cfa-sync.js main');
}
