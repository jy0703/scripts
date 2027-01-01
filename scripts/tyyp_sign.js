/**
 * 脚本名称：天翼云盘签到 + 绿色任务
 * 活动规则：每日签到得网盘空间；绿色体系签到 / 云盘存储签到 / 绿色任务 / 绿色等级权益
 * 脚本说明：
 *   - Node.js（呆呆面板 / 青龙）：运行完整绿色任务套件，覆盖绿色体系签到、云盘存储签到/抽奖、
 *     绿色任务、绿色等级权益与云盘容量查询；保留原签到脚本的多端精简入口。
 *   - Quantumult X / Loon / Surge：运行原有门户账密登录 + 每日签到 + 空间查询精简版。
 *   - 2026-10 改版登录：udb_login.jsp → login.html → encryptConf.do 取 pubkey/pre → appConf.do
 *     → loginSubmit.do；新版 login.html 的 JSEncrypt 提交 pre + hex 密文。
 *     Node 绿色套件登录走 PC unifyLoginForPC.action（j_rsaKey）+ {RSA} 密文。
 * 配置说明：boxjs/环境变量 tyyp_account，格式 账号;密码，多账号以 # 或换行分隔（密码中的 & 原样保留）
 *          Node 环境变量同名可用: TYYP_ACCOUNT；可选 TY_GREEN=备注#sessionKey[#sessionSecret]
 *          TYYP_CACHE_FILE 可覆盖 Node 绿色套件缓存路径
 * 更新时间：2027-01-01

------------------ Surge 配置 ------------------

[Script]
天翼云盘签到 = type=cron,cronexp="30 7 * * *",script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/tyyp_sign.js,wake-system=1

------------------- Loon 配置 -------------------

[Script]
cron "30 7 * * *" script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/tyyp_sign.js, timeout=600, tag=天翼云盘签到

--------------- Quantumult X 配置 ---------------

[task_local]
30 7 * * * https://raw.githubusercontent.com/jy0703/scripts/main/scripts/tyyp_sign.js, tag=天翼云盘签到, img-url=https://raw.githubusercontent.com/jy0703/scripts/main/icons/tianyiyunpan.png, enabled=true

 */
const __IS_NODE__ = typeof process !== 'undefined' && !!(process.versions && process.versions.node) && typeof module !== 'undefined' && typeof require === 'function';

if (__IS_NODE__) {
    runGreenSuite();
} else {
    runLegacySignScript();
}

// ---------- Node：天翼云盘绿色任务套件 ----------
function runGreenSuite() {
const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const crypto = require('crypto');
const { execFile } = require('child_process');
const readline = require('readline');

const ACTIVITY_ID = 'ACT2024cztx';
const APP_KEY = '600100422';
const LOGIN_APP_KEY = '8025431004';
const LOGIN_CLIENT_TYPE = '10020';
const BASE_M = 'https://m.cloud.189.cn';
const BASE_API = 'https://api.cloud.189.cn';
const BASE_CLOUD = 'https://cloud.189.cn';
const BASE_AUTH = 'https://open.e.189.cn/api/logbox/oauth2';
const GREEN_REFERER = 'https://m.cloud.189.cn/zt/2024/green-task-system/index.html?uxChannel=10021132000';
const PC_SUFFIX_PARAM = 'clientType=TELEMAC&version=1.0.0&channelId=web_cloud.189.cn';

const SCRIPT_CONFIG = {
  // 尝试所有非付费、非订购任务。需要开启时改成 TRY_ALL: true, 不是青龙环境变量。
  // false 只做已验证可接口完成的任务。
  TRY_ALL: false,
  // 单个任务最多调用 doGreenTask 次数。
  MAX_DO_PER_TASK: 5,
  // 默认跑 1-4 类任务。taskType=5 当前接口返回参数无效，先不纳入默认执行。
  TASK_TYPES: [1, 2, 3, 4],
  // 指定任务名白名单：即使不是已验证直连任务，也尝试调用 doGreenTask。
  FORCE_TASK_NAME_PATTERNS: ['月月备份减碳排', '完成1次手动上传文件', '完成1次分享'],
  // 指定 taskId 白名单，抓到准确 taskId 后可填这里。
  FORCE_TASK_IDS: [],
  // 指定任务调用上限覆盖。手动上传需要 10 次调用才能完成。
  TASK_MAX_DO_OVERRIDES: {
    TASK_2024_SDshangchuan: 10
  },
  // 多账号之间随机等待秒数。
  INTERVAL_MIN: 0,
  INTERVAL_MAX: 30,
  // 青龙通知开关。
  ENABLE_NOTIFY: true,
  // 云盘存储空间签到。绿色体系签到和云盘存储签到是两套接口。
  ENABLE_STORAGE_SIGN: true,
  // 云盘存储签到后的两次抽奖，常见奖励也是空间容量。
  ENABLE_STORAGE_LOTTERY: true,
  // 优先使用青龙已有 OCR_SERVER；留空时读取面板环境变量 OCR_SERVER。
  OCR_SERVER: '',
  // OCR 服务不可达时快速回退人工验证码，避免单个账号卡很久。
  OCR_TIMEOUT_MS: 5000,
  OCR_PATHS: ['/ocr', '/ocr/b64/json', '/ocr/b64'],
  // 日志显示控制。
  LOG_PENDING_TASKS: true,
  LOG_PENDING_TASK_LIMIT: 30,
  LOG_COMPLETED_TASKS: false,
  LOG_EACH_TASK_ATTEMPT: false,
  // 登录设备盐，改动会生成新的设备 ID，通常不要改。
  DEVICE_SALT: 'tianyi-green-qinglong-device-v1',
  // 留空时自动选择 /ql/data/tianyi_green_cache.json 或脚本同目录缓存。
  CACHE_FILE: ''
};

const TY_GREEN_ENV = process.env.TY_GREEN || process.env.ty_green || process.env.tianyi_green || '';
const TYYP_ENV = resolveTypEnv();

function resolveTypEnv() {
  const envVal = process.env.tyyp_account || process.env.TYYP_ACCOUNT || process.env.TYYP || process.env.tyyp || '';
  if (envVal) return envVal;
  const cliArg = process.argv.slice(2).find(a => /^\d{11}[;#]/.test(a));
  return cliArg || '';
}
const CAPTCHA_ENV = process.env.TYYP_CAPTCHA || process.env.tyyp_captcha || '';
const SMS_ENV = process.env.TYYP_SMS || process.env.tyyp_sms || '';
const INTERACTIVE_SMS_MODE = String(process.env.TYYP_INTERACTIVE_SMS ?? process.env.tyyp_interactive_sms ?? 'auto').trim().toLowerCase();
const SMS_WAIT_SECONDS = Math.min(600, Math.max(30, envNumber('TYYP_SMS_WAIT_SECONDS', 300) || 300));
const TRY_ALL = envBool('TY_GREEN_TRY_ALL', SCRIPT_CONFIG.TRY_ALL === true);
const MAX_DO_PER_TASK = Math.max(1, envNumber('TY_GREEN_MAX_DO_PER_TASK', SCRIPT_CONFIG.MAX_DO_PER_TASK || 5));
const TASK_TYPES = parseNumberList(process.env.TY_GREEN_TASK_TYPES || process.env.ty_green_task_types || SCRIPT_CONFIG.TASK_TYPES, [1, 2, 3, 4]);
const FORCE_TASK_NAME_PATTERNS = (Array.isArray(SCRIPT_CONFIG.FORCE_TASK_NAME_PATTERNS) ? SCRIPT_CONFIG.FORCE_TASK_NAME_PATTERNS : [])
  .map(x => String(x || '').trim())
  .filter(Boolean);
const FORCE_TASK_IDS = new Set((Array.isArray(SCRIPT_CONFIG.FORCE_TASK_IDS) ? SCRIPT_CONFIG.FORCE_TASK_IDS : [])
  .map(x => String(x || '').trim())
  .filter(Boolean));
const TASK_MAX_DO_OVERRIDES = SCRIPT_CONFIG.TASK_MAX_DO_OVERRIDES && typeof SCRIPT_CONFIG.TASK_MAX_DO_OVERRIDES === 'object'
  ? SCRIPT_CONFIG.TASK_MAX_DO_OVERRIDES
  : {};

const INTERVAL_MIN = Math.max(0, envNumber('TYYP_INTERVAL_MIN', SCRIPT_CONFIG.INTERVAL_MIN || 0));
const INTERVAL_MAX = Math.max(INTERVAL_MIN, envNumber('TYYP_INTERVAL_MAX', SCRIPT_CONFIG.INTERVAL_MAX || 0));
const ENABLE_NOTIFY = envBool('TYYP_NOTIFY', SCRIPT_CONFIG.ENABLE_NOTIFY !== false);
const ENABLE_STORAGE_SIGN = envBool('TYYP_STORAGE_SIGN', SCRIPT_CONFIG.ENABLE_STORAGE_SIGN !== false);
const ENABLE_STORAGE_LOTTERY = envBool('TYYP_STORAGE_LOTTERY', SCRIPT_CONFIG.ENABLE_STORAGE_LOTTERY !== false);
const OCR_SERVER = String(SCRIPT_CONFIG.OCR_SERVER || process.env.OCR_SERVER || '').trim().replace(/\/+$/, '');
const OCR_TIMEOUT_MS = Math.max(2000, Number(SCRIPT_CONFIG.OCR_TIMEOUT_MS || 5000) || 5000);
const OCR_PATHS = (Array.isArray(SCRIPT_CONFIG.OCR_PATHS) ? SCRIPT_CONFIG.OCR_PATHS : ['/ocr'])
  .map(x => String(x || '').trim())
  .filter(x => x === '' || x.startsWith('/'));
const LOG_COMPLETED_TASKS = envBool('TY_GREEN_LOG_COMPLETED_TASKS', SCRIPT_CONFIG.LOG_COMPLETED_TASKS === true);
const LOG_PENDING_TASKS = envBool('TY_GREEN_LOG_PENDING_TASKS', SCRIPT_CONFIG.LOG_PENDING_TASKS !== false);
const LOG_PENDING_TASK_LIMIT = Math.max(1, envNumber('TY_GREEN_LOG_PENDING_TASK_LIMIT', SCRIPT_CONFIG.LOG_PENDING_TASK_LIMIT || 30));
const LOG_EACH_TASK_ATTEMPT = envBool('TY_GREEN_LOG_EACH_TASK_ATTEMPT', SCRIPT_CONFIG.LOG_EACH_TASK_ATTEMPT === true);
const DEVICE_SALT = SCRIPT_CONFIG.DEVICE_SALT || 'tianyi-green-qinglong-device-v1';
const CACHE_FILE = resolveCacheFile();

function resolveCacheFile() {
  const cliArg = process.argv.slice(2).find(a => a.endsWith('.json') && a.includes('tianyi_green'));
  if (cliArg) return cliArg;
  return process.env.TYYP_CACHE_FILE || process.env.TY_GREEN_CACHE_FILE || SCRIPT_CONFIG.CACHE_FILE || defaultCacheFile();
}

const APP_UA = 'Mozilla/5.0 (Linux; Android 13; SM-N9860) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Ecloud/11.1.0 Mobile Safari/537.36';
const PC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) cloud189/1.0.0 Chrome/69.0.3497.128 Electron/4.2.12 Safari/537.36';

const DIRECT_TASKS = new Set([
  'TASK_2024_ZDBF',
  'TASK_2024_TZ',
  'TASK_2024_AI',
  'TASK_2024_AIwenda',
  'TASK_2024_AIsoutu',
  'TASK_2024_AIhuitu',
  'TASK_2024_AIbiji',
  'TASK_2025_deepseek',
  'TASK_2024_SDshangchuan',
  'TASK_2024_fenxiang',
  'TASK_2024_yuebeifen',
  'TASK_2024_ZXbianji',
  'TASK_2024_ZYzhuancun',
  'TASK_2024_YDbaogao',
  'TASK_2024_DGkongjianbao',
  'TASK_2024_DGbangongbao',
  'TASK_2025_NZJL100'
]);

const CLIENT_TASKS = new Set([]);

const EXCLUDE_TASKS = new Set([
]);

const PAID_TASK_NAME_RE = /订购|购买|开通|空间包|办公包|会员|付费/;

const b64map = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const biRm = '0123456789abcdefghijklmnopqrstuvwxyz';
const globalReports = [];

function defaultCacheFile() {
  if (fs.existsSync('/ql/data')) return '/ql/data/tianyi_green_cache.json';
  if (fs.existsSync('/ql')) return '/ql/tianyi_green_cache.json';
  return path.join(__dirname, 'tianyi_green_cache.json');
}

function defaultScriptDir() {
  for (const dir of ['/ql/data/scripts', '/ql/scripts', process.cwd(), __dirname]) {
    try {
      if (dir && fs.existsSync(dir) && fs.statSync(dir).isDirectory()) return dir;
    } catch (_) {}
  }
  return path.dirname(CACHE_FILE || __filename);
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isInteractiveSmsEnabled() {
  if (['0', 'false', 'no', 'off'].includes(INTERACTIVE_SMS_MODE)) return false;
  if (['1', 'true', 'yes', 'on', 'force'].includes(INTERACTIVE_SMS_MODE)) return true;
  // auto：仅终端手动运行时等待输入，青龙定时/无终端环境不挂住。
  return !!(process.stdin.isTTY && process.stdout.isTTY);
}

async function promptSmsCode(account) {
  console.log(`\n[${mask(account.username)}] 短信验证码已发送，请在 ${SMS_WAIT_SECONDS} 秒内输入（直接回车或输入 q 取消，取消后仍可用 TYYP_SMS 续跑）。`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const lines = rl[Symbol.asyncIterator]();
    const deadline = Date.now() + SMS_WAIT_SECONDS * 1000;
    while (Date.now() < deadline) {
      process.stdout.write(`__TYYP_SMS_INPUT__ 请输入 ${mask(account.username)} 的短信验证码: `);
      let timer = null;
      const timeout = new Promise(resolve => {
        timer = setTimeout(() => resolve({ timeout: true }), Math.max(1, deadline - Date.now()));
      });
      const result = await Promise.race([lines.next(), timeout]);
      clearTimeout(timer);
      if (result.timeout) {
        console.log('\n短信验证码输入超时。');
        return '';
      }
      if (result.done) return '';
      const answer = String(result.value || '').trim();
      if (!answer || /^(q|quit|exit)$/i.test(answer)) return '';
      const code = answer.replace(/\D/g, '');
      if (/^\d{4,8}$/.test(code)) return code;
      console.log('验证码格式不对，请输入 4-8 位数字，或输入 q 取消。');
    }
    return '';
  } finally {
    try { rl.close(); } catch (_) {}
  }
}

function randInt(min, max) {
  min = Number(min) || 0;
  max = Number(max) || 0;
  if (max <= min) return min;
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

const PHONE_MASK = '***********';

function isPhoneNumber(s) {
  const digits = String(s || '').replace(/[\s-]/g, '').replace(/^\+/, '');
  return /^1[3-9]\d{9}$/.test(digits) || /^861[3-9]\d{9}$/.test(digits);
}

function mask(s) {
  if (!s) return '';
  s = String(s).trim();
  // 手机号隐藏全部数字，不保留前三位/后四位。
  if (isPhoneNumber(s)) return PHONE_MASK;
  if (s.length <= 8) return s.slice(0, 2) + '***';
  if (s.includes('@')) {
    const [a, b] = s.split('@');
    return mask(a) + '@' + b;
  }
  if (s.length <= 12) return s.slice(0, 3) + '***';
  return s.slice(0, 8) + '...' + s.slice(-4);
}

function line(title = '') {
  const text = String(title || '').trim();
  if (!text) return '────────────────────────────────────────';
  return `────────── ${text} ──────────`;
}

function nowText() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function envBool(name, fallback = false) {
  const raw = process.env[name] ?? process.env[name.toLowerCase()];
  if (raw === undefined || raw === null || String(raw).trim() === '') return !!fallback;
  const value = String(raw).trim().toLowerCase();
  if (['1', 'true', 'yes', 'y', 'on', 'enable', 'enabled'].includes(value)) return true;
  if (['0', 'false', 'no', 'n', 'off', 'disable', 'disabled'].includes(value)) return false;
  return !!fallback;
}

function envNumber(name, fallback = 0) {
  const raw = process.env[name] ?? process.env[name.toLowerCase()];
  if (raw === undefined || raw === null || String(raw).trim() === '') return Number(fallback) || 0;
  const n = Number(raw);
  return Number.isFinite(n) ? n : (Number(fallback) || 0);
}

function parseNumberList(value, fallback = []) {
  const raw = Array.isArray(value) ? value.join(',') : String(value || '');
  const list = raw
    .split(/[,，\s]+/)
    .map(x => Number(String(x).trim()))
    .filter(x => Number.isFinite(x) && x > 0);
  return list.length ? list : fallback.slice();
}

function accountSourceLabel(source) {
  if (source === 'TY_GREEN') return 'sessionKey';
  if (source === 'TYYP') return '账号密码';
  if (source === 'HYBRID') return 'sessionKey+账号密码';
  return source || '未知';
}

function writeCaptchaViewer(captchaFile, accountName) {
  try {
    if (!captchaFile || !fs.existsSync(captchaFile)) return '';
    const base64 = fs.readFileSync(captchaFile).toString('base64');
    const file = path.join(defaultScriptDir(), `tianyi_captcha_${sha1(accountName).slice(0, 8)}.html`);
    const html = [
      '<!doctype html>',
      '<html><head><meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width,initial-scale=1">',
      '<title>天翼云盘验证码</title>',
      '<style>body{font-family:Arial,sans-serif;padding:24px;background:#f6f7f9;color:#111}img{display:block;width:220px;max-width:100%;height:auto;margin:16px 0;padding:16px;background:#fff;border:1px solid #ddd}code{background:#eee;padding:2px 6px;border-radius:4px}</style>',
      '</head><body>',
      `<h2>天翼云盘验证码：${mask(accountName)}</h2>`,
      '<p>看图后，在青龙环境变量中填写：<code>TYYP_CAPTCHA=账号原文#验证码</code>，然后手动运行本脚本一次。</p>',
      `<img alt="captcha" src="data:image/png;base64,${base64}">`,
      `<p>生成时间：${new Date().toISOString()}</p>`,
      '</body></html>'
    ].join('');
    fs.writeFileSync(file, html, 'utf8');
    return file;
  } catch (_) {
    return '';
  }
}

function sha1(s) {
  return crypto.createHash('sha1').update(String(s)).digest('hex');
}

function md5(s) {
  return crypto.createHash('md5').update(String(s)).digest('hex');
}

function makeSignature(params) {
  return sha1(Object.entries(params).map(([k, v]) => `${k}=${v}`).sort().join('&'));
}

function getGmtTime() {
  return new Date().toUTCString();
}

function calculateHmacSign(secretKey, sessionKey, operate, url, date) {
  const requestUri = new URL(url).pathname;
  const plain = `SessionKey=${sessionKey}&Operate=${operate}&RequestURI=${requestUri}&Date=${date}`;
  return crypto.createHmac('sha1', String(secretKey)).update(plain).digest('hex').toUpperCase();
}

function calculateMd5SignFromParams(params) {
  if (typeof params === 'string') {
    return md5(params.split('&').sort().join('&'));
  }
  return md5(Object.entries(params).map(([k, v]) => `${k}=${v}`).sort().join('&'));
}

function b64tohex(b64str) {
  let hexstr = '';
  let e = 0;
  let c = 0;
  for (let i = 0; i < b64str.length; i++) {
    const ch = b64str[i];
    if (ch === '=') continue;
    const v = b64map.indexOf(ch);
    if (v < 0) continue;
    if (e === 0) {
      e = 1;
      hexstr += biRm[v >> 2];
      c = 3 & v;
    } else if (e === 1) {
      e = 2;
      hexstr += biRm[(c << 2) | (v >> 4)];
      c = 15 & v;
    } else if (e === 2) {
      e = 3;
      hexstr += biRm[c];
      hexstr += biRm[v >> 2];
      c = 3 & v;
    } else {
      e = 0;
      hexstr += biRm[(c << 2) | (v >> 4)];
      hexstr += biRm[15 & v];
    }
  }
  if (e === 1) hexstr += biRm[c << 2];
  return hexstr;
}

function rsaEncode(publicKeyBody, text) {
  const publicKey = publicKeyBody.includes('BEGIN PUBLIC KEY')
    ? publicKeyBody
    : `-----BEGIN PUBLIC KEY-----\n${publicKeyBody}\n-----END PUBLIC KEY-----`;
  const encrypted = crypto.publicEncrypt({
    key: publicKey,
    padding: crypto.constants.RSA_PKCS1_PADDING
  }, Buffer.from(String(text)));
  return b64tohex(encrypted.toString('base64'));
}

function splitEntries(value) {
  return String(value || '')
    .split(/\n|&/)
    .map(x => x.trim())
    .filter(Boolean);
}

function splitPair(line) {
  const idx = line.indexOf('#');
  if (idx < 0) return [line.trim(), ''];
  return [line.slice(0, idx).trim(), line.slice(idx + 1).trim()];
}

function parseSessionAccounts() {
  return splitEntries(TY_GREEN_ENV).map((line, idx) => {
    const parts = String(line || '').split('#').map(x => x.trim()).filter(Boolean);
    if (parts.length >= 3) {
      return { name: parts[0] || `session账号${idx + 1}`, sessionKey: parts[1], sessionSecret: parts[2], source: 'TY_GREEN' };
    }
    const [left, right] = splitPair(line);
    if (right) return { name: left || `session账号${idx + 1}`, sessionKey: right, source: 'TY_GREEN' };
    return { name: `session账号${idx + 1}`, sessionKey: left, source: 'TY_GREEN' };
  }).filter(x => x.sessionKey);
}

function parsePasswordAccounts() {
  const raw = String(TYYP_ENV || '').trim();
  if (!raw) return [];
  const entries = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.includes(';')) {
      // 仓库 / 呆呆面板格式：账号;密码，多账号以 # 或换行分隔；密码原样保留（可含 &）
      for (const item of line.split(/#+/)) {
        if (item.trim()) entries.push(item.trim());
      }
    } else {
      // 兼容原附件 TYYP 账号#密码格式；仅当 & 后紧跟下一组「账号#」时才拆分
      for (const item of line.split(/&(?=[^&\s#]+#)/)) {
        if (item.trim()) entries.push(item.trim());
      }
    }
  }
  return entries.map((line, idx) => {
    let username = '';
    let password = '';
    const semi = line.indexOf(';');
    if (semi >= 0) {
      username = line.slice(0, semi).trim();
      password = line.slice(semi + 1);
    } else {
      [username, password] = splitPair(line);
    }
    return {
      name: username || `密码账号${idx + 1}`,
      username,
      password,
      source: 'TYYP'
    };
  }).filter(x => x.username && x.password);
}

function parseCaptchaMap() {
  const map = new Map();
  for (const line of splitEntries(CAPTCHA_ENV)) {
    const [account, code] = splitPair(line);
    if (!account || !code) continue;
    map.set(account, code);
    const digits = String(account).replace(/\D/g, '');
    if (digits.length >= 4) map.set(digits.slice(-4), code);
  }
  return map;
}

function parseSmsMap() {
  const map = new Map();
  for (const line of splitEntries(SMS_ENV)) {
    const [account, code] = splitPair(line);
    if (account && code) map.set(account, code);
  }
  return map;
}

function pickCode(map, account) {
  if (!map || !account) return '';
  const keys = [account.username, account.name, account.alias]
    .map(x => String(x || '').trim())
    .filter(Boolean);
  for (const key of [...keys]) {
    const digits = key.replace(/\D/g, '');
    if (digits.length >= 4) keys.push(digits.slice(-4));
  }
  for (const key of keys) {
    const code = map.get(key);
    if (code) return code;
  }
  return '';
}

function ok(resp) {
  if (!resp || typeof resp !== 'object') return false;
  if (resp.code !== undefined) return String(resp.code) === '0' || Number(resp.code) === 0;
  if (resp.status !== undefined) return Number(resp.status) === 0;
  if (resp.res_code !== undefined) return Number(resp.res_code) === 0;
  return false;
}

function compactJson(value, maxLen = 180) {
  const text = JSON.stringify(value);
  if (!text) return '';
  return text.length > maxLen ? text.slice(0, maxLen) + '...' : text;
}

function sanitizeLogText(text) {
  return String(text || '')
    // 兜底：接口/错误信息里即使带回完整手机号，输出时也全部隐藏。
    .replace(/(?<!\d)(?:\+?86[-\s]?)?1[3-9](?:[-\s]?\d){9}(?!\d)/g, PHONE_MASK)
    .replace(/(sessionKey=)[0-9a-fA-F-]{24,}/g, '$1***')
    .replace(/("sessionKey"\s*:\s*")[^"]+(")/g, '$1***$2');
}

// 所有控制台输出统一过一遍手机号隐藏，避免某处日志漏打完整号码。
for (const level of ['log', 'info', 'warn', 'error']) {
  const original = console[level].bind(console);
  console[level] = (...args) => original(...args.map(arg => (
    typeof arg === 'string' ? sanitizeLogText(arg) : arg
  )));
}

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = n;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  const fixed = value >= 100 || idx === 0 ? 0 : value >= 10 ? 1 : 2;
  return `${Number(value.toFixed(fixed))}${units[idx]}`;
}

function normalizeRewardValue(value, key = '') {
  if (value === undefined || value === null || value === '') return '';
  const lowerKey = String(key).toLowerCase();
  if (typeof value === 'number') {
    if (/(space|capacity|size|quota|byte|bytes)/i.test(lowerKey)) return formatBytes(value) || String(value);
    if (/(score|green|carbon|rewardvalue|amount)/i.test(lowerKey)) return `${value}g`;
    return String(value);
  }
  const text = String(value).trim();
  if (!text) return '';
  if (/^\d+(\.\d+)?$/.test(text)) {
    if (/(space|capacity|size|quota|byte|bytes)/i.test(lowerKey)) return formatBytes(Number(text)) || text;
    if (/(score|green|carbon|rewardvalue|amount)/i.test(lowerKey)) return `${text}g`;
  }
  return text;
}

function extractRewardTexts(resp) {
  const results = [];
  const seen = new Set();
  const rewardKeys = /(reward|prize|award|space|capacity|quota|size|score|green|carbon|amount|name|desc|description|title)/i;
  const spaceKeys = /(space|capacity|quota|size|byte|bytes)/i;
  const walk = (node, pathParts = [], depth = 0) => {
    if (!node || depth > 5) return;
    if (Array.isArray(node)) {
      node.slice(0, 8).forEach((item, idx) => walk(item, pathParts.concat(String(idx)), depth + 1));
      return;
    }
    if (typeof node !== 'object') return;
    for (const [key, value] of Object.entries(node)) {
      const pathText = pathParts.concat(key).join('.');
      if (value && typeof value === 'object') {
        walk(value, pathParts.concat(key), depth + 1);
        continue;
      }
      if (!rewardKeys.test(key) && !rewardKeys.test(pathText)) continue;
      const normalized = normalizeRewardValue(value, key);
      if (!normalized || normalized === 'true' || normalized === 'false') continue;
      const label = spaceKeys.test(key) ? '空间' : key;
      const text = `${label}=${normalized}`;
      if (!seen.has(text)) {
        seen.add(text);
        results.push(text);
      }
    }
  };
  walk(resp);
  return results;
}

function extractXmlTag(text, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = String(text || '').match(re);
  return m ? unescapeHtml(m[1]).trim() : '';
}

function storageBonusText(resp) {
  if (!resp || typeof resp !== 'object') return '';
  if (resp.raw) {
    const tip = extractXmlTag(resp.raw, 'resultTip');
    if (tip) return tip;
  }
  const directKeys = ['netdiskBonus', 'bonus', 'bonusSpace', 'spaceBonus', 'capacityBonus'];
  for (const key of directKeys) {
    if (resp[key] !== undefined && resp[key] !== null && resp[key] !== '') {
      const value = Number(resp[key]);
      if (Number.isFinite(value)) return `${value}MB`;
      return String(resp[key]);
    }
  }
  const rewards = extractRewardTexts(resp);
  return rewards.join('，');
}

function storageLotteryText(resp) {
  if (!resp || typeof resp !== 'object') return '';
  if (resp.raw) {
    const tip = extractXmlTag(resp.raw, 'resultTip') || extractXmlTag(resp.raw, 'description') || extractXmlTag(resp.raw, 'prizeName');
    if (tip) return tip;
  }
  if (resp.prizeName) return String(resp.prizeName);
  if (resp.prizeGradeName) return String(resp.prizeGradeName);
  if (resp.name) return String(resp.name);
  if (resp.errorCode || resp.errorMsg) return sanitizeLogText([resp.errorCode, resp.errorMsg].filter(Boolean).join('：'));
  const rewards = extractRewardTexts(resp);
  return sanitizeLogText(rewards.join('，') || compactJson(resp, 120));
}

function capacityTotal(info, key) {
  const n = Number(info && info[key] && info[key].totalSize);
  return Number.isFinite(n) ? n : null;
}

function capacityDeltaText(before, after) {
  if (!before || !after) return '';
  const parts = [];
  const cloudBefore = capacityTotal(before, 'cloudCapacityInfo');
  const cloudAfter = capacityTotal(after, 'cloudCapacityInfo');
  const familyBefore = capacityTotal(before, 'familyCapacityInfo');
  const familyAfter = capacityTotal(after, 'familyCapacityInfo');
  if (cloudBefore !== null && cloudAfter !== null) parts.push(`个人容量 ${cloudAfter >= cloudBefore ? '+' : ''}${formatBytes(cloudAfter - cloudBefore) || '0B'}`);
  if (familyBefore !== null && familyAfter !== null) parts.push(`家庭容量 ${familyAfter >= familyBefore ? '+' : ''}${formatBytes(familyAfter - familyBefore) || '0B'}`);
  return parts.join('，');
}

function taskTypeLabel(taskType) {
  const labels = {
    1: '每日/常规',
    2: '周期',
    3: '成长',
    4: '专项',
    5: '绿植气泡'
  };
  return labels[taskType] ? `taskType=${taskType}(${labels[taskType]})` : `taskType=${taskType}`;
}

function isForceTask(task) {
  const taskId = String(task.taskId || '');
  const taskName = String(task.taskName || '');
  if (taskId && FORCE_TASK_IDS.has(taskId)) return true;
  return FORCE_TASK_NAME_PATTERNS.some(pattern => taskName.includes(pattern));
}

function taskMaxDo(task) {
  const taskId = String(task.taskId || '');
  const override = Number(TASK_MAX_DO_OVERRIDES[taskId]);
  if (Number.isFinite(override) && override > 0) return override;
  return MAX_DO_PER_TASK;
}

function ensureDirForFile(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
}

function loadCache() {
  try {
    if (!fs.existsSync(CACHE_FILE)) return { version: 2, accounts: {} };
    const data = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    if (!data.accounts) data.accounts = {};
    return data;
  } catch (e) {
    console.log(`缓存读取失败，将重建：${e.message}`);
    return { version: 2, accounts: {} };
  }
}

function saveCache(cache) {
  try {
    ensureDirForFile(CACHE_FILE);
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2));
  } catch (e) {
    console.log(`缓存写入失败：${e.message}`);
  }
}

function unescapeHtml(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function pickRegex(text, patterns, name, required = true) {
  for (const p of patterns) {
    const m = String(text || '').match(p);
    if (m && m[1]) return unescapeHtml(m[1]);
  }
  if (required) throw new Error(`登录页缺少字段：${name}`);
  return '';
}

function sanitizeHeaderValue(v) {
  return String(v || '').replace(/[\r\n\t]/g, '').trim();
}

function validHeaderValue(v) {
  v = sanitizeHeaderValue(v);
  // Node HTTP headers cannot contain non-latin control/Unicode text.
  return !!v && /^[\x20-\x7e]+$/.test(v);
}

class CookieJar {
  constructor(cookies = {}) {
    this.cookies = { ...cookies };
  }
  setFromHeaders(setCookie) {
    if (!setCookie) return;
    const arr = Array.isArray(setCookie) ? setCookie : [setCookie];
    for (const item of arr) {
      const first = String(item).split(';')[0];
      const eq = first.indexOf('=');
      if (eq > 0) {
        const name = first.slice(0, eq).trim();
        const value = first.slice(eq + 1).trim();
        if (name) this.cookies[name] = value;
      }
    }
  }
  header(extra = '') {
    const base = Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join('; ');
    return [base, extra].filter(Boolean).join('; ');
  }
  export() {
    return { ...this.cookies };
  }
}

function httpRequest(method, url, { params = {}, body = null, headers = {}, timeout = 20000, jar = null, follow = 0, buffer = false } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
    });

    let data = null;
    const finalHeaders = { ...headers };
    if (jar) {
      const cookieText = jar.header(finalHeaders.Cookie || finalHeaders.cookie || '');
      if (cookieText) finalHeaders.Cookie = cookieText;
      delete finalHeaders.cookie;
    }
    if (body !== null && body !== undefined) {
      if (typeof body === 'string' || Buffer.isBuffer(body)) data = body;
      else data = new URLSearchParams(body).toString();
      finalHeaders['Content-Type'] = finalHeaders['Content-Type'] || 'application/x-www-form-urlencoded';
      finalHeaders['Content-Length'] = Buffer.byteLength(data);
    }

    const client = u.protocol === 'http:' ? http : https;
    const req = client.request(u, { method, headers: finalHeaders, timeout }, res => {
      if (jar) jar.setFromHeaders(res.headers['set-cookie']);
      const chunks = [];
      res.on('data', d => chunks.push(d));
      res.on('end', async () => {
        const buf = Buffer.concat(chunks);
        const location = res.headers.location;
        if (location && res.statusCode >= 300 && res.statusCode < 400 && follow > 0) {
          const next = new URL(location, u).toString();
          try {
            const r = await httpRequest('GET', next, { headers, timeout, jar, follow: follow - 1, buffer });
            resolve(r);
          } catch (e) {
            reject(e);
          }
          return;
        }
        const text = buffer ? '' : buf.toString('utf8');
        let json = null;
        if (!buffer) {
          try { json = JSON.parse(text); } catch (_) { json = null; }
        }
        resolve({ statusCode: res.statusCode, headers: res.headers, text, json, buffer: buf, url: u.toString() });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (data !== null) req.write(data);
    req.end();
  });
}

async function requestJson(method, url, opts = {}) {
  const r = await httpRequest(method, url, opts);
  if (r.statusCode < 200 || r.statusCode >= 300) {
    throw new Error(`HTTP ${r.statusCode}: ${r.text.slice(0, 300)}`);
  }
  return r.json || { raw: r.text };
}

function get(url, params = {}, headers = {}) {
  return requestJson('GET', url, { params, headers: greenHeaders(headers) });
}

function postForm(url, body = {}, headers = {}) {
  return requestJson('POST', url, { body, headers: greenHeaders(headers) });
}

function normalizeOcrCode(value) {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object') {
    for (const key of ['code', 'result', 'data', 'text', 'captcha', 'value', 'msg']) {
      const picked = normalizeOcrCode(value[key]);
      if (picked) return picked;
    }
    return '';
  }
  const text = String(value).trim();
  const m = text.match(/[A-Za-z0-9]{4,8}/);
  return m ? m[0] : '';
}

async function requestOcr(url, payload, contentType) {
  const headers = { 'Accept': 'application/json, text/plain, */*' };
  let body = payload;
  if (contentType === 'json') {
    headers['Content-Type'] = 'application/json;charset=utf-8';
    body = JSON.stringify(payload);
  }
  const res = await httpRequest('POST', url, { body, headers, timeout: OCR_TIMEOUT_MS });
  if (res.statusCode < 200 || res.statusCode >= 300) throw new Error(`HTTP ${res.statusCode}`);
  return normalizeOcrCode(res.json || res.text);
}

function execFileText(command, args, timeout = OCR_TIMEOUT_MS) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout }, (error, stdout) => {
      if (error) return resolve('');
      resolve(String(stdout || ''));
    });
  });
}

async function recognizeCaptchaByTesseract(file) {
  if (!file || !fs.existsSync(file)) return '';
  const variants = [file];
  const sharp = (() => {
    try { return require('sharp'); } catch (_) { return null; }
  })();
  if (sharp) {
    const out = path.join(path.dirname(file), `${path.basename(file, path.extname(file))}_ocr.png`);
    try {
      await sharp(file)
        .resize({ width: 448, kernel: 'nearest' })
        .grayscale()
        .normalize()
        .threshold(150)
        .png()
        .toFile(out);
      variants.unshift(out);
    } catch (_) {}
  }
  for (const image of variants) {
    const text = await execFileText('tesseract', [
      image,
      'stdout',
      '--psm',
      '8',
      '-c',
      'tessedit_char_whitelist=ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    ]);
    const code = normalizeOcrCode(text);
    if (code && code.length >= 4) return code.slice(0, 4);
  }
  return '';
}

async function recognizeCaptchaByOcr(file) {
  if (!file || !fs.existsSync(file)) return '';
  if (!OCR_SERVER) return recognizeCaptchaByTesseract(file);
  const base64 = fs.readFileSync(file).toString('base64');
  const jsonPayloads = [
    { image: base64 },
    { img: base64 },
    { base64 }
  ];

  for (const pathPart of OCR_PATHS) {
    const url = OCR_SERVER + pathPart;
    for (const payload of jsonPayloads) {
      try {
        const code = await requestOcr(url, payload, 'json');
        if (code) return code;
      } catch (_) {}
    }
  }
  return recognizeCaptchaByTesseract(file);
}

function greenHeaders(headers = {}) {
  return {
    'User-Agent': APP_UA,
    'Accept': 'application/json, text/plain, */*',
    'Referer': GREEN_REFERER,
    'Origin': 'https://m.cloud.189.cn',
    ...headers
  };
}

class CaptchaRequired extends Error {
  constructor(account, captchaUrl, captchaFile, captchaViewFile, message = '需要验证码') {
    super(message);
    this.name = 'CaptchaRequired';
    this.account = account;
    this.captchaUrl = captchaUrl;
    this.captchaFile = captchaFile;
    this.captchaViewFile = captchaViewFile;
  }
}

class DeviceVerifyRequired extends Error {
  constructor(account, message = '设备二次校验') {
    super(message);
    this.name = 'DeviceVerifyRequired';
    this.account = account;
  }
}

class SmsRequired extends Error {
  constructor(account, message = '需要短信验证码') {
    super(message);
    this.name = 'SmsRequired';
    this.account = account;
  }
}

class TianyiLoginManager {
  constructor(cache, captchaMap, smsMap) {
    this.cache = cache;
    this.captchaMap = captchaMap;
    this.smsMap = smsMap;
  }

  key(username) {
    return sha1(`tyyp:${username}`);
  }

  entry(username) {
    const k = this.key(username);
    if (!this.cache.accounts[k]) this.cache.accounts[k] = {};
    const e = this.cache.accounts[k];
    e.usernameMask = mask(username);
    // 设备 ID 只生成一次并永久固定，避免每次重登被判定为新设备。
    if (!e.deviceId) e.deviceId = this.makeDeviceId(username);
    if (!e.pinnedCookies || typeof e.pinnedCookies !== 'object') e.pinnedCookies = {};
    // 从历史 storageCookies 回填设备相关 cookie，增强信任设备连续性。
    if (e.storageCookies && typeof e.storageCookies === 'object') {
      for (const key of ['DEVICEID', 'GUID', 'GRAYNUMBER', 'OPENINFO']) {
        if (e.storageCookies[key] && !e.pinnedCookies[key]) e.pinnedCookies[key] = e.storageCookies[key];
      }
    }
    e.trustedDevice = true;
    return e;
  }

  makeDeviceId(username) {
    return crypto.createHash('sha256').update(`${username}|${DEVICE_SALT}|SM-N9860|Android13`).digest('hex').slice(0, 32);
  }

  trustedCookieSeed(e) {
    const seed = {};
    const pinned = (e && e.pinnedCookies) || {};
    const storage = (e && e.storageCookies) || {};
    for (const key of ['DEVICEID', 'GUID', 'GRAYNUMBER', 'OPENINFO']) {
      if (pinned[key]) seed[key] = pinned[key];
      else if (storage[key]) seed[key] = storage[key];
    }
    // 主动写入脚本固定 deviceId，尽量让登录页识别为同一设备。
    if (e && e.deviceId) {
      if (!seed.DEVICEID) seed.DEVICEID = `${String(e.deviceId).toUpperCase()}=${sha1(e.deviceId).slice(0, 32).toUpperCase()}`;
      if (!seed.GUID) seed.GUID = String(e.deviceId).slice(0, 32);
    }
    return seed;
  }

  pinTrustedDevice(e, jarCookies = {}) {
    if (!e.pinnedCookies || typeof e.pinnedCookies !== 'object') e.pinnedCookies = {};
    for (const key of ['DEVICEID', 'GUID', 'GRAYNUMBER', 'OPENINFO']) {
      if (jarCookies && jarCookies[key]) e.pinnedCookies[key] = jarCookies[key];
    }
    // 绝对不覆盖已有 deviceId。
    if (!e.deviceId) e.deviceId = this.makeDeviceId(e.usernameMask || 'unknown');
    e.trustedDevice = true;
    e.devicePinnedAt = new Date().toISOString();
  }

  deviceHeaders(deviceId) {
    return {
      'X-Ecloud-Device-Id': deviceId,
      'X-Device-Id': deviceId,
      'X-Request-Device': deviceId,
      'x-request-id': crypto.randomUUID ? crypto.randomUUID() : sha1(Date.now() + Math.random()).slice(0, 32),
      'clientType': LOGIN_CLIENT_TYPE
    };
  }

  async validateSession(sessionKey) {
    if (!sessionKey) return false;
    const res = await get(`${BASE_M}/market/getGreenLevelList.action`, { sessionKey, activityId: ACTIVITY_ID }).catch(() => null);
    return !!(res && ok(res));
  }

  async ensureSession(account) {
    const e = this.entry(account.username);
    if (e.sessionKey && await this.validateSession(e.sessionKey)) {
      console.log(`[${mask(account.username)}] 复用缓存 sessionKey=${mask(e.sessionKey)}｜信任设备=${e.deviceId.slice(0, 12)}...`);
      this.pinTrustedDevice(e, e.storageCookies || {});
      saveCache(this.cache);
      return e.sessionKey;
    }
    if (e.sessionKey) console.log(`[${mask(account.username)}] 缓存 sessionKey 已失效，使用固定设备重登 deviceId=${e.deviceId.slice(0, 12)}...`);
    const code = pickCode(this.captchaMap, account);
    const smsCode = pickCode(this.smsMap, account);
    const loginInfo = smsCode
      ? await this.loginBySms(account, smsCode, e)
      : await this.loginByPassword(account, code, e);
    e.sessionKey = loginInfo.sessionKey;
    e.sessionSecret = loginInfo.sessionSecret || '';
    e.accessToken = loginInfo.accessToken || '';
    e.updatedAt = new Date().toISOString();
    delete e.pendingLogin;
    delete e.pendingSmsLogin;
    saveCache(this.cache);
    return e.sessionKey;
  }

  async ensureStorageCookieJar(account) {
    const e = this.entry(account.username);
    if (e.storageCookies && Object.keys(e.storageCookies).length) {
      return new CookieJar(e.storageCookies);
    }
    if (!account.username || !account.password) throw new Error('云盘存储签到需要账号密码登录 Cookie');
    console.log(`[${mask(account.username)}] 云盘存储签到缺少网页登录 Cookie，尝试刷新登录态`);
    const code = pickCode(this.captchaMap, account);
    const smsCode = pickCode(this.smsMap, account);
    const loginInfo = smsCode
      ? await this.loginBySms(account, smsCode, e)
      : await this.loginByPassword(account, code, e);
    e.sessionKey = loginInfo.sessionKey;
    e.sessionSecret = loginInfo.sessionSecret || '';
    e.accessToken = loginInfo.accessToken || '';
    e.updatedAt = new Date().toISOString();
    delete e.pendingLogin;
    delete e.pendingSmsLogin;
    saveCache(this.cache);
    if (!e.storageCookies || !Object.keys(e.storageCookies).length) throw new Error('网页登录成功但未得到存储签到 Cookie');
    return new CookieJar(e.storageCookies);
  }

  async getPrelogin(account, e) {
    // 预登录时带上已信任设备 cookie，降低“设备ID不存在/二次设备校验”概率。
    const jar = new CookieJar(this.trustedCookieSeed(e));
    const url = `${BASE_CLOUD}/unifyLoginForPC.action?appId=${LOGIN_APP_KEY}&clientType=${LOGIN_CLIENT_TYPE}&returnURL=${encodeURIComponent('https://m.cloud.189.cn/zhuanti/2020/loginErrorPc/index.html')}&timeStamp=${Date.now()}`;
    const res = await httpRequest('GET', url, {
      headers: {
        'User-Agent': PC_UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        ...this.deviceHeaders(e.deviceId)
      },
      jar,
      follow: 3
    });
    if (res.statusCode < 200 || res.statusCode >= 300) throw new Error(`预登录失败 HTTP ${res.statusCode}`);
    const html = res.text;
    const pre = {
      paramId: pickRegex(html, [/paramId\s*=\s*"([^"]+)"/, /paramId'\s+value='([^']+)'/], 'paramId'),
      reqId: pickRegex(html, [/reqId\s*=\s*"([^"]+)"/, /REQID\s*=\s*"([^"]+)"/], 'reqId'),
      returnUrl: pickRegex(html, [/returnUrl\s*=\s*'([^']+)'/, /returnUrl\s*=\s*"([^"]+)"/], 'returnUrl'),
      captchaToken: pickRegex(html, [/captchaToken['"]?\s+value=['"]([^'"]+)['"]/, /name=['"]captchaToken['"][^>]*value=['"]([^'"]+)['"]/], 'captchaToken'),
      jRsakey: pickRegex(html, [/j_rsaKey['"]?\s+value=['"]([^'"]+)['"]/, /id=['"]j_rsaKey['"][^>]*value=['"]([^'"]+)['"]/], 'j_rsaKey'),
      lt: pickRegex(html, [/lt\s*=\s*"([A-Za-z0-9._-]+)"/, /LT\s*=\s*"([A-Za-z0-9._-]+)"/], 'lt', false),
      cookies: jar.export(),
      createdAt: Date.now()
    };
    // 2026 新页面中可能出现“二维码登录成功”等文案，宽松正则会误命中 lt。
    // 实际请求头需要的是 Set-Cookie 里的 LT。
    if (!validHeaderValue(pre.lt) && pre.cookies && pre.cookies.LT) pre.lt = pre.cookies.LT;
    pre.lt = sanitizeHeaderValue(pre.lt);
    if (!validHeaderValue(pre.lt)) throw new Error('登录页缺少合法 LT Cookie');
    pre.captchaUrl = `${BASE_AUTH}/picCaptcha.do?token=${encodeURIComponent(pre.captchaToken)}`;
    return pre;
  }

  async checkNeedCaptcha(account, pre, e) {
    const jar = new CookieJar(pre.cookies || {});
    const userName = `{RSA}${rsaEncode(pre.jRsakey, account.username)}`;
    const headers = {
      'User-Agent': PC_UA,
      'Referer': `${BASE_AUTH}/unifyAccountLogin.do`,
      'X-Requested-With': 'XMLHttpRequest',
      'REQID': pre.reqId,
      'lt': pre.lt,
      'Cookie': `LT=${pre.lt}`,
      ...this.deviceHeaders(e.deviceId)
    };
    const body = {
      appKey: LOGIN_APP_KEY,
      accountType: '02',
      userName
    };
    try {
      const res = await httpRequest('POST', `${BASE_AUTH}/needcaptcha.do`, { body, headers, jar });
      const text = String(res.text || '').trim();
      return text && text !== '0';
    } catch (err) {
      console.log(`[${mask(account.username)}] needcaptcha 检测失败，改由 loginSubmit 判断：${err.message}`);
      return false;
    }
  }

  async saveCaptchaImage(account, pre, e) {
    try {
      const dir = path.dirname(CACHE_FILE);
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `tianyi_captcha_${sha1(account.username).slice(0, 8)}.png`);
      const jar = new CookieJar(pre.cookies || {});
      const res = await httpRequest('GET', pre.captchaUrl, {
        headers: {
          'User-Agent': PC_UA,
          'Referer': `${BASE_AUTH}/unifyAccountLogin.do`,
          'Cookie': `LT=${pre.lt}`,
          ...this.deviceHeaders(e.deviceId)
        },
        jar,
        buffer: true
      });
      if (res.statusCode >= 200 && res.statusCode < 300 && res.buffer && res.buffer.length > 100) {
        fs.writeFileSync(file, res.buffer);
        return file;
      }
    } catch (_) {}
    return '';
  }

  async requireCaptcha(account, pre, e, msg = '触发验证码') {
    const file = await this.saveCaptchaImage(account, pre, e);
    const viewFile = writeCaptchaViewer(file, account.username);
    e.pendingLogin = pre;
    saveCache(this.cache);
    throw new CaptchaRequired(account.username, pre.captchaUrl, file, viewFile, msg);
  }

  async solveCaptchaByOcr(account, pre, e, reason) {
    const file = await this.saveCaptchaImage(account, pre, e);
    if (!file) {
      console.log(`[${mask(account.username)}] OCR跳过：验证码图片保存失败`);
      return '';
    }
    const viewFile = writeCaptchaViewer(file, account.username);
    console.log(`[${mask(account.username)}] ${reason}，尝试 OCR 识别：${file}`);
    if (viewFile) console.log(`[${mask(account.username)}] 验证码查看页：${viewFile}`);
    const code = await recognizeCaptchaByOcr(file).catch(err => {
      console.log(`[${mask(account.username)}] OCR请求失败：${err.message}`);
      return '';
    });
    if (!code) {
      console.log(`[${mask(account.username)}] OCR未识别出有效验证码，转人工处理`);
      e.pendingLogin = pre;
      saveCache(this.cache);
      return '';
    }
    console.log(`[${mask(account.username)}] OCR识别验证码：${code}`);
    return code;
  }

  async smsNeedCaptcha(account, pre, e) {
    const jar = new CookieJar(pre.cookies || {});
    const headers = {
      'User-Agent': PC_UA,
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'Referer': `${BASE_AUTH}/unifyAccountLogin.do`,
      'X-Requested-With': 'XMLHttpRequest',
      'REQID': pre.reqId,
      'lt': pre.lt,
      'Cookie': `LT=${pre.lt}`,
      ...this.deviceHeaders(e.deviceId)
    };
    const body = {
      mobile: `{RSA}${rsaEncode(pre.jRsakey, account.username)}`,
      appKey: LOGIN_APP_KEY
    };
    const res = await httpRequest('POST', `${BASE_AUTH}/smsNeedcaptcha.do`, { body, headers, jar }).catch(err => ({ error: err.message }));
    if (res.error) {
      console.log(`[${mask(account.username)}] smsNeedcaptcha 检测失败，先尝试直接发送短信：${res.error}`);
      return false;
    }
    const raw = res.json !== null && res.json !== undefined ? res.json : String(res.text || '').trim();
    return Number(raw) === 0;
  }

  async sendSmsLoginCode(account, pre, e, reason = '需要短信验证') {
    const needCaptcha = await this.smsNeedCaptcha(account, pre, e);
    let smsCaptchaCode = '';
    if (needCaptcha) {
      smsCaptchaCode = await this.solveCaptchaByOcr(account, pre, e, '发送短信前需要图形验证码');
      if (!smsCaptchaCode) {
        await this.requireCaptcha(account, pre, e, '发送短信前需要图形验证码，OCR未成功');
      }
    }

    const jar = new CookieJar(pre.cookies || {});
    const headers = {
      'User-Agent': PC_UA,
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'Referer': `${BASE_AUTH}/unifyAccountLogin.do`,
      'X-Requested-With': 'XMLHttpRequest',
      'REQID': pre.reqId,
      'lt': pre.lt,
      'Cookie': `LT=${pre.lt}`,
      ...this.deviceHeaders(e.deviceId)
    };
    const body = {
      mobile: `{RSA}${rsaEncode(pre.jRsakey, account.username)}`,
      appKey: LOGIN_APP_KEY,
      captchaToken: needCaptcha ? pre.captchaToken : '',
      validateCode: smsCaptchaCode
    };
    const res = await httpRequest('POST', `${BASE_AUTH}/web/sendSmsCode.do`, { body, headers, jar });
    const json = res.json || {};
    const msg = String(json.msg || json.errorMsg || json.resultMsg || res.text || '');
    if (Number(json.result) !== 0) {
      throw new Error(`短信发送失败：${msg.slice(0, 120) || compactJson(json, 120)}`);
    }
    e.pendingSmsLogin = {
      pre,
      reason,
      sentAt: Date.now(),
      createdAt: Date.now()
    };
    saveCache(this.cache);
    if (isInteractiveSmsEnabled()) {
      console.log(`[${mask(account.username)}] 已触发短信验证码，等待交互输入…`);
      return true;
    }
    console.log(`[${mask(account.username)}] 已触发短信验证码，请在青龙变量 TYYP_SMS 填入：完整账号#短信验证码`);
    throw new SmsRequired(account.username, `${reason}，短信验证码已发送`);
  }

  // 发送短信；交互模式下等待输入并在同一次运行中完成登录，返回 loginInfo。
  // 非交互模式（青龙定时等）仍抛 SmsRequired，走 TYYP_SMS 续跑。
  async ensureSmsLoginStarted(account, e, reason, pre = null, depth = 0) {
    const pending = e.pendingSmsLogin;
    if (pending && pending.pre && Date.now() - Number(pending.sentAt || 0) < 60 * 1000) {
      if (isInteractiveSmsEnabled() && depth < 3) {
        // 刚发过短信，不重发，直接等用户输入刚才那条的验证码。
        const code = await promptSmsCode(account);
        if (code) return this.loginBySms(account, code, e, depth + 1);
      }
      throw new SmsRequired(account.username, `${pending.reason || reason}，短信验证码已发送，请勿频繁重发`);
    }
    const smsPre = pre || await this.getPrelogin(account, e);
    if (!validHeaderValue(smsPre.lt) && smsPre.cookies && smsPre.cookies.LT) smsPre.lt = smsPre.cookies.LT;
    smsPre.lt = sanitizeHeaderValue(smsPre.lt);
    await this.sendSmsLoginCode(account, smsPre, e, reason);
    // 只有交互模式能走到这里（非交互已在 sendSmsLoginCode 抛 SmsRequired）。
    if (depth >= 3) throw new SmsRequired(account.username, `${reason}，短信验证重试次数过多`);
    const code = await promptSmsCode(account);
    if (!code) {
      throw new SmsRequired(account.username, `${reason}，短信已发送但未输入验证码，可设置 TYYP_SMS=完整账号#短信码 后重跑`);
    }
    return this.loginBySms(account, code, e, depth + 1);
  }

  async loginBySms(account, smsCode, e, depth = 0) {
    let pre = null;
    if (smsCode && e.pendingSmsLogin && e.pendingSmsLogin.pre && Date.now() - Number(e.pendingSmsLogin.createdAt || 0) < 10 * 60 * 1000) {
      pre = e.pendingSmsLogin.pre;
      console.log(`[${mask(account.username)}] 使用上次短信登录参数提交短信验证码`);
    } else {
      return this.ensureSmsLoginStarted(account, e, '需要短信验证码', null, depth);
    }
    if (!validHeaderValue(pre.lt) && pre.cookies && pre.cookies.LT) pre.lt = pre.cookies.LT;
    pre.lt = sanitizeHeaderValue(pre.lt);
    if (!validHeaderValue(pre.lt)) return this.ensureSmsLoginStarted(account, e, '短信登录参数已失效', null, depth);

    const jar = new CookieJar(pre.cookies || {});
    const data = {
      appKey: LOGIN_APP_KEY,
      pageKey: 'normal',
      accountType: '02',
      userName: `{RSA}${rsaEncode(pre.jRsakey, account.username)}`,
      epd: `{RSA}${rsaEncode(pre.jRsakey, smsCode)}`,
      validateCode: '',
      smsValidateCode: '',
      captchaToken: pre.captchaToken,
      returnUrl: pre.returnUrl,
      mailSuffix: '',
      dynamicCheck: 'TRUE',
      clientType: LOGIN_CLIENT_TYPE,
      cb_SaveName: '1',
      isOauth2: 'false',
      state: '',
      paramId: pre.paramId
    };
    const headers = {
      'User-Agent': PC_UA,
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'Referer': `${BASE_AUTH}/unifyAccountLogin.do`,
      'X-Requested-With': 'XMLHttpRequest',
      'REQID': pre.reqId,
      'lt': pre.lt,
      'Cookie': `LT=${pre.lt}`,
      ...this.deviceHeaders(e.deviceId)
    };
    const loginRes = await httpRequest('POST', `${BASE_AUTH}/loginSubmit.do`, { body: data, headers, jar });
    const json = loginRes.json || {};
    const msg = String(json.msg || json.errorMsg || json.resultMsg || loginRes.text || '');
    if (!(json.toUrl && /登录成功|success/i.test(msg))) {
      if (/验证码已失效|重新获取|过期|51175|51176/i.test(msg) || [51175, 51176, -135].includes(Number(json.result))) {
        delete e.pendingSmsLogin;
        saveCache(this.cache);
        return this.ensureSmsLoginStarted(account, e, '短信验证码已失效，请重新获取', null, depth);
      }
      throw new Error(`短信登录失败：${msg.slice(0, 160) || compactJson(json, 160)}`);
    }

    await httpRequest('GET', json.toUrl, {
      headers: {
        'User-Agent': PC_UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        ...this.deviceHeaders(e.deviceId)
      },
      jar,
      follow: 5
    }).catch(err => console.log(`[${mask(account.username)}] 存储签到 Cookie 刷新失败：${err.message}`));
    e.storageCookies = jar.export();
    this.pinTrustedDevice(e, e.storageCookies);
    console.log(`[${mask(account.username)}] 已固定信任设备 deviceId=${e.deviceId.slice(0, 12)}...`);

    const sessionUrl = `${BASE_API}/getSessionForPC.action?redirectURL=${encodeURIComponent(json.toUrl)}&${PC_SUFFIX_PARAM}`;
    const sRes = await requestJson('GET', sessionUrl, {
      headers: {
        'User-Agent': PC_UA,
        'Accept': 'application/json;charset=UTF-8',
        ...this.deviceHeaders(e.deviceId)
      }
    });
    if (!sRes.sessionKey) throw new Error(`短信登录 getSessionForPC 未返回 sessionKey：${JSON.stringify(sRes).slice(0, 200)}`);
    console.log(`[${mask(account.username)}] 短信登录成功，sessionKey=${mask(sRes.sessionKey)}`);
    if (SMS_ENV) globalReports.push(`账号 ${mask(account.username)} 短信登录成功，请清空 TYYP_SMS 中该账号的验证码。`);
    return sRes;
  }

  async loginByPassword(account, code, e) {
    let pre = null;
    let captchaCode = code || '';
    if (code && e.pendingLogin && Date.now() - Number(e.pendingLogin.createdAt || 0) < 15 * 60 * 1000) {
      pre = e.pendingLogin;
      console.log(`[${mask(account.username)}] 使用上次挂起的登录参数提交验证码`);
    } else {
      pre = await this.getPrelogin(account, e);
      e.pendingLogin = pre;
      saveCache(this.cache);
    }
    if (!validHeaderValue(pre.lt) && pre.cookies && pre.cookies.LT) pre.lt = pre.cookies.LT;
    pre.lt = sanitizeHeaderValue(pre.lt);
    if (!validHeaderValue(pre.lt)) {
      pre = await this.getPrelogin(account, e);
      e.pendingLogin = pre;
      saveCache(this.cache);
    }

    if (!captchaCode) {
      const needCaptcha = await this.checkNeedCaptcha(account, pre, e);
      if (needCaptcha) {
        captchaCode = await this.solveCaptchaByOcr(account, pre, e, '登录前检测需要验证码');
        if (!captchaCode) await this.requireCaptcha(account, pre, e, '登录前检测需要验证码，OCR未成功');
      }
    }

    const jar = new CookieJar(pre.cookies || {});
    const data = {
      appKey: LOGIN_APP_KEY,
      accountType: '02',
      userName: `{RSA}${rsaEncode(pre.jRsakey, account.username)}`,
      password: `{RSA}${rsaEncode(pre.jRsakey, account.password)}`,
      validateCode: captchaCode || '',
      captchaToken: pre.captchaToken,
      returnUrl: pre.returnUrl,
      mailSuffix: '@189.cn',
      dynamicCheck: 'FALSE',
      clientType: LOGIN_CLIENT_TYPE,
      cb_SaveName: '1',
      isOauth2: 'false',
      state: '',
      paramId: pre.paramId
    };
    const headers = {
      'User-Agent': PC_UA,
      'Accept': 'application/json, text/javascript, */*; q=0.01',
      'Referer': `${BASE_AUTH}/unifyAccountLogin.do`,
      'X-Requested-With': 'XMLHttpRequest',
      'REQID': pre.reqId,
      'lt': pre.lt,
      'Cookie': `LT=${pre.lt}`,
      ...this.deviceHeaders(e.deviceId)
    };
    const loginRes = await httpRequest('POST', `${BASE_AUTH}/loginSubmit.do`, { body: data, headers, jar });
    const json = loginRes.json || {};
    const msg = String(json.msg || json.errorMsg || json.resultMsg || loginRes.text || '');
    if (!(json.toUrl && /登录成功|success/i.test(msg))) {
      if (/验证码|validate|captcha/i.test(msg) || String(json.result) === '-2' || String(json.result) === '2') {
        if (!captchaCode) {
          const ocrCode = await this.solveCaptchaByOcr(account, pre, e, msg || '需要验证码');
          if (ocrCode) return this.loginByPassword(account, ocrCode, e);
        }
        await this.requireCaptcha(account, pre, e, msg || '需要验证码');
      }
      if (/设备ID不存在|二次设备校验|设备锁|device/i.test(msg) || String(json.result) === '-133') {
        // 交互模式下这里会等待输入短信并直接完成登录，返回 loginInfo。
        return this.ensureSmsLoginStarted(account, e, msg || '设备ID不存在，需要短信验证', pre);
      }
      if (String(json.result) === '-134') {
        return this.ensureSmsLoginStarted(account, e, msg || '需要短信二次验证', pre);
      }
      throw new Error(`登录失败：${msg.slice(0, 160) || JSON.stringify(json).slice(0, 160)}`);
    }

    await httpRequest('GET', json.toUrl, {
      headers: {
        'User-Agent': PC_UA,
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        ...this.deviceHeaders(e.deviceId)
      },
      jar,
      follow: 5
    }).catch(err => console.log(`[${mask(account.username)}] 存储签到 Cookie 刷新失败：${err.message}`));
    e.storageCookies = jar.export();
    this.pinTrustedDevice(e, e.storageCookies);
    console.log(`[${mask(account.username)}] 已固定信任设备 deviceId=${e.deviceId.slice(0, 12)}...`);

    const sessionUrl = `${BASE_API}/getSessionForPC.action?redirectURL=${encodeURIComponent(json.toUrl)}&${PC_SUFFIX_PARAM}`;
    const sRes = await requestJson('GET', sessionUrl, {
      headers: {
        'User-Agent': PC_UA,
        'Accept': 'application/json;charset=UTF-8',
        ...this.deviceHeaders(e.deviceId)
      }
    });
    if (!sRes.sessionKey) throw new Error(`getSessionForPC 未返回 sessionKey：${JSON.stringify(sRes).slice(0, 200)}`);
    console.log(`[${mask(account.username)}] 登录成功，sessionKey=${mask(sRes.sessionKey)}`);
    if (code) globalReports.push(`账号 ${mask(account.username)} 验证码登录成功，请清空 TYYP_CAPTCHA 中该账号的验证码。`);
    return sRes;
  }
}

class TianyiGreenAccount {
  constructor(info, index, loginManager = null) {
    this.index = index;
    this.name = (info.source === 'TYYP' || info.source === 'HYBRID')
      ? (info.alias || mask(info.username || info.name) || `账号${index}`)
      : (info.name || info.username || `账号${index}`);
    this.username = info.username || '';
    this.password = info.password || '';
    this.sessionKey = info.sessionKey || '';
    this.sessionSecret = info.sessionSecret || '';
    this.source = info.source || '';
    this.sourceLabel = accountSourceLabel(this.source);
    this.loginManager = loginManager;
    this.score = null;
    this.summary = [];
  }

  log(msg) {
    console.log(`${nowText()} [${this.name}] ${sanitizeLogText(msg)}`);
  }

  section(title) {
    console.log(`\n${line(`${this.name}｜${title}`)}`);
  }

  addSummary(msg) {
    this.summary.push(`[${this.name}] ${msg}`);
  }

  commonParams(extra = {}) {
    return { sessionKey: this.sessionKey, activityId: ACTIVITY_ID, ...extra };
  }

  async ensureSession() {
    if (this.sessionKey && this.loginManager && this.username && this.password) {
      const valid = await this.loginManager.validateSession(this.sessionKey).catch(() => false);
      if (valid) return;
      this.log('TY_GREEN sessionKey 已失效，切换 TYYP 账号密码刷新登录态');
      this.sessionKey = '';
    }
    // 纯 session 账号也要先验活，避免 InvalidSessionKey 后继续空跑。
    if (this.sessionKey && !(this.username && this.password)) {
      if (!this.loginManager) {
        // 无 loginManager 时走一次轻量校验接口
        const probe = await get(`${BASE_M}/market/getGreenLevelList.action`, { sessionKey: this.sessionKey, activityId: ACTIVITY_ID }).catch(() => null);
        if (probe && ok(probe)) return;
        throw new Error('TY_GREEN sessionKey 已失效，请重新提取 sessionKey，或补 TYYP=账号#密码 做自动重登');
      }
      const valid = await this.loginManager.validateSession(this.sessionKey).catch(() => false);
      if (valid) return;
      throw new Error('TY_GREEN sessionKey 已失效，请重新提取 sessionKey，或补 TYYP=账号#密码 做自动重登');
    }
    if (this.sessionKey) return;
    if (!this.loginManager || !this.username || !this.password) throw new Error('没有 sessionKey，也没有账号密码');
    this.sessionKey = await this.loginManager.ensureSession({ username: this.username, password: this.password, name: this.name });
  }

  async signInfo() {
    return get(`${BASE_M}/market/signInNewInfo.action`, this.commonParams());
  }

  async signIn() {
    this.section('绿色体系签到');
    this.log(`  sessionKey=${mask(this.sessionKey)}`);
    const before = await this.signInfo().catch(e => ({ error: e.message }));
    if (before.error) this.log(`  签到状态读取失败：${before.error}`);
    else this.log(`  签到状态：day=${before.data}，status=${before.status}，result=${before.result}`);

    const res = await get(`${BASE_M}/market/signInNew.action`, this.commonParams()).catch(e => ({ error: e.message }));
    if (res.error) {
      this.log(`  绿色体系签到失败：${res.error}`);
      this.addSummary(`绿色体系签到失败：${res.error}`);
    } else if (ok(res) && res.result === true) {
      const rewardTexts = extractRewardTexts(res);
      const rewardText = rewardTexts.length ? `，奖励：${rewardTexts.join('，')}` : '，接口未返回明确奖励字段';
      this.log(`  绿色体系签到：成功/已签到${rewardText}`);
      this.addSummary(`绿色体系签到：成功/已签到${rewardText}`);
    } else {
      const rewardTexts = extractRewardTexts(res);
      const rewardText = rewardTexts.length ? `，奖励：${rewardTexts.join('，')}` : '';
      this.log(`  绿色体系签到返回${rewardText}：${compactJson(res)}`);
      this.addSummary(`绿色体系签到返回${rewardText}：${res.msg || compactJson(res, 80)}`);
    }

    const after = await this.signInfo().catch(() => null);
    if (after) this.log(`  签到后天数：${after.data}`);
  }

  storageHeaders(extra = {}) {
    return {
      'User-Agent': APP_UA,
      'Accept': 'application/json, text/plain, */*',
      'Referer': 'https://m.cloud.189.cn/zhuanti/2016/sign/index.jsp?albumBackupOpened=1',
      ...extra
    };
  }

  storageApiSignHeaders(url, operate, sessionKey, sessionSecret) {
    if (!sessionKey || !sessionSecret) return {};
    const date = getGmtTime();
    return {
      Date: date,
      SessionKey: sessionKey,
      Operate: operate,
      Signature: calculateHmacSign(sessionSecret, sessionKey, operate, url, date)
    };
  }

  async storageGet(url, params, jar, signInfo = null) {
    const signHeaders = signInfo
      ? this.storageApiSignHeaders(url, signInfo.operate || 'GET', signInfo.sessionKey, signInfo.sessionSecret)
      : {};
    return requestJson('GET', url, {
      params,
      headers: this.storageHeaders(signHeaders),
      jar
    });
  }

  async storageUserSign(jar, sessionKey, sessionSecret) {
    return this.storageGet(`${BASE_API}/mkt/userSign.action`, {
      rand: Date.now(),
      clientType: 'TELEANDROID',
      version: '11.1.0',
      model: 'SM-N9860'
    }, jar, { sessionKey, sessionSecret, operate: 'GET' });
  }

  async storageSizeInfo(sessionKey) {
    return requestJson('GET', `${BASE_CLOUD}/api/portal/getUserSizeInfo.action`, {
      params: { sessionKey },
      headers: this.storageHeaders({
        'Referer': 'https://cloud.189.cn/web/main/file/folder/-11'
      })
    });
  }

  async storageDrawPrize(jar, taskId, sessionKey) {
    return this.storageGet(`${BASE_M}/v2/drawPrizeMarketDetails.action`, {
      taskId,
      activityId: 'ACT_SIGNIN',
      sessionKey
    }, jar);
  }

  logStorageChallenge(e) {
    if (e && e.name === 'CaptchaRequired') {
      this.log(`  云盘存储签到需要图片验证码：${e.message}`);
      if (e.captchaViewFile) this.log(`  验证码查看页：${e.captchaViewFile}`);
      this.log('  处理方法：设置 TYYP_CAPTCHA=当前账号原文#验证码 后手动运行一次。');
      this.addSummary('云盘存储签到待图片验证码');
      return true;
    }
    if (e && e.name === 'SmsRequired') {
      this.log(`  云盘存储签到需要短信验证码：${e.message}`);
      this.log('  处理方法：收到短信后设置 TYYP_SMS=当前账号原文#短信验证码 后手动运行一次。');
      this.addSummary('云盘存储签到待短信验证码');
      return true;
    }
    return false;
  }

  async storageSignIn() {
    if (!ENABLE_STORAGE_SIGN) return;
    this.section('云盘存储签到');
    if ((!this.loginManager || !this.username || !this.password) && !this.sessionSecret) {
      this.log('  跳过：TY_GREEN sessionKey 模式缺少 sessionSecret，无法给云盘存储签到接口签名');
      this.log('  可用扫码登录助手输出的格式：备注#sessionKey#sessionSecret');
      this.addSummary('云盘存储签到：跳过（缺少 sessionSecret）');
      return;
    }

    let jar = null;
    if (this.loginManager && this.username && this.password) {
      try {
        jar = await this.loginManager.ensureStorageCookieJar({
          username: this.username,
          password: this.password,
          name: this.name
        });
      } catch (e) {
        if (this.logStorageChallenge(e)) return;
        this.log(`  Cookie 获取失败：${e.message}`);
        this.addSummary(`云盘存储签到失败：${e.message}`);
        return;
      }
    }

    const cacheEntry = this.loginManager && this.username ? this.loginManager.entry(this.username) : {};
    const apiSessionKey = cacheEntry.sessionKey || this.sessionKey;
    const apiSessionSecret = cacheEntry.sessionSecret || this.sessionSecret || '';
    if (!apiSessionKey || !apiSessionSecret) {
      this.log('  存储签到失败：缺少 sessionKey/sessionSecret，无法给老云盘接口签名');
      this.addSummary('云盘存储签到失败：缺少 sessionKey/sessionSecret');
      return;
    }

    const beforeSize = await this.storageSizeInfo(apiSessionKey).catch(() => null);
    const res = await this.storageUserSign(jar, apiSessionKey, apiSessionSecret).catch(e => ({ error: e.message }));
    if (res.error) {
      this.log(`  存储签到失败：${res.error}`);
      this.addSummary(`云盘存储签到失败：${res.error}`);
      return;
    }
    const bonus = storageBonusText(res);
    const signText = bonus ? sanitizeLogText(bonus) : `接口返回：${sanitizeLogText(compactJson(res, 120))}`;
    this.log(`  存储签到：${signText}`);
    this.addSummary(`云盘存储签到：${signText}`);

    if (ENABLE_STORAGE_LOTTERY) {
      const lotteryTasks = [
        ['TASK_SIGNIN', '普通抽奖'],
        ['TASK_SIGNIN_PHOTOS', '相册抽奖']
      ];
      const lotteryLines = [];
      for (const [taskId, label] of lotteryTasks) {
        const r = await this.storageDrawPrize(jar, taskId, apiSessionKey).catch(e => ({ error: e.message }));
        if (r.error) lotteryLines.push(`${label}：失败 ${r.error}`);
        else lotteryLines.push(`${label}：${storageLotteryText(r)}`);
        await sleep(800 + randInt(0, 500));
      }
      this.log(`  存储抽奖：${lotteryLines.join('；')}`);
    }

    const afterSize = beforeSize ? await this.storageSizeInfo(apiSessionKey).catch(() => null) : null;
    const deltaText = capacityDeltaText(beforeSize, afterSize);
    if (deltaText) this.log(`  容量变化：${deltaText}`);
  }

  async getTaskList(taskType) {
    return get(`${BASE_M}/market/getGreenTaskList.action`, this.commonParams({
      random: Math.random(),
      taskType
    }));
  }

  shouldDoTask(task, taskType) {
    return !this.skipReason(task, taskType);
  }

  skipReason(task, taskType) {
    const taskId = task.taskId;
    const taskName = String(task.taskName || '');
    if (!taskId) return '缺少 taskId';
    if (task.status === true) return '已完成';
    if (DIRECT_TASKS.has(taskId)) return '';
    if (isForceTask(task)) return '';
    if (EXCLUDE_TASKS.has(taskId) || PAID_TASK_NAME_RE.test(taskName)) return '订购/付费任务未在安全直连白名单，跳过';
    if (taskType === 5) return '';
    if (task.isDraw === true || task.isDraw === 1) return '';
    if (CLIENT_TASKS.has(taskId)) return TRY_ALL ? '' : '客户端行为任务，默认不盲打接口';
    if (TRY_ALL) return '';
    return '未验证接口任务，脚本开头改为 TRY_ALL: true, 可尝试';
  }

  async doGreenTask(taskId) {
    return postForm(`${BASE_M}/market/doGreenTask.action`, this.commonParams({ taskId }));
  }

  async collectGreenTaskStats() {
    const stats = {
      total: 0,
      completed: 0,
      pending: 0,
      failedTypes: [],
      pendingLines: []
    };
    for (const taskType of TASK_TYPES) {
      const res = await this.getTaskList(taskType).catch(e => ({ error: e.message }));
      if (res.error) {
        stats.failedTypes.push(`${taskTypeLabel(taskType)}：${res.error}`);
        continue;
      }
      if (!ok(res)) {
        stats.failedTypes.push(`${taskTypeLabel(taskType)}：${compactJson(res, 120)}`);
        continue;
      }
      const tasks = Array.isArray(res.data) ? res.data : [];
      for (const task of tasks) {
        stats.total++;
        const doneTimes = Number(task.doneTimes || 0);
        const taskTimes = Number(task.taskTimes || 1);
        const isDone = task.status === true || doneTimes >= taskTimes;
        if (isDone) {
          stats.completed++;
        } else {
          stats.pending++;
          stats.pendingLines.push(`${task.taskName || task.taskId} ${doneTimes}/${taskTimes}`);
        }
      }
    }
    return stats;
  }

  async runGreenTasks() {
    this.section(`绿色任务 | TRY_ALL=${TRY_ALL ? '1' : '0'}`);
    let doneCount = 0;
    let failedCount = 0;
    let totalTasks = 0;
    let completedBefore = 0;
    let pendingTasks = 0;
    let completableTasks = 0;
    let completableTimes = 0;
    let skippedPending = 0;
    const typeLines = [];
    const skipReasons = {};
    const pendingDetailLines = [];
    const executedLines = [];
    const failedFetchLines = [];
    for (const taskType of TASK_TYPES) {
      const res = await this.getTaskList(taskType).catch(e => ({ error: e.message }));
      if (res.error) {
        failedFetchLines.push(`${taskTypeLabel(taskType)} 获取失败：${res.error}`);
        continue;
      }
      if (!ok(res)) {
        failedFetchLines.push(`${taskTypeLabel(taskType)} 获取异常：${compactJson(res)}`);
        continue;
      }
      const tasks = Array.isArray(res.data) ? res.data : [];
      totalTasks += tasks.length;
      let typeCompleted = 0;
      let typePending = 0;
      let typeCompletable = 0;
      let typeCompletableTimes = 0;
      let typeSkippedPending = 0;
      for (const task of tasks) {
        if (task.status === true) {
          typeCompleted++;
          continue;
        }
        typePending++;
        const remainRaw = Math.max(0, Number(task.taskTimes || 1) - Number(task.doneTimes || 0));
        if (this.shouldDoTask(task, taskType)) {
          typeCompletable++;
          typeCompletableTimes += remainRaw || 1;
        } else {
          typeSkippedPending++;
        }
      }
      completedBefore += typeCompleted;
      pendingTasks += typePending;
      completableTasks += typeCompletable;
      completableTimes += typeCompletableTimes;
      skippedPending += typeSkippedPending;
      typeLines.push(`📊 ${taskTypeLabel(taskType)}：总 ${tasks.length}｜已完成 ${typeCompleted}｜待处理 ${typePending}｜可执行 ${typeCompletable} 个${typeCompletableTimes ? ` / ${typeCompletableTimes} 次` : ''}`);
      for (const task of tasks) {
        const remainRaw = Number(task.taskTimes || 1) - Number(task.doneTimes || 0);
        const remain = Math.max(1, Math.min(taskMaxDo(task), remainRaw || 1));
        const statusText = task.status ? '已完成' : `未完成 ${task.doneTimes || 0}/${task.taskTimes || 1}`;
        const reason = this.skipReason(task, taskType);
        if (!task.status && LOG_PENDING_TASKS) {
          const taskNameForLog = task.taskName || task.taskId || '未知任务';
          const actionText = reason ? reason : `脚本将尝试 ${remain} 次`;
          pendingDetailLines.push(`${taskTypeLabel(taskType)}：${taskNameForLog}（${statusText}，${actionText}）`);
        }
        if (reason) {
          if (reason !== '已完成' || LOG_COMPLETED_TASKS) {
            const key = reason;
            if (!skipReasons[key]) skipReasons[key] = [];
            skipReasons[key].push(`${task.taskName || task.taskId}（${statusText}）`);
          }
          continue;
        }
        const taskName = task.taskName || task.taskId;
        let taskSuccessCount = 0;
        let taskFailCount = 0;
        for (let i = 0; i < remain; i++) {
          const r = await this.doGreenTask(task.taskId).catch(e => ({ error: e.message }));
          if (r.error) {
            this.log(`  第${i + 1}次失败：${r.error}`);
            failedCount++;
            taskFailCount++;
            break;
          }
          if (ok(r) && r.data === true) {
            if (LOG_EACH_TASK_ATTEMPT) this.log(`  第${i + 1}次：成功`);
            doneCount++;
            taskSuccessCount++;
          } else {
            this.log(`  第${i + 1}次返回：${compactJson(r)}`);
            if (!ok(r)) break;
          }
          await sleep(800 + randInt(0, 500));
        }
        if (!LOG_EACH_TASK_ATTEMPT && taskSuccessCount > 0) {
          executedLines.push(`${taskName}：成功${taskSuccessCount}/${remain}次${taskFailCount ? `，失败${taskFailCount}次` : ''}`);
        } else if (taskSuccessCount || taskFailCount) {
          executedLines.push(`${taskName}：成功${taskSuccessCount}/${remain}次${taskFailCount ? `，失败${taskFailCount}次` : ''}`);
        }
      }
    }
    for (const line of typeLines) this.log(`  ${line}`);
    for (const line of failedFetchLines) this.log(`  ⚠️ ${line}`);
    if (executedLines.length) {
      this.log(`  ✅ 本次执行：${executedLines.join('；')}`);
    }
    const skipSummary = Object.entries(skipReasons)
      .map(([reason, items]) => `${reason}：${items.length}个`)
      .join('；');
    if (skipSummary) this.log(`  ⏭️ 跳过摘要：${skipSummary}`);
    if (pendingDetailLines.length) {
      const shown = pendingDetailLines.slice(0, LOG_PENDING_TASK_LIMIT);
      this.log('  📌 待处理任务：');
      for (const line of shown) this.log(`    - ${line}`);
      if (pendingDetailLines.length > shown.length) this.log(`    - 还有 ${pendingDetailLines.length - shown.length} 个未显示`);
    }
    const beforeSummary = `执行前汇总：总 ${totalTasks} 个，已完成 ${completedBefore} 个，未完成 ${pendingTasks} 个，可执行 ${completableTasks} 个 / ${completableTimes} 次，本次成功 ${doneCount} 次${failedCount ? `，失败 ${failedCount} 次` : ''}`;
    this.log(`  🧾 ${beforeSummary}`);

    const finalStats = await this.collectGreenTaskStats().catch(e => ({ error: e.message }));
    if (finalStats.error) {
      this.log(`  ⚠️ 最终复核失败：${finalStats.error}`);
      this.addSummary(`绿色任务：本次成功 ${doneCount} 次，最终复核失败：${finalStats.error}`);
    } else {
      const finalSummary = `最终复核：已完成 ${finalStats.completed}/${finalStats.total}，未完成 ${finalStats.pending}`;
      this.log(`  🎯 ${finalSummary}`);
      if (finalStats.failedTypes.length) this.log(`  ⚠️ 复核异常：${finalStats.failedTypes.join('；')}`);
      if (finalStats.pendingLines.length) {
        const shown = finalStats.pendingLines.slice(0, LOG_PENDING_TASK_LIMIT);
        this.log(`  🔎 复核未完成：${shown.join('；')}${finalStats.pendingLines.length > shown.length ? `；另有 ${finalStats.pendingLines.length - shown.length} 个` : ''}`);
      }
      this.addSummary(`绿色任务${finalSummary.replace('最终复核：', '：')}，本次成功 ${doneCount} 次${failedCount ? `，失败 ${failedCount} 次` : ''}`);
    }
  }

  async getGreenLevelList() {
    return get(`${BASE_M}/market/getGreenLevelList.action`, this.commonParams());
  }

  async getGreenLevelRight(levelNo) {
    return get(`${BASE_M}/market/getGreenLevelRight.action`, this.commonParams({ levelNo }));
  }

  async drawGreenRight(prizeId, greenLevel) {
    return postForm(`${BASE_M}/market/drawGreenRight.action`, this.commonParams({ prizeId, greenLevel }));
  }

  async claimPrivileges() {
    this.section('绿色等级权益');
    const res = await this.getGreenLevelList().catch(e => ({ error: e.message }));
    if (res.error) {
      this.log(`  等级信息获取失败：${res.error}`);
      this.addSummary(`等级信息获取失败：${res.error}`);
      return;
    }
    if (!ok(res)) {
      this.log(`  等级信息异常：${JSON.stringify(res)}`);
      this.addSummary(`等级信息异常：${JSON.stringify(res).slice(0, 80)}`);
      return;
    }

    const data = res.data || {};
    this.score = Number(data.userScore || 0);
    const levels = Array.isArray(data.greenLevelList) ? data.greenLevelList : [];
    this.log(`  当前绿色分：${this.score}`);
    let claimed = 0;
    const levelLines = [];
    const claimedNames = [];

    for (const lv of levels) {
      const levelScore = Number(lv.levelScore || 0);
      const levelNo = lv.levelNo;
      if (!levelNo || this.score < levelScore) continue;

      const rightsRes = await this.getGreenLevelRight(levelNo).catch(e => ({ error: e.message }));
      if (rightsRes.error) {
        this.log(`  ${levelNo} ${lv.levelName || ''}：权益列表失败：${rightsRes.error}`);
        continue;
      }
      if (!ok(rightsRes)) {
        this.log(`  ${levelNo} ${lv.levelName || ''}：权益列表异常：${JSON.stringify(rightsRes)}`);
        continue;
      }
      const rights = Array.isArray(rightsRes.data) ? rightsRes.data : [];
      let already = 0;
      let noRemain = 0;
      let levelClaimed = 0;
      for (const right of rights) {
        const prizeId = right.prizeId;
        const rightName = String(right.rightName || prizeId || '').replace(/\$/g, ' ').replace(/\s+/g, ' ').trim();
        if (!prizeId) continue;
        if (right.drawState === true) {
          already++;
          continue;
        }
        if (right.canDraws !== undefined && Number(right.canDraws) <= 0) {
          noRemain++;
          continue;
        }
        const r = await this.drawGreenRight(prizeId, levelNo).catch(e => ({ error: e.message }));
        if (r.error) this.log(`  领取失败：${rightName}，${r.error}`);
        else if (ok(r) && r.data) {
          claimedNames.push(rightName);
          claimed++;
          levelClaimed++;
        } else this.log(`  领取返回：${rightName}，${JSON.stringify(r)}`);
        await sleep(800 + randInt(0, 500));
      }
      levelLines.push(`${levelNo} ${lv.levelName || ''}：权益 ${rights.length} 个｜已领 ${already} 个｜本次新领 ${levelClaimed} 个${noRemain ? `｜无剩余 ${noRemain} 个` : ''}`);
    }
    for (const line of levelLines) this.log(`  ${line}`);
    if (claimedNames.length) this.log(`  本次新领：${claimedNames.join('；')}`);
    else this.log('  本次无新权益可领取');
    this.addSummary(`当前绿色分 ${this.score}，新领取权益 ${claimed} 个`);
  }

  async run() {
    this.log(`开始执行，来源=${this.sourceLabel}`);
    await this.ensureSession();
    await this.signIn();
    await sleep(500);
    await this.storageSignIn();
    await sleep(500);
    await this.runGreenTasks();
    await sleep(500);
    await this.claimPrivileges();
    await this.showCapacity();
    this.log('执行结束');
    globalReports.push(...this.summary);
  }

  async showCapacity() {
    this.section('云盘容量');
    try {
      const cacheEntry = this.loginManager && this.username ? this.loginManager.entry(this.username) : {};
      const sid = cacheEntry.sessionKey || this.sessionKey;
      const scookies = cacheEntry.storageCookies || {};
      const jar = await this.loginManager.ensureStorageCookieJar({
        username: this.username,
        password: this.password,
        name: this.name
      }).catch(() => null);
      const cookies = jar ? jar.export() : scookies;
      const cookieStr = Object.entries(cookies).map(([k, v]) => k + '=' + v).join('; ');

      const resp = await httpRequest('GET', `${BASE_CLOUD}/api/portal/getUserSizeInfo.action`, {
        params: { sessionKey: sid },
        headers: { ...this.storageHeaders({ 'Cookie': cookieStr, 'Accept': 'application/xml' }) }
      }).catch(() => null);

      const xml = resp ? resp.text : '';
      if (!xml || !xml.includes('capacityInfoVO')) { this.log('  查询容量失败'); return; }

      const parseXml = (x, tag) => { const re = new RegExp('<' + tag + '>([^<]*)</' + tag + '>', 'i'); const m = x.match(re); return m ? m[1] : null; };
      const fmtB = (b) => {
        if (b >= 1099511627776) return (b / 1099511627776).toFixed(2) + ' TB';
        if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
        if (b >= 1048576) return (b / 1048576).toFixed(2) + ' MB';
        if (b >= 1024) return (b / 1024).toFixed(1) + ' KB';
        return b + ' B';
      };

      const totalSize = Number(parseXml(xml, 'totalSize') || 0);
      const cloudUsed = Number(/<usedSize>([^<]*)<\/usedSize>/.exec(xml)?.[1] || 0);
      const famMatch = xml.match(/<familyCapacityInfo>([\s\S]*?)<\/familyCapacityInfo>/);
      const famTotal = famMatch ? Number(parseXml(famMatch[1], 'totalSize') || 0) : 0;
      const famUsed = famMatch ? Number(parseXml(famMatch[1], 'usedSize') || 0) : 0;
      const cloudTotal = totalSize - famTotal;
      const cloudPct = cloudTotal > 0 ? (cloudUsed / cloudTotal * 100).toFixed(1) : '0';

      this.log(`  云盘：${fmtB(cloudTotal)}｜已用 ${fmtB(cloudUsed)} (${cloudPct}%)｜剩余 ${fmtB(cloudTotal - cloudUsed)}`);
      if (famTotal > 0) this.log(`  家庭：${fmtB(famTotal)}｜已用 ${fmtB(famUsed)}｜剩余 ${fmtB(famTotal - famUsed)}`);
      this.log(`  合计：${fmtB(totalSize)}`);
    } catch (e) {
      this.log(`  容量查询异常：${e.message}`);
    }
  }
}

function findNotifyModule() {
  const names = [
    './sendNotify',
    '../sendNotify',
    path.join(process.cwd(), 'sendNotify'),
    '/ql/scripts/sendNotify',
    '/ql/data/scripts/sendNotify'
  ];
  for (const n of names) {
    try { return require(n); } catch (_) {}
  }
  return null;
}

async function sendNotify(title, message) {
  if (!ENABLE_NOTIFY || !message) return;
  // 兼容青龙里常见的 WXPUSHER_UID 单数变量名。
  if (!process.env.WXPUSHER_UIDS && process.env.WXPUSHER_UID) {
    process.env.WXPUSHER_UIDS = process.env.WXPUSHER_UID;
  }
  const notify = findNotifyModule();
  if (!notify || typeof notify.sendNotify !== 'function') {
    console.log('未找到青龙 sendNotify，仅输出日志。');
    return;
  }
  try {
    await notify.sendNotify(title, message);
    console.log('通知已发送。');
  } catch (e) {
    console.log(`通知发送失败：${e.message}`);
  }
}

async function main() {
  const sessionAccounts = parseSessionAccounts();
  const passwordAccounts = parsePasswordAccounts();
  const captchaMap = parseCaptchaMap();
  const smsMap = parseSmsMap();
  const cache = loadCache();
  const loginManager = new TianyiLoginManager(cache, captchaMap, smsMap);
  const passwordMap = new Map(passwordAccounts.map(x => [x.username, x]));
  const usedPasswordAccounts = new Set();
  const mergedAccounts = [];
  for (const s of sessionAccounts) {
    const p = passwordMap.get(s.name);
    if (p) {
      mergedAccounts.push({
        ...s,
        username: p.username,
        password: p.password,
        alias: mask(p.username),
        source: 'HYBRID'
      });
      usedPasswordAccounts.add(p.username);
    } else {
      mergedAccounts.push(s);
    }
  }
  for (const p of passwordAccounts) {
    if (!usedPasswordAccounts.has(p.username)) mergedAccounts.push(p);
  }
  const accounts = mergedAccounts.map((x, i) => new TianyiGreenAccount(x, i + 1, (x.source === 'TYYP' || x.source === 'HYBRID') ? loginManager : null));

  console.log(`\n${line('天翼云盘绿色任务')}`);
  console.log(`🚀 开始时间：${new Date().toLocaleString('zh-CN', { hour12: false })}`);
  console.log(`👥 账号配置：TY_GREEN ${sessionAccounts.length} 个｜TYYP ${passwordAccounts.length} 个｜本次执行 ${accounts.length} 个`);
  console.log(`🧩 运行配置：taskTypes=${TASK_TYPES.join(',')}｜TRY_ALL=${TRY_ALL ? '1' : '0'}｜MAX_DO=${MAX_DO_PER_TASK}｜通知=${ENABLE_NOTIFY ? '开启' : '关闭'}`);
  console.log(`💾 缓存文件：${CACHE_FILE}`);
  console.log(`⏱️ 账号间隔：${INTERVAL_MIN}-${INTERVAL_MAX}s`);

  if (!accounts.length) {
    console.log('未找到环境变量。sessionKey 格式：TY_GREEN=备注#sessionKey；账号密码格式：tyyp_account=账号;密码，多账号用 # 或换行。');
    return;
  }

  for (let i = 0; i < accounts.length; i++) {
    const account = accounts[i];
    console.log(`\n${line(`账号 ${i + 1}/${accounts.length}｜${account.name}｜${account.sourceLabel}`)}`);
    try {
      await account.run();
    } catch (e) {
      if (e && e.name === 'CaptchaRequired') {
        const msg = [
          `【需人工处理】账号 ${mask(e.account)} 触发图形验证码`,
          `原因：${e.message}`,
          e.captchaFile ? `验证码图片：${e.captchaFile}` : '',
          e.captchaViewFile ? `验证码查看页：${e.captchaViewFile}` : '',
          e.captchaUrl ? `验证码链接：${e.captchaUrl}` : '',
          '操作：把 4 位验证码发给助手，或在青龙设置 TYYP_CAPTCHA=完整账号#验证码 后重跑。',
          '示例：TYYP_CAPTCHA=185xxxxxxxx#ab12'
        ].filter(Boolean).join('\n');
        console.log(msg);
        globalReports.push(msg);
      } else if (e && e.name === 'SmsRequired') {
        const msg = [
          `【需人工处理】账号 ${mask(e.account)} 需要短信验证码`,
          `原因：${e.message}`,
          '操作：收到短信后把 6 位验证码发给助手，或在青龙设置 TYYP_SMS=完整账号#短信码 后重跑。',
          '示例：TYYP_SMS=185xxxxxxxx#123456'
        ].join('\n');
        console.log(msg);
        globalReports.push(msg);
      } else if (e && e.name === 'DeviceVerifyRequired') {
        const msg = [
          `账号 ${mask(e.account)} 触发设备二次校验：${e.message}`,
          '这种不是普通图片验证码，TYYP_CAPTCHA 通常不能直接解决。',
          '处理方法一：在天翼账号网页/APP 手动完成一次设备校验，或关闭设备锁，然后重新运行脚本。',
          '处理方法二：在已登录的模拟器/应用宝里登录成功后，重新提取 TY_GREEN=sessionKey，青龙继续用 sessionKey 模式。'
        ].join('\n');
        console.log(msg);
        globalReports.push(msg);
      } else {
        const msg = `[${account.name}] 异常：${e && e.stack || e}`;
        console.log(msg);
        globalReports.push(`[${account.name}] 异常：${e && e.message || e}`);
      }
    }
    if (i < accounts.length - 1) {
      const wait = randInt(INTERVAL_MIN, INTERVAL_MAX);
      if (wait > 0) {
        console.log(`\n${line(`等待 ${wait}s 后继续`)}`);
        await sleep(wait * 1000);
      } else {
        await sleep(1200);
      }
    }
  }

  if (globalReports.length) {
    const msg = globalReports.join('\n');
    console.log(`\n${line('执行汇总')}\n${msg}`);
    await sendNotify('天翼云盘绿色任务', msg);
  }
}

main().catch(e => console.log(e && e.stack || e));

}

// ---------- 非 Node 环境：原门户登录签到精简版 ----------
function runLegacySignScript() {
const $ = new Env('天翼云盘');
$.is_debug = getEnv('tyyp_debug', 'is_debug') || 'false';  // 调试模式(boxjs 开关 tyyp_debug)
$.Messages = [];

// ---- 业务常量 (照 py 源码逐一搬运) ----
const APP_NAME = '天翼云盘';
const ACCOUNT_KEY = 'tyyp_account';
const CACHE_KEY = 'tyyp_cache';   // 缓存键: 存 {账号:{jar,expireTime,updateTime}}
const CACHE_TTL = 6 * 3600 * 1000;

const LOGIN_ENTRY = 'https://m.cloud.189.cn/udb/udb_login.jsp?pageId=1&pageKey=default&clientType=wap&redirectURL=https://m.cloud.189.cn/zhuanti/2021/shakeLottery/index.html';
const UA_PAGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:74.0) Gecko/20100101 Firefox/76.0';
const UA_ECLOUD = 'Mozilla/5.0 (Linux; Android 5.1.1; SM-G930K Build/NRD90M; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/74.0.3729.136 Mobile Safari/537.36 Ecloud/8.6.3';
const UA_PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const SIGN_REFERER = 'https://m.cloud.189.cn/zhuanti/2016/sign/index.jsp?albumBackupOpened=1';

// 主函数
async function main() {
    const accounts = parseAccounts(getEnv(ACCOUNT_KEY));
    if (!accounts.length) throw new Error(`未配置账号：请在 boxjs「${APP_NAME}」填写 ${ACCOUNT_KEY}（账号;密码，多账号以 # 或换行分隔）❌`);

    let ok = 0, fail = 0;
    for (let i = 0; i < accounts.length; i++) {
        const acc = accounts[i];
        $.log(`\n----- 账号 [${i + 1}/${accounts.length}] ${mask(acc.username)} 开始执行 -----\n`);
        $.messages = [];
        try {
            await runAccount(acc);
            ok++;
        } catch (e) {
            fail++;
            $.log(`❌ ${e.message || e}`);
            $.messages.push(`❌ ${e.message || e}`);
        }
        $.messages.splice(0, 0, `🔹 账号${i + 1} [${mask(acc.username)}]`);
        $.Messages = $.Messages.concat($.messages);
        if (i < accounts.length - 1) await $.wait(2000);
    }
    $.Messages.push(`\n📊 ${APP_NAME}: 成功 ${ok} / 失败 ${fail}`);
    $.log(`\n----- 所有账号执行完成 -----\n`);
}

// 单账号: 登录 + 签到 + 空间信息
async function runAccount(acc) {
    await $.wait(1000 * (2 + Math.floor(Math.random() * 4)));  // 启动随机延迟
    let sess = await loginWithCache(acc);
    let sign = await doSign(sess);
    // 签到通道把 sessionKey 绑到登录时的出口 IP，运营商换 IP 后旧会话就签不了(判活接口查不出这个)
    if (sign.retry) {
        $.log('♻️ 会话出口 IP 已变，作废缓存重新登录');
        sess = await loginWithCache(acc, true);
        sign = await doSign(sess);
    }
    const jar = sess.jar;
    $.log(sign.line);
    $.messages.push(sign.line);

    await $.wait(2000);
    const grow = await queryGrow(jar);
    if (grow && grow.res_code === 0) {
        const list = (grow.growList || []).slice(0, 3);
        $.log(list.length ? `📈 最近空间增长:\n${list.map((g, i) => `  ${i + 1}. ${g.taskName || '未知任务'} +${g.changeValue || 0}MB  ${$.time('yyyy-MM-dd HH:mm', g.changeTime)}`).join('\n')}` : '📈 暂无空间增长记录');
    } else {
        $.log(`📈 增长记录获取失败: ${grow && grow.res_message || '无响应'}`);
    }

    await $.wait(2000);
    const space = await getSpaceInfo(jar);
    if (space) {
        $.log(space.log);
        $.messages.push(space.line);
    } else {
        $.log('💾 空间信息获取失败');
    }
}

// ---------- 登录链路 ----------

// 优先复用缓存会话。判活直接用签到要用的 getUserBriefInfo(顺带把 sessionKey 取回来)，
// force=true 则跳过缓存——出口 IP 变了旧会话过不了签名的 IP 绑定
async function loginWithCache(acc, force = false) {
    const cache = $.getjson(CACHE_KEY, {}) || {};
    const item = cache[acc.username];
    if (!force && item && item.jar && Date.now() < (item.expireTime || 0)) {
        try {
            const sessionKey = await getSessionKey(item.jar);
            $.log(`✅ 命中缓存会话(剩余 ${Math.round(((item.expireTime || 0) - Date.now()) / 60000)} 分钟)，跳过登录`);
            return { jar: item.jar, sessionKey };
        } catch (e) {
            $.log(`⚠️ 缓存会话已失效(${e.message || e})，重新登录`);
        }
    }

    let sess = null, lastErr = null;
    for (let attempt = 1; attempt <= 2 && !sess; attempt++) {
        try {
            sess = await loginFlow(acc);
        } catch (e) {
            lastErr = e;
            if (attempt < 2) {
                $.log(`登录失败(${e.message || e})，3 秒后重试`);
                await $.wait(3000);
            }
        }
    }
    if (!sess) throw lastErr || new Error('登录失败');

    cache[acc.username] = { jar: sess.jar, sessionKey: sess.sessionKey, expireTime: Date.now() + CACHE_TTL, updateTime: new Date().toISOString() };
    $.setdata($.toStr(cache), CACHE_KEY);
    return sess;
}

// udb_login.jsp → SSO(302 下发 LT/STK) → 登录页(encryptConf 取公钥/pre) → appConf → loginSubmit → toUrl
async function loginFlow(acc) {
    const jar = {};

    // ① 入口页正文里的第一条 URL 即 SSO 跳转地址
    const entry = await getPage(LOGIN_ENTRY, jar);
    const sso = /https?:\/\/[^\s'"<>]+/.exec(entry.body || '');
    if (!sso) throw new Error('登录入口页未返回跳转地址');

    // ② SSO 落在 index.html；页面若有 j-tab-login-link 用它的 href，否则按新版规则换成 login.html
    const page = await getPage(sso[0], jar, { referer: LOGIN_ENTRY });
    const tab = /<a id="j-tab-login-link"[^>]*href="([^"]+)"/.exec(page.body || '');
    const formUrl = tab ? joinUrl(page.url, tab[1]) : (/index\.html/.test(page.url) ? page.url.replace('index.html', 'login.html') : '');
    if (!formUrl) throw new Error('未找到登录表单页');

    // ③ 登录页 + 加密配置：新版页面已无 j_rsaKey，公钥(pre 前缀)由 encryptConf.do 动态下发
    const form = await getPage(formUrl, jar, { referer: page.url });
    const query = (form.url.split('?')[1] || '');
    const encRaw = await Request({
        url: 'https://open.e.189.cn/api/logbox/config/encryptConf.do',
        method: 'post', body: 'appId=cloud',
        headers: { 'user-agent': UA_PAGE, 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', referer: form.url, Cookie: cookieHeader(jar) },
        _timeout: 25000,
    });
    const enc = encRaw && typeof encRaw === 'object' ? encRaw : $.toObj(encRaw, null);
    let rsaKey = enc && enc.data && enc.data.pubKey;
    const rsaPre = (enc && enc.data && enc.data.pre) || '{RSA}';
    if (!rsaKey) {
        // 旧版表单页兜底（2026-10 前的隐藏域），仅在新接口无响应时尝试
        rsaKey = (/id="j_rsaKey"[^>]*value="([^"]+)"/.exec(form.body || '') || [])[1];
        if (!rsaKey) throw new Error(`登录页未返回 RSA 公钥(j_rsaKey/encryptConf 均为空): ${enc && enc.msg || '无响应'}`);
    }

    // ④ appConf.do: lt / returnUrl / paramId / reqId
    const conf = await Request({
        url: `https://open.e.189.cn/api/logbox/oauth2/wap/appConf.do?${query}`,
        method: 'post', body: '',
        headers: { 'user-agent': UA_PAGE, 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', referer: form.url, Cookie: cookieHeader(jar) },
        _timeout: 25000,
    });
    if (!conf || String(conf.result) !== '0') throw new Error(`登录配置获取失败: ${conf && conf.msg || '无响应'}`);
    const d = conf.data || {};
    if (!d.lt || !d.returnUrl || !d.paramId || !d.reqId) throw new Error('登录表单参数不完整(lt/returnUrl/paramId/reqId)');

    // ⑤ 提交登录（字段对齐 2026-10 新版 login.html：布尔值用小写 true/false，附 dynamicCheck）
    const resp = await Request({
        url: 'https://open.e.189.cn/api/logbox/oauth2/loginSubmit.do',
        method: 'post',
        body: formEncode({
            apptype: 'wap',
            appKey: 'cloud',
            accountType: d.accountType || '01',
            dynamicCheck: 'false',
            userName: rsaField(rsaKey, acc.username, rsaPre),
            epd: rsaField(rsaKey, acc.password, rsaPre),
            validateCode: '',
            captchaToken: '',
            version: 'v2.0',
            returnUrl: d.returnUrl,
            isConfigurable: 'true',
            isOauth2: String(d.isOauth2) === 'false' ? 'false' : 'true',
            state: d.state || '',
            paramId: d.paramId,
            lt: d.lt,
            REQID: d.reqId,
        }),
        headers: { 'user-agent': UA_PAGE, 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8', referer: 'https://open.e.189.cn/', lt: d.lt, Cookie: cookieHeader(jar) },
        _respType: 'all', _timeout: 25000,
    });
    const text = (resp && resp.body) || '';
    let login = typeof text === 'object' ? text : ($.toObj(text, null));
    if (!login) $.log(`⚠️ 登录响应非 JSON: ${String(text).slice(0, 200)}`);
    if (!resp || resp.statusCode >= 400) throw new Error(`登录提交异常: HTTP ${resp && resp.statusCode}`);
    if (!login || String(login.result) !== '0') throw new Error(`登录失败: ${login && login.msg || String(text).slice(0, 120)}`);
    takeCookies(jar, resp.headers);

    // ⑥ 回跳落地页，网盘会话 cookie 在这条链上落进 jar
    if (login.toUrl) await getPage(login.toUrl, jar, { referer: 'https://open.e.189.cn/', lt: d.lt });
    if (!Object.keys(jar).length) throw new Error('登录后未取得任何 Cookie，会话无法建立');
    if (!jar.LT) $.log('⚠️ 未取得 LT/STK：当前环境可能自动跟随了重定向，若接口全回未登录请改用 Loon/Surge/Quantumult X');
    $.log(`✅ 登录成功，会话 Cookie: ${Object.keys(jar).join(',')}`);

    // 判活交给签到要用的业务接口：换不到 sessionKey 就是会话没成立，抛给外层重试登录
    return { jar, sessionKey: await getSessionKey(jar) };
}

// ---------- 业务接口 ----------

// 门户 cookie 换签到用的 sessionKey（getUserBriefInfo 是纯 cookie 通道，不需要 App 签名）
async function getSessionKey(jar) {
    const resp = await Request({ url: 'https://cloud.189.cn/v2/getUserBriefInfo.action', headers: withCookie(jar, { accept: '*/*', 'user-agent': UA_PC, referer: 'https://cloud.189.cn/web/main/' }), _timeout: 25000 });
    if (!resp || typeof resp !== 'object') throw new Error('换取 sessionKey 无响应');
    if (resp.res_code !== 0 || !resp.sessionKey) throw new Error(`换取 sessionKey 失败: ${resp.res_message || resp.errorCode || '响应里没有 sessionKey'}`);
    return String(resp.sessionKey);
}

// 签到走 cloud.189.cn 的 cookie 版旁路（302 到 /api/portal/mkt/...）：
// api.cloud.189.cn/mkt/userSign.action 自 2026-10 起强制 Date/SessionKey/Signature 头，
// 其 signature = HMAC-SHA1(sessionSecret, "SessionKey=..&Operate=GET&RequestURI=..&Date=..")，
// 而 sessionSecret 只有 getSessionForPC.action 才下发，门户 Web 会话拿不到，故不走那条。
async function doSign(sess) {
    const url = `https://cloud.189.cn/mkt/userSign.action?rand=${Date.now()}&clientType=TELEANDROID&version=9.0.6&model=KB2000&sessionKey=${encodeURIComponent(sess.sessionKey)}`;
    const page = await getPage(url, sess.jar, { 'user-agent': UA_PC, referer: 'https://cloud.189.cn/web/main/' });
    const resp = $.toObj(page && page.body, null);
    if (!resp || typeof resp !== 'object') throw new Error(`签到响应异常: ${String(page && page.body).slice(0, 120)}`);
    debug($.toStr(resp), '[userSign]');
    // sessionKey 绑定登录时的出口 IP，跨 IP 复用缓存会话会回 check ip error，交上层作废缓存重登
    if (resp.errorCode) {
        const msg = String(resp.errorMsg || '');
        return { line: `⚠️ 签到: 被拒 ${resp.errorCode}${msg ? ` (${msg.slice(0, 60)})` : ''}`, retry: /check ip error/i.test(msg) };
    }
    const bonus = resp.netdiskBonus;
    const got = bonus === undefined || bonus === null ? '' : `，获得 ${bonus}M 空间`;
    return { line: String(resp.isSign) === 'false' ? `✅ 签到: 成功${got}` : `✔️ 签到: 今日已签到${got}` };
}

// 空间增长记录（同时用作会话判活：res_code===0 才算登录态有效）
async function queryGrow(jar) {
    const resp = await Request({ url: 'https://cloud.189.cn/api/portal/listGrow.action', headers: apiHeaders(jar, UA_ECLOUD), _timeout: 25000 });
    return resp && typeof resp === 'object' ? resp : null;
}

// getUserSizeInfo.action 回 XML，NE 无 DOMParser，按标签切片
async function getSpaceInfo(jar) {
    const xml = await Request({ url: 'https://cloud.189.cn/api/portal/getUserSizeInfo.action', headers: apiHeaders(jar, UA_ECLOUD), _timeout: 25000 });
    if (!xml || typeof xml !== 'string') return null;
    const head = xml.slice(0, xml.indexOf('<cloudCapacityInfo') < 0 ? xml.length : xml.indexOf('<cloudCapacityInfo'));
    const block = name => {
        const m = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml);
        const b = m ? m[1] : '';
        const pick = tag => Number((new RegExp(`<${tag}>(\\d+)`).exec(b) || [])[1] || 0);
        return { total: pick('totalSize'), used: pick('usedSize'), free: pick('freeSize') };
    };
    const total = Number((/<totalSize>(\d+)/.exec(head) || [])[1] || 0);
    const cloud = block('cloudCapacityInfo');
    const family = block('familyCapacityInfo');
    return {
        line: `💾 空间: 总 ${formatSize(total)} | 个人 ${formatSize(cloud.used)}/${formatSize(cloud.total)} | 家庭 ${formatSize(family.used)}/${formatSize(family.total)}`,
        log: `💾 云盘空间: 总容量 ${formatSize(total)}\n  个人: 容量 ${formatSize(cloud.total)} | 已用 ${formatSize(cloud.used)} | 剩余 ${formatSize(cloud.free)}\n  家庭: 容量 ${formatSize(family.total)} | 已用 ${formatSize(family.used)} | 剩余 ${formatSize(family.free)}`,
    };
}

// ---------- 工具函数 ----------

// 账号变量: 账号;密码，多账号以 # 或换行分隔（密码本身可能含 &，不要按 & 拆）
function parseAccounts(raw) {
    const list = [];
    String(raw || '').split(/[#\n]+/).forEach(group => {
        const g = group.trim();
        if (!g) return;
        const i = g.search(/[;；]/);
        if (i < 0) { $.log(`⚠️ 账号格式错误（缺少;分隔的密码），已跳过: ${mask(g)}`); return; }
        list.push({ username: g.slice(0, i).trim(), password: g.slice(i + 1).trim() });
    });
    return list;
}

function mask(username) {
    const s = String(username || '');
    return s.length > 7 ? `${s.slice(0, 3)}****${s.slice(-4)}` : `${s.slice(0, 1)}****`;
}

// 账密加密: encryptConf.do 下发的 base64 公钥(SPKI/1024) → PKCS#1 v1.5
// 新版 login.html 的 JSEncrypt 输出的是 16 进制密文（不是 base64），提交值为 pre + hex；pre 当前为 {NRP}
// 仅旧版 {RSA} 回退沿用当年逆向出的 base64→36 进制编码
function rsaField(pubB64, plain, pre = '{RSA}') {
    const ct = Crypt('rsa-enc-pkcs1', pubB64, String(plain));
    if (!ct) throw new Error('RSA 加密失败(公钥解析或明文超长)');
    return `${pre}${pre === '{RSA}' ? b64tohex(ct) : b64ToHex(ct)}`;
}

// base64 → 标准 16 进制串（对齐新版页面 JSEncrypt 的 T.prototype.encrypt 输出）
function b64ToHex(a) {
    const MAP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const hex = n => (n < 16 ? '0' : '') + n.toString(16);
    let out = '';
    const s = String(a || '');
    for (let i = 0; i < s.length; i += 4) {
        const c0 = MAP.indexOf(s[i]), c1 = MAP.indexOf(s[i + 1]);
        if (c0 < 0 || c1 < 0) break;
        const c2 = s[i + 2] === '=' || s[i + 2] === undefined ? -1 : MAP.indexOf(s[i + 2]);
        const c3 = s[i + 3] === '=' || s[i + 3] === undefined ? -1 : MAP.indexOf(s[i + 3]);
        out += hex((c0 << 2) | (c1 >> 4));
        if (c2 >= 0) out += hex(((c1 & 15) << 4) | (c2 >> 2));
        if (c2 >= 0 && c3 >= 0) out += hex(((c2 & 3) << 6) | c3);
    }
    return out;
}

// 旧版 {RSA} 的 base64→36 进制串算法（tyyp.py 时代逐字节比对通过），仅作老登录页兜底
const BI_RM = '0123456789abcdefghijklmnopqrstuvwxyz'.split('');
const B64MAP = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64tohex(a) {
    let d = '', e = 0, c = 0;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== '=') {
            const v = B64MAP.indexOf(a[i]);
            if (0 === e) { e = 1; d += BI_RM[v >> 2]; c = 3 & v; }
            else if (1 === e) { e = 2; d += BI_RM[(c << 2) | (v >> 4)]; c = 15 & v; }
            else if (2 === e) { e = 3; d += BI_RM[c]; d += BI_RM[v >> 2]; c = 3 & v; }
            else { e = 0; d += BI_RM[(c << 2) | (v >> 4)]; d += BI_RM[15 & v]; }
        }
    }
    if (1 === e) d += BI_RM[c << 2];
    return d;
}

// 手工跟随重定向: LT/STK 只下发在 SSO 的 302 上，必须由脚本自己逐跳收 cookie
async function getPage(url, jar, headers = {}) {
    let resp = null;
    for (let hop = 0; hop < 8; hop++) {
        assertSafeUrl(url);
        resp = await Request({
            url, headers: Object.assign({ 'user-agent': UA_PAGE, accept: '*/*', referer: LOGIN_ENTRY }, withCookie(jar, headers)),
            _respType: 'all', followRedirect: false, _timeout: 25000,
        });
        if (!resp) throw new Error(`页面请求失败: ${url}`);
        takeCookies(jar, resp.headers);
        const loc = resp.headers && (resp.headers.location || resp.headers.Location);
        if (resp.statusCode >= 300 && resp.statusCode < 400 && loc) {
            url = joinUrl(url, String(loc));
            continue;
        }
        return Object.assign({}, resp, { url });
    }
    throw new Error(`重定向次数过多: ${url}`);
}

function joinUrl(base, href) {
    if (/^https?:\/\//i.test(href)) return href;
    if (/^\/\//.test(href)) return `https:${href}`;
    const origin = (/^(https?:\/\/[^/?#]+)/i.exec(base) || [])[1] || '';
    if (/^\?/.test(href)) return base.split('#')[0].split('?')[0] + href;
    if (/^\//.test(href)) return origin + href;
    return `${base.slice(0, base.lastIndexOf('/') + 1)}${href}`;
}

// 服务端下发的跳转地址出网前限定在 189 站内(整域匹配，SSO 会经过多个子域)
function assertSafeUrl(url) {
    const host = ((/^(?:https?:)?\/\/([^/?#]+)/i.exec(url || '') || [])[1] || '').toLowerCase();
    if (!/(^|\.)189\.cn$/.test(host) && !/(^|\.)cloud189\.com$/.test(host)) throw new Error(`跳转地址异常，已拒绝访问: ${url}`);
}

function apiHeaders(jar, ua) {
    return withCookie(jar, { accept: '*/*', 'user-agent': ua, referer: SIGN_REFERER });
}

// jar 空时不下发空 Cookie 头，让环境自身的 cookie 管理生效
function withCookie(jar, headers) {
    const h = Object.assign({}, headers);
    const ck = cookieHeader(jar);
    if (ck) h.Cookie = ck;
    return h;
}

// 收集响应里的 Set-Cookie 到 jar（数组与逗号拼接串两种形态）
function takeCookies(jar, headers) {
    const raw = headers && (headers['set-cookie'] || headers['Set-Cookie']);
    if (!raw) return;
    for (const item of Array.isArray(raw) ? raw : [raw]) {
        for (const part of String(item).split(/,(?=\s*[A-Za-z0-9_.-]+=)/)) {
            const kv = /^\s*([A-Za-z0-9_.-]+)=([^;]*)/.exec(part);
            if (kv) jar[kv[1]] = kv[2].trim();
        }
    }
}

function cookieHeader(jar) {
    return Object.keys(jar || {}).map(k => `${k}=${jar[k]}`).join('; ');
}

function formEncode(obj) {
    return Object.keys(obj).map(k => `${encodeURIComponent(k)}=${encodeURIComponent(obj[k] === undefined || obj[k] === null ? '' : obj[k])}`).join('&');
}

// 字节数转 GB/MB，保留两位小数（照 py format_size）
function formatSize(bytes) {
    const n = Number(bytes) || 0;
    if (n >= Math.pow(1024, 3)) return `${Math.round(n / Math.pow(1024, 3) * 100) / 100} GB`;
    return `${Math.round(n / Math.pow(1024, 2) * 100) / 100} MB`;
}

function getEnv(...keys) {
    for (let key of keys) {
        var value = $.isNode() ? process.env[key] || process.env[key.toUpperCase()] || process.env[key.toLowerCase()] || $.getdata(key) : $.getdata(key);
        if (value) return value;
    }
}

function debug(content, title = 'debug') {
    let start = `\n----- ${title} -----\n`;
    let end = `\n----- ${$.time('HH:mm:ss')} -----\n`;
    if ($.is_debug === 'true') {
        if (typeof content == 'string') $.log(start + content + end);
        else if (typeof content == 'object') $.log(start + $.toStr(content) + end);
    }
}

// 请求函数二次封装
async function Request(options) {
    try {
        options = options.url ? options : { url: options };
        const _method = options?._method || options?.method || ('body' in options ? 'post' : 'get');
        const _respType = options?._respType || 'body';
        const _timeout = options?._timeout || 15000;

        if ((_method.toLowerCase() === 'post' || _method.toLowerCase() === 'put') && options.body && typeof options.body === 'object') {
            options.body = JSON.stringify(options.body);
            options.headers = options.headers || {};
            if (!options.headers['Content-Type'] && !options.headers['content-type']) {
                options.headers['Content-Type'] = 'application/json';
            }
        }

        const _http = [
            new Promise((_, reject) => setTimeout(() => reject(`❌ 请求超时： ${options['url']}`), _timeout)),
            new Promise((resolve, reject) => {
                debug(options, '[Request]');
                $[_method.toLowerCase()](options, (error, response, data) => {
                    debug(response, '[response]');
                    error && $.log($.toStr(error));
                    if (_respType !== 'all') {
                        resolve($.toObj(response?.[_respType], response?.[_respType]));
                    } else {
                        resolve(response);
                    }
                });
            })
        ];
        return await Promise.race(_http);
    } catch (err) {
        $.logErr(err);
    }
}

// 发送消息
async function sendMsg(message) {
    if (!message) return;
    try {
        if ($.isNode()) {
            try {
                var notify = require('./sendNotify');
            } catch (e) {
                var notify = require('./utils/sendNotify');
            }
            await notify.sendNotify($.name, message);
        } else {
            $.msg($.name, '', message);
        }
    } catch (e) {
        $.log(`\n\n----- ${$.name} -----\n${message}`);
    }
}

// 脚本执行入口
!(async () => {
    await main();
})()
    .catch((e) => $.Messages.push(e.message || e) && $.logErr(e))
    .finally(async () => {
        await sendMsg($.Messages.join('\n').trimStart().trimEnd());
        $.isNode() || $.done();  // Node(呆呆面板) 下不调 done
    });

function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; return "POST" === e && (s = this.post), new Promise(((e, r) => { s.call(this, t, ((t, s, a) => { t ? r(t) : e(s) })) })) } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null) { try { return JSON.stringify(t) } catch { return e } } getjson(t, e) { let s = e; if (this.getdata(t)) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise((e => { this.get({ url: t }, ((t, s, r) => e(r))) })) } runScript(t, e) { return new Promise((s => { let r = this.getdata("@chavy_boxjs_userCfgs.httpapi"); r = r ? r.replace(/\n/g, "").trim() : r; let a = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); a = a ? 1 * a : 20, a = e && e.timeout ? e.timeout : a; const [i, o] = r.split("@"), n = { url: `http://${o}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: a }, headers: { "X-Key": i, Accept: "*/*" }, timeout: a }; this.post(n, ((t, e, r) => s(r))) })).catch((t => this.logErr(t))) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e); if (!s && !r) return {}; { const r = s ? t : e; try { return JSON.parse(this.fs.readFileSync(r)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e), a = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, a) : r ? this.fs.writeFileSync(e, a) : this.fs.writeFileSync(t, a) } } lodash_get(t, e, s = void 0) { const r = e.replace(/\[(\d+)\]/g, ".$1").split("."); let a = t; for (const t of r) if (a = Object(a)[t], void 0 === a) return s; return a } lodash_set(t, e, s) { return Object(t) !== t || (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce(((t, s, r) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[r + 1]) >> 0 == +e[r + 1] ? [] : {}), t)[e[e.length - 1]] = s), t } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, r] = /^@(.*?)\.(.*?)$/.exec(t), a = s ? this.getval(s) : ""; if (a) try { const t = JSON.parse(a); e = t ? this.lodash_get(t, r, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, r, a] = /^@(.*?)\.(.*?)$/.exec(e), i = this.getval(r), o = r ? "null" === i ? null : i || "{}" : "{}"; try { const e = JSON.parse(o); this.lodash_set(e, a, t), s = this.setval(JSON.stringify(e), r) } catch (e) { const i = {}; this.lodash_set(i, a, t), s = this.setval(JSON.stringify(i), r) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar)) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", ((t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } })).then((t => { const { statusCode: r, statusCode: a, headers: i, rawBody: o } = t, n = s.decode(o, this.encoding); e(null, { status: r, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: r, response: a } = t; e(r, a, a && s.decode(a.rawBody, this.encoding)) })) } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let r = require("iconv-lite"); this.initGotEnv(t); const { url: a, ...i } = t; this.got[s](a, i).then((t => { const { statusCode: s, statusCode: a, headers: i, rawBody: o } = t, n = r.decode(o, this.encoding); e(null, { status: s, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: s, response: a } = t; e(s, a, a && r.decode(a.rawBody, this.encoding)) })) } } time(t, e = null) { const s = e ? new Date(e) : new Date; let r = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in r) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? r[e] : ("00" + r[e]).substr(("" + r[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let r = t[s]; null != r && "" !== r && ("object" == typeof r && (r = JSON.stringify(r)), e += `${s}=${r}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", r = "", a) { const i = t => { switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: return { url: t.url || t.openUrl || t["open-url"] }; case "Loon": return { openUrl: t.openUrl || t.url || t["open-url"], mediaUrl: t.mediaUrl || t["media-url"] }; case "Quantumult X": return { "open-url": t["open-url"] || t.url || t.openUrl, "media-url": t["media-url"] || t.mediaUrl, "update-pasteboard": t["update-pasteboard"] || t.updatePasteboard }; case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, r, i(a)); break; case "Quantumult X": $notify(e, s, r, i(a)); case "Node.js": }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), r && t.push(r), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, t.stack) } } wait(t) { return new Promise((e => setTimeout(e, t))) } done(t = {}) { const e = ((new Date).getTime() - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${e} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }

// ---------- Crypt: rsa-enc-pkcs1 (登录账密加密, 公钥由登录页下发) ----------

function Crypt(type, a, b, c) { function MD5(string) { function RotateLeft(lValue, iShiftBits) { return (lValue << iShiftBits) | (lValue >>> (32 - iShiftBits)); } function AddUnsigned(lX, lY) { var lX4, lY4, lX8, lY8, lResult; lX8 = (lX & 0x80000000); lY8 = (lY & 0x80000000); lX4 = (lX & 0x40000000); lY4 = (lY & 0x40000000); lResult = (lX & 0x3FFFFFFF) + (lY & 0x3FFFFFFF); if (lX4 & lY4) { return (lResult ^ 0x80000000 ^ lX8 ^ lY8); } if (lX4 | lY4) { if (lResult & 0x40000000) { return (lResult ^ 0xC0000000 ^ lX8 ^ lY8); } else { return (lResult ^ 0x40000000 ^ lX8 ^ lY8); } } else { return (lResult ^ lX8 ^ lY8); } } function F(x, y, z) { return (x & y) | ((~x) & z); } function G(x, y, z) { return (x & z) | (y & (~z)); } function H(x, y, z) { return (x ^ y ^ z); } function I(x, y, z) { return (y ^ (x | (~z))); } function FF(a, b, c, d, x, s, ac) { a = AddUnsigned(a, AddUnsigned(AddUnsigned(F(b, c, d), x), ac)); return AddUnsigned(RotateLeft(a, s), b); }; function GG(a, b, c, d, x, s, ac) { a = AddUnsigned(a, AddUnsigned(AddUnsigned(G(b, c, d), x), ac)); return AddUnsigned(RotateLeft(a, s), b); }; function HH(a, b, c, d, x, s, ac) { a = AddUnsigned(a, AddUnsigned(AddUnsigned(H(b, c, d), x), ac)); return AddUnsigned(RotateLeft(a, s), b); }; function II(a, b, c, d, x, s, ac) { a = AddUnsigned(a, AddUnsigned(AddUnsigned(I(b, c, d), x), ac)); return AddUnsigned(RotateLeft(a, s), b); }; function ConvertToWordArray(string) { var lWordCount; var lMessageLength = string.length; var lNumberOfWords_temp1 = lMessageLength + 8; var lNumberOfWords_temp2 = (lNumberOfWords_temp1 - (lNumberOfWords_temp1 % 64)) / 64; var lNumberOfWords = (lNumberOfWords_temp2 + 1) * 16; var lWordArray = Array(lNumberOfWords - 1); var lBytePosition = 0; var lByteCount = 0; while (lByteCount < lMessageLength) { lWordCount = (lByteCount - (lByteCount % 4)) / 4; lBytePosition = (lByteCount % 4) * 8; lWordArray[lWordCount] = (lWordArray[lWordCount] | (string.charCodeAt(lByteCount) << lBytePosition)); lByteCount++; } lWordCount = (lByteCount - (lByteCount % 4)) / 4; lBytePosition = (lByteCount % 4) * 8; lWordArray[lWordCount] = lWordArray[lWordCount] | (0x80 << lBytePosition); lWordArray[lNumberOfWords - 2] = lMessageLength << 3; lWordArray[lNumberOfWords - 1] = lMessageLength >>> 29; return lWordArray; }; function WordToHex(lValue) { var WordToHexValue = "", WordToHexValue_temp = "", lByte, lCount; for (lCount = 0; lCount <= 3; lCount++) { lByte = (lValue >>> (lCount * 8)) & 255; WordToHexValue_temp = "0" + lByte.toString(16); WordToHexValue = WordToHexValue + WordToHexValue_temp.substr(WordToHexValue_temp.length - 2, 2); } return WordToHexValue; }; function Utf8Encode(string) { string = string.replace(/\r\n/g, "\n"); var utftext = ""; for (var n = 0; n < string.length; n++) { var c = string.charCodeAt(n); if (c < 128) { utftext += String.fromCharCode(c); } else if ((c > 127) && (c < 2048)) { utftext += String.fromCharCode((c >> 6) | 192); utftext += String.fromCharCode((c & 63) | 128); } else { utftext += String.fromCharCode((c >> 12) | 224); utftext += String.fromCharCode(((c >> 6) & 63) | 128); utftext += String.fromCharCode((c & 63) | 128); } } return utftext; }; var x = Array(); var k, AA, BB, CC, DD, a, b, c, d; var S11 = 7, S12 = 12, S13 = 17, S14 = 22; var S21 = 5, S22 = 9, S23 = 14, S24 = 20; var S31 = 4, S32 = 11, S33 = 16, S34 = 23; var S41 = 6, S42 = 10, S43 = 15, S44 = 21; string = Utf8Encode(string); x = ConvertToWordArray(string); a = 0x67452301; b = 0xEFCDAB89; c = 0x98BADCFE; d = 0x10325476; for (k = 0; k < x.length; k += 16) { AA = a; BB = b; CC = c; DD = d; a = FF(a, b, c, d, x[k + 0], S11, 0xD76AA478); d = FF(d, a, b, c, x[k + 1], S12, 0xE8C7B756); c = FF(c, d, a, b, x[k + 2], S13, 0x242070DB); b = FF(b, c, d, a, x[k + 3], S14, 0xC1BDCEEE); a = FF(a, b, c, d, x[k + 4], S11, 0xF57C0FAF); d = FF(d, a, b, c, x[k + 5], S12, 0x4787C62A); c = FF(c, d, a, b, x[k + 6], S13, 0xA8304613); b = FF(b, c, d, a, x[k + 7], S14, 0xFD469501); a = FF(a, b, c, d, x[k + 8], S11, 0x698098D8); d = FF(d, a, b, c, x[k + 9], S12, 0x8B44F7AF); c = FF(c, d, a, b, x[k + 10], S13, 0xFFFF5BB1); b = FF(b, c, d, a, x[k + 11], S14, 0x895CD7BE); a = FF(a, b, c, d, x[k + 12], S11, 0x6B901122); d = FF(d, a, b, c, x[k + 13], S12, 0xFD987193); c = FF(c, d, a, b, x[k + 14], S13, 0xA679438E); b = FF(b, c, d, a, x[k + 15], S14, 0x49B40821); a = GG(a, b, c, d, x[k + 1], S21, 0xF61E2562); d = GG(d, a, b, c, x[k + 6], S22, 0xC040B340); c = GG(c, d, a, b, x[k + 11], S23, 0x265E5A51); b = GG(b, c, d, a, x[k + 0], S24, 0xE9B6C7AA); a = GG(a, b, c, d, x[k + 5], S21, 0xD62F105D); d = GG(d, a, b, c, x[k + 10], S22, 0x2441453); c = GG(c, d, a, b, x[k + 15], S23, 0xD8A1E681); b = GG(b, c, d, a, x[k + 4], S24, 0xE7D3FBC8); a = GG(a, b, c, d, x[k + 9], S21, 0x21E1CDE6); d = GG(d, a, b, c, x[k + 14], S22, 0xC33707D6); c = GG(c, d, a, b, x[k + 3], S23, 0xF4D50D87); b = GG(b, c, d, a, x[k + 8], S24, 0x455A14ED); a = GG(a, b, c, d, x[k + 13], S21, 0xA9E3E905); d = GG(d, a, b, c, x[k + 2], S22, 0xFCEFA3F8); c = GG(c, d, a, b, x[k + 7], S23, 0x676F02D9); b = GG(b, c, d, a, x[k + 12], S24, 0x8D2A4C8A); a = HH(a, b, c, d, x[k + 5], S31, 0xFFFA3942); d = HH(d, a, b, c, x[k + 8], S32, 0x8771F681); c = HH(c, d, a, b, x[k + 11], S33, 0x6D9D6122); b = HH(b, c, d, a, x[k + 14], S34, 0xFDE5380C); a = HH(a, b, c, d, x[k + 1], S31, 0xA4BEEA44); d = HH(d, a, b, c, x[k + 4], S32, 0x4BDECFA9); c = HH(c, d, a, b, x[k + 7], S33, 0xF6BB4B60); b = HH(b, c, d, a, x[k + 10], S34, 0xBEBFBC70); a = HH(a, b, c, d, x[k + 13], S31, 0x289B7EC6); d = HH(d, a, b, c, x[k + 0], S32, 0xEAA127FA); c = HH(c, d, a, b, x[k + 3], S33, 0xD4EF3085); b = HH(b, c, d, a, x[k + 6], S34, 0x4881D05); a = HH(a, b, c, d, x[k + 9], S31, 0xD9D4D039); d = HH(d, a, b, c, x[k + 12], S32, 0xE6DB99E5); c = HH(c, d, a, b, x[k + 15], S33, 0x1FA27CF8); b = HH(b, c, d, a, x[k + 2], S34, 0xC4AC5665); a = II(a, b, c, d, x[k + 0], S41, 0xF4292244); d = II(d, a, b, c, x[k + 7], S42, 0x432AFF97); c = II(c, d, a, b, x[k + 14], S43, 0xAB9423A7); b = II(b, c, d, a, x[k + 5], S44, 0xFC93A039); a = II(a, b, c, d, x[k + 12], S41, 0x655B59C3); d = II(d, a, b, c, x[k + 3], S42, 0x8F0CCC92); c = II(c, d, a, b, x[k + 10], S43, 0xFFEFF47D); b = II(b, c, d, a, x[k + 1], S44, 0x85845DD1); a = II(a, b, c, d, x[k + 8], S41, 0x6FA87E4F); d = II(d, a, b, c, x[k + 15], S42, 0xFE2CE6E0); c = II(c, d, a, b, x[k + 6], S43, 0xA3014314); b = II(b, c, d, a, x[k + 13], S44, 0x4E0811A1); a = II(a, b, c, d, x[k + 4], S41, 0xF7537E82); d = II(d, a, b, c, x[k + 11], S42, 0xBD3AF235); c = II(c, d, a, b, x[k + 2], S43, 0x2AD7D2BB); b = II(b, c, d, a, x[k + 9], S44, 0xEB86D391); a = AddUnsigned(a, AA); b = AddUnsigned(b, BB); c = AddUnsigned(c, CC); d = AddUnsigned(d, DD); } var temp = WordToHex(a) + WordToHex(b) + WordToHex(c) + WordToHex(d); return temp.toLowerCase(); } function _rsa(pem, string) { function Utf8Encode(str) { const out = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } return out; } function SHA256(msg) { const K = [ 0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2 ]; let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]; const rr = (x, n) => (x >>> n) | (x << (32 - n)); const data = msg.slice(); const bitLenHi = Math.floor(data.length / 536870912), bitLenLo = (data.length * 8) >>> 0; data.push(0x80); while (data.length % 64 !== 56) data.push(0); data.push((bitLenHi >>> 24) & 255, (bitLenHi >>> 16) & 255, (bitLenHi >>> 8) & 255, bitLenHi & 255); data.push((bitLenLo >>> 24) & 255, (bitLenLo >>> 16) & 255, (bitLenLo >>> 8) & 255, bitLenLo & 255); const w = new Array(64); for (let i = 0; i < data.length; i += 64) { for (let j = 0; j < 16; j++) { w[j] = ((data[i + j * 4] << 24) | (data[i + j * 4 + 1] << 16) | (data[i + j * 4 + 2] << 8) | data[i + j * 4 + 3]) >>> 0; } for (let j = 16; j < 64; j++) { const s0 = rr(w[j - 15], 7) ^ rr(w[j - 15], 18) ^ (w[j - 15] >>> 3); const s1 = rr(w[j - 2], 17) ^ rr(w[j - 2], 19) ^ (w[j - 2] >>> 10); w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0; } let [a, b, c, d, e, f, g, h] = H; for (let j = 0; j < 64; j++) { const S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25); const ch = (e & f) ^ (~e & g); const t1 = (h + S1 + ch + K[j] + w[j]) >>> 0; const S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22); const mj = (a & b) ^ (a & c) ^ (b & c); const t2 = (S0 + mj) >>> 0; h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0; } H = H.map((v, idx) => (v + [a, b, c, d, e, f, g, h][idx]) >>> 0); } const out = []; for (const v of H) out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); return out; } function BytesToBase64(bytes) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; let s = ''; for (let i = 0; i < bytes.length; i += 3) { const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2]; s += CHARS[b0 >> 2]; s += b1 === undefined ? CHARS[(b0 & 3) << 4] + '==' : b2 === undefined ? CHARS[((b0 & 3) << 4) | (b1 >> 4)] + CHARS[(b1 & 15) << 2] + '=' : CHARS[((b0 & 3) << 4) | (b1 >> 4)] + CHARS[((b1 & 15) << 2) | (b2 >> 6)] + CHARS[b2 & 63]; } return s; } function Base64ToBytes(b64) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const map = {}; for (let i = 0; i < 64; i++) map[CHARS[i]] = i; const bytes = []; let acc = 0, bits = 0; for (const c of b64.replace(/[^A-Za-z0-9+/]/g, '')) { acc = (acc << 6) | map[c]; bits += 6; if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); } } return bytes; } function BytesToBigInt(bytes) { let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b); return n; } function BigIntToBytes(n, len) { const out = new Array(len).fill(0); for (let i = len - 1; i >= 0 && n > 0n; i--) { out[i] = Number(n & 0xffn); n >>= 8n; } return out; } function ModPow(base, exp, mod) { let r = 1n; base %= mod; while (exp > 0n) { if (exp & 1n) r = (r * base) % mod; base = (base * base) % mod; exp >>= 1n; } return r; } function DerRead(buf, off) { const tag = buf[off++]; let len = buf[off++]; if (len & 0x80) { const n = len & 0x7f; len = 0; for (let i = 0; i < n; i++) len = len * 256 + buf[off + i]; off += n; } return { tag, start: off, len }; } function DerChildren(buf, start, end) { const list = []; let off = start; while (off < end) { const t = DerRead(buf, off); list.push(t); off = t.start + t.len; } return list; } if (!_rsa._k || _rsa._kp !== pem) { try { const der = Base64ToBytes(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')); let seqs = DerChildren(der, DerRead(der, 0).start, der.length); const inner = seqs.find(s => s.tag === 0x04); if (inner) { const seq2 = DerRead(der, inner.start); seqs = DerChildren(der, seq2.start, seq2.start + seq2.len); } const ints = seqs.filter(s => s.tag === 0x02); const n = BytesToBigInt(der.slice(ints[1].start, ints[1].start + ints[1].len)); const d = BytesToBigInt(der.slice(ints[3].start, ints[3].start + ints[3].len)); _rsa._k = { n, d, k: (n.toString(16).length + 1) >> 1 }; _rsa._kp = pem; } catch (e) { $.logErr('❌ [签名] 私钥解析失败: ' + (e.message || e)); return null; } } const key = _rsa._k; try { const digestInfo = [0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00, 0x04, 0x20, ...SHA256(Utf8Encode(string))]; const padded = [0x00, 0x01, ...new Array(key.k - digestInfo.length - 3).fill(0xff), 0x00, ...digestInfo]; const sig = ModPow(BytesToBigInt(padded), key.d, key.n); return BytesToBase64(BigIntToBytes(sig, key.k)).replace(/\//g, '_').replace(/\+/g, '-'); } catch (e) { $.logErr('❌ [签名] 签名异常: ' + (e.message || e)); return null; } } function _rsaenc(b64Pub, string) { function Utf8Encode(str) { const out = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } return out; } function BytesToBase64(bytes) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; let s = ''; for (let i = 0; i < bytes.length; i += 3) { const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2]; s += CHARS[b0 >> 2]; s += b1 === undefined ? CHARS[(b0 & 3) << 4] + '==' : b2 === undefined ? CHARS[((b0 & 3) << 4) | (b1 >> 4)] + CHARS[(b1 & 15) << 2] + '=' : CHARS[((b0 & 3) << 4) | (b1 >> 4)] + CHARS[((b1 & 15) << 2) | (b2 >> 6)] + CHARS[b2 & 63]; } return s; } function Base64ToBytes(b64) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const map = {}; for (let i = 0; i < 64; i++) map[CHARS[i]] = i; const bytes = []; let acc = 0, bits = 0; for (const c of String(b64).replace(/[^A-Za-z0-9+/]/g, '')) { acc = (acc << 6) | map[c]; bits += 6; if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); } } return bytes; } function BytesToBigInt(bytes) { let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b); return n; } function BigIntToBytes(n, len) { const out = new Array(len).fill(0); for (let i = len - 1; i >= 0 && n > 0n; i--) { out[i] = Number(n & 0xffn); n >>= 8n; } return out; } function ModPow(base, exp, mod) { let r = 1n; base %= mod; while (exp > 0n) { if (exp & 1n) r = (r * base) % mod; base = (base * base) % mod; exp >>= 1n; } return r; } function DerRead(buf, off) { const tag = buf[off++]; let len = buf[off++]; if (len & 0x80) { const n = len & 0x7f; len = 0; for (let i = 0; i < n; i++) len = len * 256 + buf[off + i]; off += n; } return { tag, start: off, len }; } function DerChildren(buf, start, end) { const list = []; let off = start; while (off < end) { const t = DerRead(buf, off); list.push(t); off = t.start + t.len; } return list; } if (!_rsaenc._k || _rsaenc._kp !== b64Pub) { try { let der = Base64ToBytes(String(b64Pub).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')); if (der.length > 5 && der.slice(0, 5).map(b => String.fromCharCode(b)).join('') === '-----') { der = Base64ToBytes(der.map(b => String.fromCharCode(b)).join('').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')); } const outer = DerRead(der, 0); const bitStr = DerChildren(der, outer.start, outer.start + outer.len).find(s => s.tag === 0x03); let ints; if (bitStr) { const seq = DerRead(der, bitStr.start + 1); ints = DerChildren(der, seq.start, seq.start + seq.len).filter(s => s.tag === 0x02); } else { ints = DerChildren(der, outer.start, outer.start + outer.len).filter(s => s.tag === 0x02); if (ints.length < 2) throw new Error('公钥解析失败(支持 SPKI/PKCS#1)'); } const n = BytesToBigInt(der.slice(ints[0].start, ints[0].start + ints[0].len)); const e = BytesToBigInt(der.slice(ints[1].start, ints[1].start + ints[1].len)); _rsaenc._k = { n, e, k: (n.toString(16).length + 1) >> 1 }; _rsaenc._kp = b64Pub; } catch (err) { $.logErr('❌ [加密] 公钥解析失败: ' + (err.message || err)); return null; } } const key = _rsaenc._k; try { const msg = Utf8Encode(string); const psLen = key.k - msg.length - 3; if (psLen < 8) { $.logErr('❌ [加密] 明文超出 RSA 长度上限'); return null; } const ps = new Array(psLen); for (let i = 0; i < psLen; i++) ps[i] = 1 + Math.floor(Math.random() * 255); const padded = [0x00, 0x02, ...ps, 0x00, ...msg]; return BytesToBase64(BigIntToBytes(ModPow(BytesToBigInt(padded), key.e, key.n), key.k)); } catch (err) { $.logErr('❌ [加密] RSA 加密异常: ' + (err.message || err)); return null; } } function _hmac(b64Key, msg) { function Utf8Encode(str) { const out = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } return out; } function SHA256(msg) { const K = [ 0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2 ]; let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]; const rr = (x, n) => (x >>> n) | (x << (32 - n)); const data = msg.slice(); const bitLenHi = Math.floor(data.length / 536870912), bitLenLo = (data.length * 8) >>> 0; data.push(0x80); while (data.length % 64 !== 56) data.push(0); data.push((bitLenHi >>> 24) & 255, (bitLenHi >>> 16) & 255, (bitLenHi >>> 8) & 255, bitLenHi & 255); data.push((bitLenLo >>> 24) & 255, (bitLenLo >>> 16) & 255, (bitLenLo >>> 8) & 255, bitLenLo & 255); const w = new Array(64); for (let i = 0; i < data.length; i += 64) { for (let j = 0; j < 16; j++) { w[j] = ((data[i + j * 4] << 24) | (data[i + j * 4 + 1] << 16) | (data[i + j * 4 + 2] << 8) | data[i + j * 4 + 3]) >>> 0; } for (let j = 16; j < 64; j++) { const s0 = rr(w[j - 15], 7) ^ rr(w[j - 15], 18) ^ (w[j - 15] >>> 3); const s1 = rr(w[j - 2], 17) ^ rr(w[j - 2], 19) ^ (w[j - 2] >>> 10); w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0; } let [a, b, c, d, e, f, g, h] = H; for (let j = 0; j < 64; j++) { const S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25); const ch = (e & f) ^ (~e & g); const t1 = (h + S1 + ch + K[j] + w[j]) >>> 0; const S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22); const mj = (a & b) ^ (a & c) ^ (b & c); const t2 = (S0 + mj) >>> 0; h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0; } H = H.map((v, idx) => (v + [a, b, c, d, e, f, g, h][idx]) >>> 0); } const out = []; for (const v of H) out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); return out; } function Base64ToBytes(b64) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const map = {}; for (let i = 0; i < 64; i++) map[CHARS[i]] = i; const bytes = []; let acc = 0, bits = 0; for (const c of b64.replace(/[^A-Za-z0-9+/]/g, '')) { acc = (acc << 6) | map[c]; bits += 6; if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); } } return bytes; } let key = Utf8Encode(b64Key); if (key.length > 64) key = SHA256(key); while (key.length < 64) key.push(0); const inner = SHA256(key.map(b => b ^ 0x36).concat(Utf8Encode(msg))); const outer = SHA256(key.map(b => b ^ 0x5c).concat(inner)); return outer.map(b => b.toString(16).padStart(2, '0')).join(''); } function _aes(plain, keyStr, ivStr, ecb, ivp) { function Utf8Encode(str) { const out = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } return out; } function BytesToBase64(bytes) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; let s = ''; for (let i = 0; i < bytes.length; i += 3) { const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2]; s += CHARS[b0 >> 2]; s += b1 === undefined ? CHARS[(b0 & 3) << 4] + '==' : b2 === undefined ? CHARS[((b0 & 3) << 4) | (b1 >> 4)] + CHARS[(b1 & 15) << 2] + '=' : CHARS[((b0 & 3) << 4) | (b1 >> 4)] + CHARS[((b1 & 15) << 2) | (b2 >> 6)] + CHARS[b2 & 63]; } return s; } const SBOX = (function () { function gmul(a, b) { let p = 0; for (let i = 0; i < 8; i++) { if ((b >> i) & 1) p ^= a; a = ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff; } return p; } const sbox = new Array(256); for (let x = 0; x < 256; x++) { let inv = 0; if (x !== 0) { inv = 1; while (gmul(inv, x) !== 1) inv++; } const r = (v, n) => ((v << n) | (v >> (8 - n))) & 0xff; sbox[x] = (inv ^ r(inv, 1) ^ r(inv, 2) ^ r(inv, 3) ^ r(inv, 4) ^ 0x63) & 0xff; } return sbox; })(); function expandKey(key) { const RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36]; const Nk = key.length >> 2, Nr = Nk + 6, tw = 4 * (Nr + 1); const w = []; for (let i = 0; i < Nk; i++) w.push([key[4 * i], key[4 * i + 1], key[4 * i + 2], key[4 * i + 3]]); for (let i = Nk; i < tw; i++) { let t = w[i - 1].slice(); if (i % Nk === 0) { t = [t[1], t[2], t[3], t[0]].map(b => SBOX[b]); t[0] ^= RCON[i / Nk - 1]; } else if (Nk > 6 && i % Nk === 4) t = t.map(b => SBOX[b]); w.push([w[i - Nk][0] ^ t[0], w[i - Nk][1] ^ t[1], w[i - Nk][2] ^ t[2], w[i - Nk][3] ^ t[3]]); } const rk = []; for (let round = 0; round <= Nr; round++) { const blk = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) blk[4 * c + r] = w[4 * round + c][r]; rk.push(blk); } return { rk: rk, Nr: Nr }; } function encryptBlock(input, rk, Nr) { let s = input.slice(); const addRK = (round) => { for (let i = 0; i < 16; i++) s[i] ^= rk[round][i]; }; const xtime = (a) => ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff; addRK(0); for (let round = 1; round <= Nr; round++) { for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]]; const t = s.slice(); for (let r = 1; r < 4; r++) for (let c = 0; c < 4; c++) t[4 * c + r] = s[4 * ((c + r) % 4) + r]; s = t; if (round < Nr) { for (let c = 0; c < 4; c++) { const a0 = s[4 * c], a1 = s[4 * c + 1], a2 = s[4 * c + 2], a3 = s[4 * c + 3]; s[4 * c] = xtime(a0) ^ (xtime(a1) ^ a1) ^ a2 ^ a3; s[4 * c + 1] = a0 ^ xtime(a1) ^ (xtime(a2) ^ a2) ^ a3; s[4 * c + 2] = a0 ^ a1 ^ xtime(a2) ^ (xtime(a3) ^ a3); s[4 * c + 3] = (xtime(a0) ^ a0) ^ a1 ^ a2 ^ xtime(a3); } } addRK(round); } return s; } const data = Utf8Encode(plain); const padLen = 16 - (data.length % 16); for (let i = 0; i < padLen; i++) data.push(padLen); const ks = expandKey(Utf8Encode(keyStr)); let prev = ecb ? null : Utf8Encode(ivStr).slice(0, 16); const out = ivp ? prev.slice() : []; for (let off = 0; off < data.length; off += 16) { const blk = new Array(16); for (let i = 0; i < 16; i++) blk[i] = data[off + i] ^ (ecb ? 0 : prev[i]); prev = encryptBlock(blk, ks.rk, ks.Nr); out.push(...prev); } return BytesToBase64(out); } function _aesdec(cipher, keyStr, ecb, hexIn) { function Base64ToBytes(b64) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const map = {}; for (let i = 0; i < 64; i++) map[CHARS[i]] = i; const bytes = []; let acc = 0, bits = 0; for (const c of String(b64).replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '')) { acc = (acc << 6) | map[c]; bits += 6; if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); } } return bytes; } function HexToBytes(h) { const s = String(h).replace(/[^0-9a-fA-F]/g, ''); const bytes = []; for (let i = 0; i + 1 < s.length; i += 2) bytes.push(parseInt(s.substr(i, 2), 16)); if (s.length % 2) bytes.push(parseInt(s.slice(-1), 16)); return bytes; } function BytesToUtf8(bytes) { let s = ''; for (let i = 0; i < bytes.length;) { const b = bytes[i]; if (b < 128) { s += String.fromCharCode(b); i += 1; } else if (b >= 240 && i + 3 < bytes.length) { const cp = ((b & 7) << 18) | ((bytes[i + 1] & 63) << 12) | ((bytes[i + 2] & 63) << 6) | (bytes[i + 3] & 63); const v = cp - 0x10000; s += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff)); i += 4; } else if (b >= 224 && i + 2 < bytes.length) { s += String.fromCharCode(((b & 15) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63)); i += 3; } else if (b >= 192 && i + 1 < bytes.length) { s += String.fromCharCode(((b & 31) << 6) | (bytes[i + 1] & 63)); i += 2; } else { s += String.fromCharCode(b); i += 1; } } return s; } const SBOX = (function () { function gmul(a, b) { let p = 0; for (let i = 0; i < 8; i++) { if ((b >> i) & 1) p ^= a; a = ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff; } return p; } const sbox = new Array(256); for (let x = 0; x < 256; x++) { let inv = 0; if (x !== 0) { inv = 1; while (gmul(inv, x) !== 1) inv++; } const r = (v, n) => ((v << n) | (v >> (8 - n))) & 0xff; sbox[x] = (inv ^ r(inv, 1) ^ r(inv, 2) ^ r(inv, 3) ^ r(inv, 4) ^ 0x63) & 0xff; } return sbox; })(); const INV_SBOX = (function () { const inv = new Array(256); for (let i = 0; i < 256; i++) inv[SBOX[i]] = i; return inv; })(); function expandKey(key) { const RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36]; const Nk = key.length >> 2, Nr = Nk + 6, tw = 4 * (Nr + 1); const w = []; for (let i = 0; i < Nk; i++) w.push([key[4 * i], key[4 * i + 1], key[4 * i + 2], key[4 * i + 3]]); for (let i = Nk; i < tw; i++) { let t = w[i - 1].slice(); if (i % Nk === 0) { t = [t[1], t[2], t[3], t[0]].map(b => SBOX[b]); t[0] ^= RCON[i / Nk - 1]; } else if (Nk > 6 && i % Nk === 4) t = t.map(b => SBOX[b]); w.push([w[i - Nk][0] ^ t[0], w[i - Nk][1] ^ t[1], w[i - Nk][2] ^ t[2], w[i - Nk][3] ^ t[3]]); } const rk = []; for (let round = 0; round <= Nr; round++) { const blk = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) blk[4 * c + r] = w[4 * round + c][r]; rk.push(blk); } return { rk: rk, Nr: Nr }; } function decryptBlock(input, rk, Nr) { let s = input.slice(); const addRK = (round) => { for (let i = 0; i < 16; i++) s[i] ^= rk[round][i]; }; const xtime = (a) => ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff; const mul = (a, b) => { let p = 0; for (let i = 0; i < 8; i++) { if ((b >> i) & 1) p ^= a; a = xtime(a); } return p; }; const irows = () => { const t = s.slice(); for (let r = 1; r < 4; r++) for (let c = 0; c < 4; c++) t[4 * c + r] = s[4 * (((c - r) % 4 + 4) % 4) + r]; s = t; }; addRK(Nr); for (let round = Nr - 1; round >= 1; round--) { irows(); for (let i = 0; i < 16; i++) s[i] = INV_SBOX[s[i]]; addRK(round); for (let c = 0; c < 4; c++) { const a0 = s[4 * c], a1 = s[4 * c + 1], a2 = s[4 * c + 2], a3 = s[4 * c + 3]; s[4 * c] = mul(a0, 14) ^ mul(a1, 11) ^ mul(a2, 13) ^ mul(a3, 9); s[4 * c + 1] = mul(a0, 9) ^ mul(a1, 14) ^ mul(a2, 11) ^ mul(a3, 13); s[4 * c + 2] = mul(a0, 13) ^ mul(a1, 9) ^ mul(a2, 14) ^ mul(a3, 11); s[4 * c + 3] = mul(a0, 11) ^ mul(a1, 13) ^ mul(a2, 9) ^ mul(a3, 14); } } irows(); for (let i = 0; i < 16; i++) s[i] = INV_SBOX[s[i]]; addRK(0); return s; } const raw = hexIn ? HexToBytes(cipher) : Base64ToBytes(cipher); if (!raw.length || raw.length % 16) return ''; const ks = expandKey(function Utf8Encode(str) { const out = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } return out; }(keyStr)); let prev = null, start = 0; if (!ecb) { prev = raw.slice(0, 16); start = 16; } const out = []; for (let off = start; off < raw.length; off += 16) { const blk = raw.slice(off, off + 16); const dec = decryptBlock(blk, ks.rk, ks.Nr); const plainBlk = ecb ? dec : dec.map((b, i) => b ^ prev[i]); out.push(...plainBlk); if (!ecb) prev = blk; } const padLen = out[out.length - 1]; if (padLen >= 1 && padLen <= 16 && out.length >= padLen) { let ok = true; for (let i = 0; i < padLen; i++) if (out[out.length - 1 - i] !== padLen) ok = false; if (ok) out.length -= padLen; } return BytesToUtf8(out); } function _sha256hex(string) { function Utf8Encode(str) { const out = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } return out; } function SHA256(msg) { const K = [ 0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2 ]; let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]; const rr = (x, n) => (x >>> n) | (x << (32 - n)); const data = msg.slice(); const bitLenHi = Math.floor(data.length / 536870912), bitLenLo = (data.length * 8) >>> 0; data.push(0x80); while (data.length % 64 !== 56) data.push(0); data.push((bitLenHi >>> 24) & 255, (bitLenHi >>> 16) & 255, (bitLenHi >>> 8) & 255, bitLenHi & 255); data.push((bitLenLo >>> 24) & 255, (bitLenLo >>> 16) & 255, (bitLenLo >>> 8) & 255, bitLenLo & 255); const w = new Array(64); for (let i = 0; i < data.length; i += 64) { for (let j = 0; j < 16; j++) { w[j] = ((data[i + j * 4] << 24) | (data[i + j * 4 + 1] << 16) | (data[i + j * 4 + 2] << 8) | data[i + j * 4 + 3]) >>> 0; } for (let j = 16; j < 64; j++) { const s0 = rr(w[j - 15], 7) ^ rr(w[j - 15], 18) ^ (w[j - 15] >>> 3); const s1 = rr(w[j - 2], 17) ^ rr(w[j - 2], 19) ^ (w[j - 2] >>> 10); w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0; } let [a, b, c, d, e, f, g, h] = H; for (let j = 0; j < 64; j++) { const S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25); const ch = (e & f) ^ (~e & g); const t1 = (h + S1 + ch + K[j] + w[j]) >>> 0; const S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22); const mj = (a & b) ^ (a & c) ^ (b & c); const t2 = (S0 + mj) >>> 0; h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0; } H = H.map((v, idx) => (v + [a, b, c, d, e, f, g, h][idx]) >>> 0); } const out = []; for (const v of H) out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); return out; } function Base64ToBytes(b64) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const map = {}; for (let i = 0; i < 64; i++) map[CHARS[i]] = i; const bytes = []; let acc = 0, bits = 0; for (const c of b64.replace(/[^A-Za-z0-9+/]/g, '')) { acc = (acc << 6) | map[c]; bits += 6; if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); } } return bytes; } return SHA256(Utf8Encode(string)).map(b => b.toString(16).padStart(2, '0')).join(''); } function _b64(str) { const B = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const u = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) u.push(c); else if (c < 2048) u.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); u.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else u.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } let out = ''; for (let i = 0; i < u.length; i += 3) { const b0 = u[i], b1 = u[i + 1], b2 = u[i + 2]; out += B[b0 >> 2]; out += b1 === undefined ? B[(b0 & 3) << 4] + '==' : b2 === undefined ? B[((b0 & 3) << 4) | (b1 >> 4)] + B[(b1 & 15) << 2] + '=' : B[((b0 & 3) << 4) | (b1 >> 4)] + B[((b1 & 15) << 2) | (b2 >> 6)] + B[b2 & 63]; } return out; } function _b64d(b64) { const CH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const map = {}; for (let i = 0; i < 64; i++) map[CH[i]] = i; const bytes = []; let acc = 0, bits = 0; for (const c of String(b64).replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '')) { acc = (acc << 6) | map[c]; bits += 6; if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); } } let s = ''; for (let i = 0; i < bytes.length;) { const b = bytes[i]; if (b < 128) { s += String.fromCharCode(b); i += 1; } else if (b >= 240 && i + 3 < bytes.length) { const cp = ((b & 7) << 18) | ((bytes[i + 1] & 63) << 12) | ((bytes[i + 2] & 63) << 6) | (bytes[i + 3] & 63); const v = cp - 0x10000; s += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff)); i += 4; } else if (b >= 224 && i + 2 < bytes.length) { s += String.fromCharCode(((b & 15) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63)); i += 3; } else if (b >= 192 && i + 1 < bytes.length) { s += String.fromCharCode(((b & 31) << 6) | (bytes[i + 1] & 63)); i += 2; } else { s += String.fromCharCode(b); i += 1; } } return s; }function _des(data, keyStr) { const IP = [58,50,42,34,26,18,10,2,60,52,44,36,28,20,12,4,62,54,46,38,30,22,14,6,64,56,48,40,32,24,16,8,57,49,41,33,25,17,9,1,59,51,43,35,27,19,11,3,61,53,45,37,29,21,13,5,63,55,47,39,31,23,15,7]; const FP = [40,8,48,16,56,24,64,32,39,7,47,15,55,23,63,31,38,6,46,14,54,22,62,30,37,5,45,13,53,21,61,29,36,4,44,12,52,20,60,28,35,3,43,11,51,19,59,27,34,2,42,10,50,18,58,26,33,1,41,9,49,17,57,25]; const PC1 = [57,49,41,33,25,17,9,1,58,50,42,34,26,18,10,2,59,51,43,35,27,19,11,3,60,52,44,36,63,55,47,39,31,23,15,7,62,54,46,38,30,22,14,6,61,53,45,37,29,21,13,5,28,20,12,4]; const PC2 = [14,17,11,24,1,5,3,28,15,6,21,10,23,19,12,4,26,8,16,7,27,20,13,2,41,52,31,37,47,55,30,40,51,45,33,48,44,49,39,56,34,53,46,42,50,36,29,32]; const EX = [32,1,2,3,4,5,4,5,6,7,8,9,8,9,10,11,12,13,12,13,14,15,16,17,16,17,18,19,20,21,20,21,22,23,24,25,24,25,26,27,28,29,28,29,30,31,32,1]; const PP = [16,7,20,21,29,12,28,17,1,15,23,26,5,18,31,10,2,8,24,14,32,27,3,9,19,13,30,6,22,11,4,25]; const SB = [14,4,13,1,2,15,11,8,3,10,6,12,5,9,0,7,0,15,7,4,14,2,13,1,10,6,12,11,9,5,3,8,4,1,14,8,13,6,2,11,15,12,9,7,3,10,5,0,15,12,8,2,4,9,1,7,5,11,3,14,10,0,6,13,15,1,8,14,6,11,3,4,9,7,2,13,12,0,5,10,3,13,4,7,15,2,8,14,12,0,1,10,6,9,11,5,0,14,7,11,10,4,13,1,5,8,12,6,9,3,2,15,13,8,10,1,3,15,4,2,11,6,7,12,0,5,14,9,10,0,9,14,6,3,15,5,1,13,12,7,11,4,2,8,13,7,0,9,3,4,6,10,2,8,5,14,12,11,15,1,13,6,4,9,8,15,3,0,11,1,2,12,5,10,14,7,1,10,13,0,6,9,8,7,4,15,14,3,11,5,2,12,7,13,14,3,0,6,9,10,1,2,8,5,11,12,4,15,13,8,11,5,6,15,0,3,4,7,2,12,1,10,14,9,10,6,9,0,12,11,7,13,15,1,3,14,5,2,8,4,3,15,0,6,10,1,13,8,9,4,5,11,12,7,2,14,2,12,4,1,7,10,11,6,8,5,3,15,13,0,14,9,14,11,2,12,4,7,13,1,5,0,15,10,3,9,8,6,4,2,1,11,10,13,7,8,15,9,12,5,6,3,0,14,11,8,12,7,1,14,2,13,6,15,0,9,10,4,5,3,12,1,10,15,9,2,6,8,0,13,3,4,14,7,5,11,10,15,4,2,7,12,9,5,6,1,13,14,0,11,3,8,9,14,15,5,2,8,12,3,7,0,4,10,1,13,11,6,4,3,2,12,9,5,15,10,11,14,1,7,6,0,8,13,4,11,2,14,15,0,8,13,3,12,9,7,5,10,6,1,13,0,11,7,4,9,1,10,14,3,5,12,2,15,8,6,1,4,11,13,12,3,7,14,10,15,6,8,0,5,9,2,6,11,13,8,1,4,10,7,9,5,0,15,14,2,3,12,13,2,8,4,6,15,11,1,10,9,3,14,5,0,12,7,1,15,13,8,10,3,7,4,12,5,6,11,0,14,9,2,7,11,4,1,9,12,14,2,0,6,10,13,15,3,5,8,2,1,14,7,4,10,8,13,15,12,9,0,3,5,6,11]; const SH = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1]; function permute(bits, table) { const out = []; for (let i = 0; i < table.length; i++) out.push(bits[table[i] - 1]); return out; } function toBits(bytes) { const bits = []; for (let i = 0; i < bytes.length; i++) { for (let j = 7; j >= 0; j--) bits.push((bytes[i] >> j) & 1); } return bits; } function fromBits(bits) { const out = []; for (let i = 0; i < bits.length; i += 8) { let v = 0; for (let b = 0; b < 8; b++) v = (v << 1) | bits[i + b]; out.push(v); } return out; } function utf8(str) { const out = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } return out; } function toBase64(bytes) { const CH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; let s = ''; for (let i = 0; i < bytes.length; i += 3) { const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2]; s += CH[b0 >> 2]; s += b1 === undefined ? CH[(b0 & 3) << 4] + '==' : b2 === undefined ? CH[((b0 & 3) << 4) | (b1 >> 4)] + CH[(b1 & 15) << 2] + '=' : CH[((b0 & 3) << 4) | (b1 >> 4)] + CH[((b1 & 15) << 2) | (b2 >> 6)] + CH[b2 & 63]; } return s; } function subkeys(keyBytes) { const pc = permute(toBits(keyBytes), PC1); const C = pc.slice(0, 28); const D = pc.slice(28, 56); const keys = []; for (let r = 0; r < 16; r++) { for (let s = 0; s < SH[r]; s++) { C.push(C.shift()); D.push(D.shift()); } keys.push(permute(C.concat(D), PC2)); } return keys; } function encryptBlock(bytes8, keys) { const bits = permute(toBits(bytes8), IP); let L = bits.slice(0, 32); let R = bits.slice(32, 64); for (let r = 0; r < 16; r++) { const x = permute(R, EX).map((b, i) => b ^ keys[r][i]); const sres = []; for (let i = 0; i < 8; i++) { const e6 = x.slice(i * 6, i * 6 + 6); const row = (e6[0] << 1) | e6[5]; const col = (e6[1] << 3) | (e6[2] << 2) | (e6[3] << 1) | e6[4]; const v = SB[i * 64 + row * 16 + col]; for (let b = 3; b >= 0; b--) sres.push((v >> b) & 1); } const f = permute(sres, PP); const next = L.map((b, i) => b ^ f[i]); L = R; R = next; } return fromBits(permute(R.concat(L), FP)); } const keys = subkeys(utf8(String(keyStr)).slice(0, 8)); const bytes = utf8(String(data)); const pad = 8 - (bytes.length % 8); for (let i = 0; i < pad; i++) bytes.push(pad); const ct = []; for (let i = 0; i < bytes.length; i += 8) ct.push.apply(ct, encryptBlock(bytes.slice(i, i + 8), keys)); return toBase64(ct); } switch (type) { case 'sha256': return _sha256hex(a); case 'md5': return MD5(a); case 'rsa-sha256': return _rsa(a, b); case 'rsa-enc-pkcs1': return _rsaenc(a, b); case 'hmac-sha256': return _hmac(a, b); case 'aes-cbc': return _aes(a, b, c); case 'aes-ecb': return _aes(a, b, null, true); case 'aes-cbc-ivp': return _aes(a, b, c, false, 2); case 'aes-cbc-dec': return _aesdec(a, b, false); case 'aes-ecb-dec': return _aesdec(a, b, true); case 'aes-ecb-dec-hex': return _aesdec(a, b, true, true); case 'base64-encode': return _b64(String(a)); case 'base64-decode': return _b64d(a); case 'des-ecb': return _des(a, b); default: return null; } }

}
