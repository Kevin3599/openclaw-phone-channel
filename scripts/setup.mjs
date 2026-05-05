#!/usr/bin/env node
/**
 * scripts/setup.mjs
 * 交互式终端配置面板 —— 读取 / 写入 .env
 *
 * 用法：node scripts/setup.mjs
 */

import * as readline from 'node:readline/promises';
import { stdin as input, stdout as output, exit } from 'node:process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dir, '..');
const ENV_PATH = resolve(ROOT, '.env');
const EXAMPLE_PATH = resolve(ROOT, '.env.example');

// ── 颜色帮助 ───────────────────────────────────────────────────────────────
const c = {
  reset: '\x1b[0m',
  bold:  '\x1b[1m',
  dim:   '\x1b[2m',
  cyan:  '\x1b[36m',
  green: '\x1b[32m',
  yellow:'\x1b[33m',
  red:   '\x1b[31m',
  blue:  '\x1b[34m',
};
const bold   = (s) => `${c.bold}${s}${c.reset}`;
const dim    = (s) => `${c.dim}${s}${c.reset}`;
const cyan   = (s) => `${c.cyan}${s}${c.reset}`;
const green  = (s) => `${c.green}${s}${c.reset}`;
const yellow = (s) => `${c.yellow}${s}${c.reset}`;
const red    = (s) => `${c.red}${s}${c.reset}`;

// ── 字段定义 ───────────────────────────────────────────────────────────────
const FIELDS = [
  {
    key: 'TWILIO_ACCOUNT_SID',
    label: 'Twilio Account SID',
    hint: '以 AC 开头，在 Twilio Console 首页可以找到',
    validate: (v) => v.startsWith('AC') && v.length === 34 ? null : '应以 AC 开头，共 34 个字符',
  },
  {
    key: 'TWILIO_AUTH_TOKEN',
    label: 'Twilio Auth Token',
    hint: '在 Twilio Console 首页 Account SID 旁边',
    secret: true,
    validate: (v) => v.length >= 20 ? null : '长度不足',
  },
  {
    key: 'TWILIO_PHONE_NUMBER',
    label: 'Twilio 电话号码',
    hint: '格式：+1xxxxxxxxxx（含国家码）',
    validate: (v) => v.startsWith('+') ? null : '应以 + 开头，包含国家码',
  },
  {
    key: 'OPENAI_API_KEY',
    label: 'OpenAI API Key',
    hint: '以 sk- 开头，需要 Realtime API 访问权限',
    secret: true,
    validate: (v) => v.startsWith('sk-') ? null : '应以 sk- 开头',
  },
  {
    key: 'PUBLIC_URL',
    label: '公网 URL',
    hint: '示例：https://xxxx.ngrok-free.app（不带末尾斜杠）',
    validate: (v) => v.startsWith('http') ? null : '应以 http:// 或 https:// 开头',
  },
  {
    key: 'PORT',
    label: '监听端口',
    hint: '默认 3000',
    default: '3000',
    validate: (v) => /^\d+$/.test(v) && +v > 0 && +v < 65536 ? null : '须为有效端口号 (1-65535)',
  },
  {
    key: 'OPENCLAW_API_URL',
    label: 'OpenClaw API 地址',
    hint: '默认 http://localhost:4000',
    default: 'http://localhost:4000',
    validate: (v) => v.startsWith('http') ? null : '应以 http:// 或 https:// 开头',
  },
  {
    key: 'OPENCLAW_API_KEY',
    label: 'OpenClaw API Key',
    hint: '若无鉴权可留空',
    optional: true,
    secret: true,
    validate: () => null,
  },
];

// ── 读取现有 .env ──────────────────────────────────────────────────────────
function loadEnv() {
  const path = existsSync(ENV_PATH) ? ENV_PATH : (existsSync(EXAMPLE_PATH) ? EXAMPLE_PATH : null);
  if (!path) return {};
  const lines = readFileSync(path, 'utf8').split('\n');
  const map = {};
  for (const line of lines) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) map[m[1]] = m[2].trim();
  }
  return map;
}

// ── 写入 .env ──────────────────────────────────────────────────────────────
function saveEnv(values) {
  const lines = [
    '# ── Twilio ──────────────────────────────────────',
    `TWILIO_ACCOUNT_SID=${values.TWILIO_ACCOUNT_SID ?? ''}`,
    `TWILIO_AUTH_TOKEN=${values.TWILIO_AUTH_TOKEN ?? ''}`,
    `TWILIO_PHONE_NUMBER=${values.TWILIO_PHONE_NUMBER ?? ''}`,
    '',
    '# ── OpenAI ──────────────────────────────────────',
    `OPENAI_API_KEY=${values.OPENAI_API_KEY ?? ''}`,
    '',
    '# ── Server ──────────────────────────────────────',
    `PUBLIC_URL=${values.PUBLIC_URL ?? ''}`,
    `PORT=${values.PORT ?? '3000'}`,
    '',
    '# ── OpenClaw ─────────────────────────────────────',
    `OPENCLAW_API_URL=${values.OPENCLAW_API_URL ?? 'http://localhost:4000'}`,
    `OPENCLAW_API_KEY=${values.OPENCLAW_API_KEY ?? ''}`,
  ];
  writeFileSync(ENV_PATH, lines.join('\n') + '\n', 'utf8');
}

// ── 主流程 ─────────────────────────────────────────────────────────────────
async function main() {
  const rl = readline.createInterface({ input, output });

  // 标题
  console.clear();
  console.log('');
  console.log(bold(cyan('  ╔══════════════════════════════════════════╗')));
  console.log(bold(cyan('  ║   openclaw-phone-channel  配置向导       ║')));
  console.log(bold(cyan('  ╚══════════════════════════════════════════╝')));
  console.log('');
  console.log(dim('  按 Enter 使用 [ 括号内 ] 的默认值，留空并回车可跳过可选项'));
  console.log('');

  const existing = loadEnv();
  const values = { ...existing };

  for (const field of FIELDS) {
    const current = existing[field.key];
    const displayCurrent = current
      ? (field.secret ? dim(`[${current.slice(0, 4)}****]`) : dim(`[${current}]`))
      : (field.default ? dim(`[${field.default}]`) : '');

    const prompt = `  ${bold(cyan(field.label))} ${displayCurrent}\n  ${dim(field.hint)}\n  › `;

    let answer;
    while (true) {
      answer = (await rl.question(prompt)).trim();

      // 使用已有值或默认值
      if (answer === '') {
        answer = current ?? field.default ?? '';
      }

      // 可选字段允许空
      if (answer === '' && field.optional) break;

      const err = field.validate(answer);
      if (err === null) break;
      console.log(`  ${red('✗')} ${err}\n`);
    }

    values[field.key] = answer;
    console.log(`  ${green('✓')} 已设置\n`);
  }

  // 预览
  console.log(bold('  ─────────────── 配置预览 ───────────────'));
  for (const field of FIELDS) {
    const v = values[field.key] ?? '';
    const display = field.secret && v ? `${v.slice(0, 4)}${'*'.repeat(Math.max(0, v.length - 4))}` : v;
    console.log(`  ${cyan(field.key.padEnd(24))} ${display || dim('(空)')}`);
  }
  console.log('');

  const confirm = (await rl.question(`  ${yellow('写入 .env？[Y/n]')} › `)).trim().toLowerCase();
  if (confirm === '' || confirm === 'y' || confirm === 'yes') {
    saveEnv(values);
    console.log('');
    console.log(`  ${green('✓')} 已写入 ${bold('.env')}`);
    console.log('');
    console.log(`  启动服务：${bold('npm run dev')}`);
    console.log(`  Docker 启动：${bold('docker compose up -d')}`);
  } else {
    console.log(`  ${yellow('已取消，未作任何修改')}`);
  }

  console.log('');
  rl.close();
}

main().catch((err) => {
  console.error(red(`\n  错误：${err.message}`));
  exit(1);
});
