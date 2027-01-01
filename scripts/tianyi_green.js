/*
 * 天翼云盘 - 绿色任务 / 每日签到 / 绿色等级权益 青龙脚本
 * cron: 30 8 * * *
 * author: public release
 *
 * ===================== 青龙部署说明 =====================
 * 1. 脚本文件：tianyi_green.js
 * 2. 青龙定时命令：task tianyi_green.js
 * 3. 推荐定时：30 8 * * *
 * 4. Node 依赖：无第三方依赖，仅使用 Node.js 内置模块。
 *
 * ===================== 账号变量一：账号密码模式（沿用仓库格式） =====================
 * 变量名：tyyp_account（Node 环境变量 TYYP_ACCOUNT / TYYP 兼容）
 * 格式：账号;密码
 * 多账号：以 # 或换行分隔（密码本身可含 &，脚本不会按 & 拆分密码）
 * 示例：
 *   18900000000;password1
 *   18900000001;pass&word2
 * 说明：脚本会先查本地缓存 sessionKey；缓存失效才用账号密码重新登录。
 * 设备信任：每个账号固定 deviceId + DEVICEID/GUID cookie，重登时复用，降低二次设备校验。
 * 注意：不要删除 /ql/data/tianyi_green_cache.json，清空缓存等于丢掉信任设备。
 *
 * ===================== 青龙账号变量二：sessionKey 模式，最稳 =====================
 * 变量名：TY_GREEN
 * 格式：备注#sessionKey
 * 可选增强格式：备注#sessionKey#sessionSecret
 * 多账号：一行一个，或用 & 分隔。
 * 示例：
 *   账号1#xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
 *   账号2#yyyyyyyy-yyyy-yyyy-yyyy-yyyyyyyyyyyy
 *   账号3#sessionKey#sessionSecret
 * 说明：已登录 APP / 模拟器后提取 sessionKey，脚本每天直接复用；带 sessionSecret 时可尝试云盘存储签到。
 *
 * ===================== 验证码续跑 =====================
 * 变量名：TYYP_CAPTCHA
 * 格式：账号#验证码
 * 多账号：账号1#验证码1&账号2#验证码2
 * 用法：脚本提示普通验证码时，填入本变量后手动运行一次；登录成功缓存后清空本变量。
 * 说明：如果青龙已有 OCR_SERVER，脚本会先尝试自动识别验证码；失败后才提示手动填写。
 *
 * ===================== 短信续跑 =====================
 * 变量名：TYYP_SMS
 * 格式：账号#短信验证码
 * 多账号：账号1#短信验证码1&账号2#短信验证码2
 * 用法：脚本提示已发送短信验证码后，填入本变量并手动运行一次；登录成功缓存后清空本变量。
 *
 * ===================== 短信交互输入（推荐手动运行时） =====================
 * 在终端手动运行 node tianyi_green.js 时，账号密码登录触发短信二次验证后，
 * 脚本会暂停并等待你在终端输入短信验证码，输入后在同一次运行中继续登录，
 * 不用再填 TYYP_SMS、也不用重跑。
 * 默认自动判断：只有 stdin/stdout 是终端(TTY)时才等待输入；青龙定时任务不是
 * 终端，不会挂住等输入，仍走上面的 TYYP_SMS 续跑方式。
 * 可选变量：TYYP_INTERACTIVE_SMS=auto|1|0（1=强制等待，0=关闭）
 *           TYYP_SMS_WAIT_SECONDS=300（等待秒数，30-600，默认300）
 * 注意：青龙网页端手动运行通常没有可输入的终端，不要在青龙里强制设为1。
 * 输出中的手机号全部隐藏为 ***********，不显示任何一位数字。
 *
 * ===================== 脚本配置 =====================
 * 可用青龙变量覆盖：TY_GREEN_TRY_ALL / TY_GREEN_MAX_DO_PER_TASK / TY_GREEN_TASK_TYPES
 * TYYP_INTERVAL_MIN / TYYP_INTERVAL_MAX / TYYP_NOTIFY / TYYP_CACHE_FILE
 * TY_GREEN_LOG_PENDING_TASKS / TY_GREEN_LOG_COMPLETED_TASKS / TY_GREEN_LOG_EACH_TASK_ATTEMPT
 * 没有设置环境变量时使用 SCRIPT_CONFIG 默认值。
 *
 * ===================== sessionKey 获取说明 =====================
 * 可使用自行抓包、扫码登录助手或其他方式获取 sessionKey。
 * 如果只有 sessionKey，脚本可以跑绿色体系任务；如果有 sessionSecret，云盘存储签到更完整。
 */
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
