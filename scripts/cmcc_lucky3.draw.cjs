'use strict';
// cmcc 幸运三日签·本地真抽器：从 scripts/cmcc_sign.js 抽取 coc3/抽奖函数，注入真实 Request 直接跑抽奖链路。
// 不跑签到、不跑主站流程、不写呆呆面板状态；凭证用 autoLogin 传参现场换票，cookie 用抓包的整串 jar。
// 用法：node cmcc_lucky3.draw.cjs --autologin <autoLogin传参JSON路径> --jar <整串cookie文件或字符串> [--max 8] [--pools 17788,17789,17790]

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const vm = require('node:vm');

// ---------- 参数 ----------
function argOf(name, fallback) {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : fallback;
}
const autologinPath = argOf('--autologin');
if (!autologinPath) { console.error('缺少 --autologin <autoLogin传参JSON路径>'); process.exit(1); }
const autologin = JSON.parse(fs.readFileSync(path.resolve(autologinPath), 'utf8'));
const jarArg = argOf('--jar', '');
const jar = jarArg && fs.existsSync(jarArg) ? fs.readFileSync(path.resolve(jarArg), 'utf8').trim() : String(jarArg || '').trim();
if (!jar) { console.error('缺少 --jar <整串cookie>'); process.exit(1); }
const DRAW_MAX = Number(argOf('--max', 8)) || 8;
const POOLS = String(argOf('--pools', '17788:累签第2日,17789:累签第3日,17790:每满3签'))
    .split(',').map(t => { const i = t.search(/[:：]/); return { id: Number(i < 0 ? t : t.slice(0, i)), name: i < 0 ? `奖池${t}` : t.slice(i + 1).trim() }; });

// ---------- 呆呆面板取账号侧信息（userAgent 等；autoLogin 传参也可直接给面板 env 值） ----------
const PANEL = (() => {
    try { return JSON.parse(fs.readFileSync(path.join(__dirname, '../tmp/daidai_config.json'), 'utf8')); }
    catch { return null; }
})();

// ---------- 真实 Request：语义对齐主脚本封装（body 对象转 JSON、_respType=all 回 {body,headers}） ----------
function request(options) {
    return new Promise((resolve, reject) => {
        options = options && options.url ? options : { url: options };
        const method = (options._method || options.method || ('body' in options ? 'post' : 'get')).toUpperCase();
        const timeout = options._timeout || 15000;
        let body = options.body;
        const headers = Object.assign({}, options.headers || {});
        if (body && typeof body === 'object') {
            body = JSON.stringify(body);
            headers['Content-Type'] = headers['Content-Type'] || headers['content-type'] || 'application/json';
        }
        const u = new URL(options.url);
        const lib = u.protocol === 'https:' ? https : require('node:http');
        const req = lib.request({
            hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname + u.search, method,
            headers: Object.assign({}, headers, body ? { 'Content-Length': Buffer.byteLength(body) } : {}),
            timeout,
        }, res => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => {
                const text = Buffer.concat(chunks).toString('utf8');
                if (options._respType === 'all') return resolve({ body: text, headers: res.headers, status: res.statusCode });
                let parsed = text;
                try { parsed = JSON.parse(text); } catch { /* 保留原文 */ }
                resolve(parsed);
            });
        });
        req.on('timeout', () => req.destroy(new Error(`请求超时： ${options.url}`)));
        req.on('error', reject);
        if (body) req.write(body);
        req.end();
    });
}

// ---------- 从主脚本抽取函数（与 cmcc_lucky3.test.cjs 同一套路） ----------
const source = fs.readFileSync(path.join(__dirname, 'cmcc_sign.js'), 'utf8');
function extract(name) {
    const match = new RegExp(`^(?:async )?function ${name}\\(`, 'm').exec(source);
    if (!match) throw new Error(`缺少函数 ${name}`);
    const end = source.indexOf('\n}', match.index);
    if (end <= match.index) throw new Error(`缺少函数结束边界 ${name}`);
    return source.slice(match.index, end + 2);
}
const NAMES = ['coc3Headers', 'coc3Post', 'pickSetCookie', 'coc3Uuid', 'coc3Cred',
    'l3PoolCount', 'l3WasmParams', 'l3CookieOf', 'l3Draw', 'gioUserUuid'];
// l3GdpCookie 源码里是单行函数，extract 的 `\n}` 边界会吞掉后续 getEnv 顶层行 → 在 vm 里手工补定义
const EXTRA_CODE = "function l3GdpCookie(phone) { return L3_GDP_COOKIE_ENV || 'gdp_user_id=' + gioencStr(gioUserUuid(phone || 'l3-anon')); }";
const context = vm.createContext({
    Request: request,
    $: {
        log: t => console.log(typeof t === 'string' ? t : JSON.stringify(t)),
        wait: async ms => new Promise(r => setTimeout(r, ms)),
        toObj: (s, fallback) => { try { return typeof s === 'string' ? JSON.parse(s) : s; } catch { return fallback; } },
        toStr: JSON.stringify,
        getdata: key => (key === 'cmcc_lucky3_jar_at' ? 0 : undefined),   // 手填 jar 按未超期处理
        setdata: () => true,
    },
    // 主脚本常量（与源码同步）
    SEED_BASE: 'https://dev.coc.10086.cn/coc3/coc3-market-activity',
    SEED_LOGIN_API: 'https://dev.coc.10086.cn/coc3/gr/login/ssoRights',
    SEED_PAGE_URL: 'https://dev.coc.10086.cn/coc3/canvas/rightsmarket-h5-canvas/online/2026dmycj?pageRecorded=true',
    SEED_CHANNEL: 'P00000011939',
    USER_AGENT: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.5.2/CMCCIT',
    L3_PAGE_URL: 'https://dev.coc.10086.cn/coc3/canvas/rightsmarket-h5-canvas/online/26xysrqtybld',
    L3_DRAW_REFER: '264xysrqtybld',
    L3_DRAW_REFERER: 'https://dev.coc.10086.cn/coc3/canvas/rightsmarket-h5-canvas/online/26xysrqtybld?pageRecorded=true',
    L3_DRAW_WTAC_MAP: { 17788: 'P00000008211_', 17789: 'P00000001090_', 17790: 'P00000001090_' },
    L3_DRAW_WTAC: 'P00000001090_',
    L3_RISK_P3_ENV: process.env.CMCC_LUCKY3_RISK_P3 || '',
    L3_ZW_ENV: '',
    L3_JAR_ENV: jar,
    L3_JAR_AT_KEY: 'cmcc_lucky3_jar_at',
    UT_TTL: 30 * 60 * 1000,
    L3_GDP_COOKIE_ENV: '',
    TOOLS_API: process.env.TOOLS_API || 'http://127.0.0.1:8787',
    TOOLS_API_TOKEN: process.env.TOOLS_API_TOKEN || (() => {
        const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, '../tools/shared/config.json'), 'utf8'));
        return cfg.token || cfg.apiToken || '';
    })(),
    coc3CredMemo: { ticket: '', token: '', err: '' },
    splitJar: jarStr => String(jarStr || '').split(/;\s*/).filter(Boolean),   // 与源码 splitJar 同实现
});
// 源码常量里带引号转义的特殊形态单独拷（gioencStr 用了字符转义）
context.gioencStr = s => 'gioenc-' + String(s).split('').map(c => 'AaZz@{'.includes(c) ? c : String.fromCharCode(c.charCodeAt(0) ^ 1)).join('').replace(/,/g, '%2C');
const api = new vm.Script(`${NAMES.map(extract).join('\n')}\n${EXTRA_CODE}\n;({${NAMES.join(',')}});`, {
    filename: 'cmcc_sign.extracted.draw.vm.js',
}).runInContext(context, { timeout: 3000 });

// ---------- 主流程 ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
const randomInt = (a, b) => Math.floor(a + Math.random() * (b - a + 1));

async function refreshTicket() {
    // 本地网关 /api/cmcc/refresh：autoLogin 传参原样进 → Set-Cookie 里的会话票据出
    const u = new URL(`${context.TOOLS_API}/api/cmcc/refresh`);
    const payload = JSON.stringify(autologin);
    const lib = u.protocol === 'https:' ? https : require('node:http');
    const raw = await new Promise((resolve, reject) => {
        const req = lib.request({
            hostname: u.hostname, port: u.port || (u.protocol === 'https:' ? 443 : 80), path: u.pathname, method: 'POST',
            headers: { 'content-type': 'application/json', 'x-token': context.TOOLS_API_TOKEN, 'Content-Length': Buffer.byteLength(payload) },
            timeout: 30000,
        }, res => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        });
        req.on('timeout', () => req.destroy(new Error('refresh 超时')));
        req.on('error', reject);
        req.write(payload); req.end();
    });
    const j = (() => { try { return JSON.parse(raw); } catch { return null; } })();
    if (!j || !j.token) throw new Error(`换票失败：${String(raw).slice(0, 200)}`);
    return j;
}

(async () => {
    console.log('== ① 换票（autoLogin 重放，本地网关）==');
    const refreshed = await refreshTicket();
    // 主脚本 refreshAppTokenFromApi 的语义：user.token = r.token（整串 Set-Cookie），coc3Cred 拿整串当 ticket
    const ticket = String(refreshed.token || '').trim();
    if (!ticket || !/JSESSIONID=/.test(ticket)) { console.error('换票响应里没有 JSESSIONID：', ticket.slice(0, 120)); process.exit(1); }
    console.log(`✓ 新票据（${ticket.length} 字符，cellNum=${refreshed.cellNumMode}，phone=${refreshed.phone}）`);

    console.log('== ② ticket 现签 phone ==');
    const user = { token: ticket, userAgent: undefined };
    const signed = await api.coc3Cred(user);
    if (!signed.token) { console.error(`✗ ticket 签不出 phone：${signed.err}`); process.exit(1); }
    const cred = signed.token;

    console.log('== ③ 奖池次数 ==');
    const open = [];
    for (const p of POOLS) {
        const c = await api.l3PoolCount(cred, p.id);
        if (!c.ok) console.log(`· ${p.name}(${p.id}) 查询失败: ${c.why}`);
        else { console.log(`· ${p.name}(${p.id}): ${c.n} 次`); if (c.n > 0) open.push({ id: p.id, name: p.name, n: c.n }); }
        await sleep(randomInt(300, 700));
    }
    const free = open.reduce((a, x) => a + x.n, 0);
    if (!free) { console.log('没有可用抽奖次数，结束'); return; }

    console.log(`== ④ 代抽（共 ${Math.min(free, DRAW_MAX)} 发）==`);
    const sess = { jsessionid: '' };   // 连抽共用一次会话：上一发响应下发的 JSESSIONID 回带下一发
    let left = DRAW_MAX;
    const results = [];
    for (const x of open) {
        for (let i = 0; i < x.n && left > 0; i++, left--) {
            const d = await api.l3Draw(cred, x, '', '', sess);
            if (!d.ok) { console.log(`✗ ${x.name}: ${d.why}（后续中断）`); left = 0; break; }
            const line = `${x.name} → ${d.won ? `中奖:${d.prize}` : `回${d.code}${d.msg ? `(${d.msg.slice(0, 20)})` : ''}`}${d.risk ? ' [risk]' : ''}${d.noP3 ? ' [无gr-risk-p3]' : ''}`;
            results.push(line); console.log(`· ${line}`);
            await sleep(randomInt(800, 1600));
        }
        if (!left) break;
    }
    console.log('== 结果 ==');
    console.log(results.join('\n') || '（未发抽奖请求）');
})().catch(e => { console.error('FAILED:', e && (e.stack || e.message) || e); process.exit(1); });
