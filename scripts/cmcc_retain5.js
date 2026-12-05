/**
 * 脚本名称：移动领5元话费
 * 活动规则：中国移动 App「领5元话费」H5 —— 原生留存活动 nativeRetain（活动号 1026101320）
 *           授权上报 → 授权状态校验 → 领取资格校验 → 领取话费 → 领取状态复查
 * 脚本说明：全自动、本地零加密。凭证沿用「中国移动七日夺宝」的换票机制：
 *           从 cmcc_data 读大网票据/会话 uid（cmcc_sign 换票时写入），没有再走 @tools 网关用
 *           autoLogin 重放换票 —— 不实现分析报告里的短信验证码登录与原生加密。
 *           活动会话（HLWHD_SESSION_TOKEN）在脚本内用大网票据走 /qwhdsso SSO 换票取得。
 * 环境变量：cmcc_autologin_data(由 cmcc_sign 抓) / cmcc_data(大网票据，cmcc_sign 写入)
 *           / @tools.address / @tools.token / cmcc_retain5_phone(兜底手机号) / cmcc_retain5_debug
 * 更新时间：2026-12-03
 *
 * ---------- 边界处理（对齐分析报告 syncAndClaim）----------
 *   重复领取：cardStatus 已领 → ALREADY_CLAIMED；领取后复查状态确认落地，幂等账本防重复提交
 *   条件未满足：callGrant!==true → AUTHORIZATION_PENDING；cardStatus 字段不全 → ELIGIBILITY_UNAVAILABLE
 *   活动未开启：state/cardStatus 命中活动未开始/已结束/未配置 → ACTIVITY_NOT_OPEN
 *   奖励发放失败：redeemAuthPrize 非成功码 → 不盲目重试（副作用接口），复查状态如实提示
 *   其它：无库存 NO_STOCK / 账号不符 ACCOUNT_MISMATCH / 会话失效 SESSION_EXPIRED / 风控 RISK_BLOCKED / 并发 IN_PROGRESS
 *
 * ------------------ Surge 配置 ------------------
 * [Script]
 * 移动领5元话费 = type=cron,cronexp="12 8 * * *",wake-system=1,timeout=600,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_retain5.js,script-update-interval=0
 *
 * ------------------- Loon 配置 -------------------
 * [Script]
 * cron "12 8 * * *" script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_retain5.js, timeout=600, tag=移动领5元话费
 *
 * --------------- Quantumult X 配置 ---------------
 * [task_local]
 * 12 8 * * * https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_retain5.js, tag=移动领5元话费, img-url=https://raw.githubusercontent.com/jy0703/scripts/main/icons/cmcc.png, enabled=true
 */

const $ = new Env('移动领5元话费');
$.is_debug = isOn(getEnv('cmcc_retain5_debug', 'is_debug'));
$.Messages = [];
$.daidaiTasks = [];

// 活动域与接口（nativeRetain 四接口，鉴权靠 SSO 换来的 HLWHD_SESSION_TOKEN + login-check:1）
const BASE = 'https://wx.10086.cn';
const RETAIN_API = BASE + '/hlwyxhdhub/api/nativeRetain';
const RETAIN_ENTRY = (no) => `${BASE}/hlwyxhdhub/act-nativeRetain/${no}`;
const REPORT_URL = 'https://client.app.coc.10086.cn/biz-orange/DN/call/cson/appinfo/isCallGrant';
const ACTIVITY_NO = String(getEnv('cmcc_retain5_activity') || '1026101320');
const API = {
    state: RETAIN_API + '/getNativeInfo',
    account: RETAIN_API + '/userInfo',
    cardStatus: RETAIN_API + '/getCardStatus',
    claim: RETAIN_API + '/redeemAuthPrize',
};
// 换票网关：与 cmcc_sign / cmcc_sevenday_prize 共用同一份配置
const TOOLS_API = (getEnv('TOOLS_API', '@tools.address') || '').replace(/\/+$/, '');
const TOOLS_API_TOKEN = getEnv('TOOLS_API_TOKEN', '@tools.token') || '';
const AUTOLOGIN_KEY = 'cmcc_autologin_data';
const LEDGER_KEY = 'cmcc_retain5_ledger';   // 当日领取账本：只防重复提交，落地以服务端 cardStatus 为准
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.5.8/CMCCIT';

let claimRunning = false;
const SUCCESS_CODES = new Set(['0', '000000']);

// ---------- 工具函数 ----------
function isOn(v) { return v === true || v === 'true' || v === 1 || v === '1'; }
function shortMsg(v, max = 44) {
    const t = String(v || '').replace(/错误码:\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
    return t.length > max ? t.slice(0, max) + '…' : t;
}
function randomInt(min, max) { return Math.floor(Math.random() * (max - min + 1)) + min; }
function getEnv(...keys) {
    for (let key of keys) {
        var value = $.isNode() ? process.env[key] || process.env[key.toUpperCase()] || process.env[key.toLowerCase()] || $.getdata(key) : $.getdata(key);
        if (value) return value;
    }
}
function debug(content, title = 'debug') {
    if (!$.is_debug) return;
    $.log(`\n----- ${title} -----\n${typeof content === 'string' ? content : $.toStr(content)}\n----- ${$.time('HH:mm:ss')} -----\n`);
}
async function Request(options) {
    try {
        options = options.url ? options : { url: options };
        const _method = options?._method || options?.method || ('body' in options ? 'post' : 'get');
        const _respType = options?._respType || 'body';
        const _timeout = options?._timeout || 15000;
        if ((_method.toLowerCase() === 'post' || _method.toLowerCase() === 'put') && options.body && typeof options.body === 'object') {
            options.body = JSON.stringify(options.body);
            options.headers = options.headers || {};
            if (!options.headers['Content-Type'] && !options.headers['content-type']) options.headers['Content-Type'] = 'application/json';
        }
        const _http = [
            new Promise((_, reject) => setTimeout(() => reject(`❌ 请求超时： ${options['url']}`), _timeout)),
            new Promise((resolve, reject) => {
                debug(options, '[Request]');
                const opts = Object.assign({}, options);
                delete opts._respType; delete opts._timeout; delete opts._method; delete opts._authorization;
                $[_method.toLowerCase()](opts, (error, response, data) => {
                    debug(response, '[response]');
                    error && $.log($.toStr(error));
                    if (_respType !== 'all') resolve($.toObj(response?.[_respType], response?.[_respType]));
                    else resolve(response);
                });
            })
        ];
        return await Promise.race(_http);
    } catch (err) { $.logErr(err); }
}
async function sendMsg(message) {
    if (!message) return;
    try {
        if ($.isNode()) {
            let notify;
            try { notify = require('./sendNotify'); } catch (e) { notify = require('./utils/sendNotify'); }
            await notify.sendNotify($.name, message);
        } else $.msg($.name, '', message);
    } catch (e) { $.log(`\n\n----- ${$.name} -----\n${message}`); }
}

// ---------- 凭证：沿用七日签到的换票机制（本地零加密） ----------
async function gatewayTools(path, body) {
    if (!TOOLS_API) throw new Error('未填 @tools.address（boxjs「取凭证网关(tools)」分区）');
    if (!TOOLS_API_TOKEN) throw new Error('填了 @tools.address 但没填 @tools.token');
    return await Request({
        url: `${TOOLS_API}${path}`, method: 'post',
        headers: { 'content-type': 'application/json', 'x-token': TOOLS_API_TOKEN },
        body, _timeout: 30000,
    });
}

// cmcc_data 里找「中国移动签到」换票时存下的账号（含大网票据 token / userCheckId / 省市区）
function pickAccount() {
    const arr = $.toObj($.getdata('cmcc_data'), []) || [];
    const hits = (Array.isArray(arr) ? arr : []).filter(u => u && (u.token || u.sessionUid || u.userToken));
    if (!hits.length) return null;
    if (hits.length > 1) $.log(`[凭证] cmcc_data 里有 ${hits.length} 个可用账号，先用第一个`);
    return hits[0];
}
// 换到的新票据写回 cmcc_data：下次运行直接复用有效票，不必再顶号。
// 只在 autoLogin 重放成功后调用；失败只记日志，不影响本次领取。
function persistTicket(u) {
    if (!u || !u.token) return;
    try {
        const arr = $.toObj($.getdata('cmcc_data'), []) || [];
        if (!Array.isArray(arr) || !arr.length) { $.log('[凭证] cmcc_data 为空，新票据未写回'); return; }
        const wanted = String(u.userCheckId || '');
        const ph = phoneOf(u);
        const hit = (wanted && arr.find(x => x && String(x.userCheckId || '') === wanted))
            || (ph && arr.find(x => x && phoneOf(x) === ph))
            || arr.find(x => x && String(x.token || '') === String(u.token || ''))
            || arr[0];
        if (!hit) return;
        for (const k of ['token', 'sessionUid', 'userCheckId', 'provinceCode', 'cityCode']) {
            if (u[k] !== undefined && u[k] !== '') hit[k] = u[k];
        }
        delete hit.jwt;                    // 旧 jwt 属于已作废的会话
        hit.jar_at = Date.now();
        $.setdata(JSON.stringify(arr), 'cmcc_data');
        $.log(`[凭证] 新大网票据已写回 cmcc_data（${hit.userName || '尾号 ' + String(ph || '').slice(-4)}）`);
    } catch (e) {
        $.log(`[凭证] 写回 cmcc_data 失败（不影响本次领取）：${shortMsg(e.message || e)}`);
    }
}

function phoneOf(user) {
    const direct = String(getEnv('cmcc_retain5_phone') || '').replace(/\D/g, '');
    const fromHex = (() => { try { return BigInt('0x' + String(user.userCheckId)).toString(); } catch (e) { return ''; } })();
    for (const p of [String(user.phone || ''), fromHex, direct]) if (/^1\d{10}$/.test(p)) return p;
    return '';
}

// 大网票据（含 JSESSIONID）——SSO 换票的入参。先用 cmcc_data 现成的，没有再走网关用 autoLogin 重放换
// force=true：跳过「复用」，强制走 autoLogin 重放。cmcc_data 里那张票过期/被顶时必须用这个——
// 否则 account.token 里有 JSESSIONID 就直接 return account，调用方拿到的是同一张死票，重试没有任何意义。
async function fetchNativeTicket(account, autologin, force) {
    if (!force && account && account.token && /JSESSIONID/i.test(String(account.token))) {
        $.log('[凭证] 复用 cmcc_data 里的大网票据（不顶号）');
        return account;
    }
    if (!autologin || !autologin.url || !autologin.body) {
        throw new Error(force
            ? 'cmcc_data 里的大网票据已过期，且没有 cmcc_autologin_data 可重放：在「中国移动签到」插件开「捕获 autoLogin」进一次 App'
            : 'cmcc_data 里没有大网票据，也没有 cmcc_autologin_data 可重放：在「中国移动签到」插件开「捕获 autoLogin」进一次 App');
    }
    let r = null, why = '';
    for (let attempt = 1; attempt <= 3; attempt++) {
        try { r = await gatewayTools('/api/cmcc/refresh', autologin); }
        catch (e) { r = null; why = String(e.message || e); }
        if (r && (r.token || r.sessionUid)) {
            $.log(`[凭证] 用 autoLogin 重放换到大网票据（本次会顶掉 App 当前登录）`);
            return Object.assign({}, account || {}, r);
        }
        why = why || String((r && (r.error || r.message)) || '响应为空');
        if (/2141\d\d/.test(why) || /接口不存在|404/.test(why)) break;
        if (attempt < 3) await $.wait(1000 * attempt);
    }
    if (/214103/.test(why)) throw new Error(`${why} —— 短时间换票太频繁被风控，去 App 过一次人脸后再跑`);
    throw new Error(`换大网票据失败：${why}`);
}

// User-Token：report(isCallGrant) 尽力上报用，非领取判据。cmcc_data 现成的优先，没有走网关换
async function fetchUserToken(account, autologin) {
    if (account && account.userToken) return String(account.userToken);
    try {
        const body = Object.assign({}, autologin || {}, account && account.sessionUid ? { sessionUid: account.sessionUid } : {});
        const t = await gatewayTools('/api/cmcc/usertoken', body);
        if (t && t.userToken) return String(t.userToken);
    } catch (e) { $.log(`[凭证] User-Token 换取跳过：${shortMsg(e.message || e)}`); }
    return '';
}

// ---------- 脚本内 SSO 换票：大网票据 → 活动会话（移植自 cmcc_sign.exchangeSession） ----------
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
function cookieHeader(jar) { return Object.keys(jar).map(k => `${k}=${jar[k]}`).join('; '); }
function hasSessionToken(jar) { return Object.keys(jar).some(k => /SESSION_TOKEN$/i.test(k)); }
function assertSafeUrl(url) {
    const host = (/^https:\/\/([^/?#]+)/i.exec(url || '') || [])[1];
    if (!host || host.toLowerCase() !== 'wx.10086.cn') throw new Error(`SSO 跳转地址异常，已拒绝访问: ${url}`);
}
function baseHeaders(jar) {
    const h = { accept: '*/*', 'content-type': 'application/json;charset=UTF-8', 'user-agent': UA, 'accept-language': 'zh-CN,zh-Hans;q=0.9' };
    const ck = cookieHeader(jar);
    if (ck) h.Cookie = ck;
    return h;
}
function apiHeaders(ctx, extra) {
    return Object.assign(baseHeaders(ctx.jar), {
        origin: BASE, referer: ctx.referer, 'login-check': '1', 'x-requested-with': 'XMLHttpRequest',
    }, extra || {});
}
async function exchangeSession(user) {
    const jar = {};
    const actUrl = RETAIN_ENTRY(ACTIVITY_NO);
    // ① 登录中转页取一次性 sid
    const page = await Request({ url: `${BASE}/qwhdsso/login?dlwmh=true&actUrl=${encodeURIComponent(actUrl)}`, headers: baseHeaders(jar), _respType: 'all', _timeout: 30000 });
    takeCookies(jar, page && page.headers);
    const sid = /loginPath\s*=\s*'([^']+)'/.exec((page && page.body) || '');
    if (!sid) throw new Error('登录页未返回 sid，SSO 入口可能已变更');
    const loginUrl = `${BASE}/qwhdsso${sid[1]}`;
    // 每次发都按「当前」账号字段重建 body：换票后 userCheckId / 省市区可能变，不能吃第一次的快照
    const mkBody = (extra) => Object.assign({
        provinceCode: user.provinceCode || '731', cityCode: user.cityCode || '0731',
        userCheckId: String(user.userCheckId || ''), carrierOperator: user.carrierOperator || '002',
        appVersionCode: user.appVersionCode || '12.5.8', took: randomInt(120, 900),
    }, extra || {});
    if (!String(user.userCheckId || '')) throw new Error('账号缺 userCheckId，无法走 SSO 换票');
    const login = (extra) => Request({ url: loginUrl, method: 'post', headers: baseHeaders(jar), body: mkBody(extra), _timeout: 30000 });
    // ② jwt 续期（有则同发），失败回落票据引导
    let resp = null;
    if (user.jwt) {
        resp = await login({ jwtToken: user.jwt, token: user.token || '' });
        if (!(resp && resp.code === 'SUCCESS')) resp = null;
        else $.log('[SSO] jwt 续期成功');
    }
    if (!resp) {
        if (!user.token) throw new Error('没有可用的大网票据，SSO 换票无法进行');
        resp = await login({ jwtToken: null, token: user.token });
        if (!(resp && resp.code === 'SUCCESS')) {
            // 复用的票据过期/被顶：必须「强制」走 autoLogin 重放换新票。
            // 这里不能调非强制分支——cmcc_data 里那张旧票还在，会被原样返回，重试等于拿同一张死票再打一次
            // （旧版就是这个坑：日志连打两行「复用…不顶号」，然后报「APP登录状态已过期」）。
            $.log(`[SSO] 大网票据已失效（${shortMsg(resp && (resp.msg || resp.message))}），改用 autoLogin 重新换票`);
            const fresh = await fetchNativeTicket(user, getEnv(AUTOLOGIN_KEY) ? $.toObj(getEnv(AUTOLOGIN_KEY), null) : null, true);
            if (fresh && fresh.token) {
                for (const k of ['token', 'sessionUid', 'userCheckId', 'provinceCode', 'cityCode']) {
                    if (fresh[k] !== undefined && fresh[k] !== '') user[k] = fresh[k];
                }
                delete user.jwt;          // 旧 jwt 属于已作废的会话，不能和新票混着发
                persistTicket(user);      // 写回 cmcc_data：下次直接复用这张有效票
                resp = await login({ jwtToken: null, token: user.token });
            }
        }
        if (!(resp && resp.code === 'SUCCESS')) {
            const why = shortMsg(resp && (resp.msg || resp.message));
            throw new Error(/过期|重新登录/.test(why)
                ? `appTokenLogin 失败：${why} —— cmcc_data 票据已过期，autoLogin 重放也没换到新票（检查 cmcc_autologin_data 是否太旧，或在 App 里重进一次触发捕获）`
                : `appTokenLogin 失败：${why}`);
        }
    }
    const data = resp.data || {};
    if (data.jwt) { user.jwt = data.jwt; }
    // ③ 访问带 token 的活动页，302 下发 HLWHD_SESSION_TOKEN（不跟随重定向，否则 Set-Cookie 被吞）
    assertSafeUrl(data.url);
    const act = await Request({ url: data.url, headers: Object.assign(baseHeaders(jar), { referer: actUrl }), _respType: 'all', followRedirect: false, _timeout: 30000 });
    takeCookies(jar, act && act.headers);
    if (act && act.statusCode >= 400) throw new Error(`活动页访问失败: HTTP ${act.statusCode}`);
    if (!hasSessionToken(jar)) $.log(`[SSO] ⚠️ 未取得会话令牌（环境可能吞了 302 Set-Cookie）`);
    return { jar, referer: data.url };
}

// ---------- 活动接口：查询重试 / 结果解析 / 异常映射 ----------
const RETRY_CODES = new Set(['203', '429', '500', '502', '503', '504']);
function retryable(out) {
    if (!out) return true;
    const c = String(out.code || '');
    return RETRY_CODES.has(c) || /太火爆|稍后再试|系统繁忙|服务异常/.test(String(out.msg || out.message || ''));
}
async function retainQuery(ctx, url, method, body, opt = {}) {
    const max = Math.max(1, Math.min(4, Number(opt.max || 3)));
    const gap = Math.max(100, Math.min(5000, Number(opt.gap || 1200)));
    let last = null, err = '';
    for (let i = 1; i <= max; i++) {
        try {
            const out = await Request({ url, method, headers: apiHeaders(ctx), body: body ? JSON.stringify(body) : undefined, _timeout: 20000 });
            if (!retryable(out)) return out;
            last = out; err = `${out.code} ${shortMsg(out.msg || out.message)}`;
        } catch (e) { err = shortMsg(e.message || e, 120); }
        if (i < max) { $.log(`[重试 ${i}/${max - 1}] ${url.split('/').pop()}：${err} → ${gap * i}ms`); await $.wait(gap * i); }
    }
    return last;
}
// 结果解析（对齐分析报告 resultFrom）：retCode/code、retDesc/msg/message、rspBody/data
function resultFrom(resp) {
    if (!resp || typeof resp !== 'object') return { ok: false, code: 'UNREADABLE', message: '接口未返回可解析数据', data: {} };
    const code = String(resp.retCode !== undefined ? resp.retCode : resp.code !== undefined ? resp.code : '');
    const message = String(resp.retDesc || resp.msg || resp.message || '');
    const ok = SUCCESS_CODES.has(code);
    return { ok, code, message, data: parseData(resp.rspBody !== undefined ? resp.rspBody : resp.data) };
}
function parseData(v) { if (typeof v === 'string') { try { return JSON.parse(v); } catch (e) { return {}; } } return v || {}; }
// 活动未开启/已结束/未配置
function isActivityClosed(code, msg) {
    return /ACTIVITY_NOT|NOT_START|ENDED|ACTIVITY_END|活动未开始|活动未开启|活动已结束|活动不存在|活动已下线|不在活动时间/i.test(String(code || '') + ' ' + String(msg || ''));
}
// 异常码 → 人话提示（分析报告 3.2 异常清单）
function explainCode(code, msg) {
    const c = String(code || '');
    const known = {
        '0': '成功', '000000': '成功', '40': '会话/票据被拒', '410000': '登录态失效',
        '203': '活动太火爆被限流', '429': '请求过于频繁',
        '214100': 'App 侧风控要求验证', '214101': '风控拦截', '214200': '风控拦截', '214300': '风控拦截',
        '312022': '风控拦截', '312027': '风控拦截',
    };
    return `${c}${known[c] ? '（' + known[c] + '）' : ''}${msg ? ' ' + shortMsg(msg) : ''}`;
}

// ---------- 幂等账本 ----------
function ledgerRead() {
    const x = $.toObj($.getdata(LEDGER_KEY) || '', null);
    return x && typeof x === 'object' ? x : {};
}
function ledgerSubmittedToday(today) {
    const l = ledgerRead();
    return l.date === today && l.activity === ACTIVITY_NO && l.submitted === true;
}
function ledgerMarkSubmitted(today, extra) {
    $.setdata($.toStr(Object.assign({ date: today, activity: ACTIVITY_NO, submitted: true, at: new Date().toISOString() }, extra || {})), LEDGER_KEY);
}
function todayBj() {
    const t = new Date(Date.now() + 8 * 3600 * 1000);
    return t.getUTCFullYear() + String(t.getUTCMonth() + 1).padStart(2, '0') + String(t.getUTCDate()).padStart(2, '0');
}

// 授权上报（分析报告 report/isCallGrant）：尽力而为，用 User-Token 明文尝试；失败不阻断，
// 授权的真实判据是 getNativeInfo 返回的 callGrant —— 不模拟原生加密、不伪造授权结果。
async function reportGrant(userToken) {
    if (!userToken) return;
    try {
        const r = await Request({
            url: REPORT_URL, method: 'post',
            headers: { 'content-type': 'application/json', 'user-agent': UA, 'accept': '*/*', Cookie: `User-Token=${userToken}` },
            body: JSON.stringify({ isCallGrant: true }), _timeout: 15000,
        });
        $.log(`[授权上报] ${shortMsg(JSON.stringify(r))}`);
    } catch (e) { $.log(`[授权上报] 跳过：${shortMsg(e.message || e)}`); }
}

// ---------- 领取主流程（对齐分析报告 syncAndClaim） ----------
async function syncAndClaim(ctx, user) {
    if (claimRunning) return say({ ok: false, code: 'IN_PROGRESS', message: '正在领取，请稍候。' });
    claimRunning = true;
    try {
        // ① 授权上报（尽力）
        await reportGrant(user.userToken || '');

        // ② 授权状态校验：getNativeInfo
        const st = await retainQuery(ctx, API.state, 'GET', null);
        const state = resultFrom(st);
        if (isActivityClosed(state.code, state.message)) return say({ ok: false, code: 'ACTIVITY_NOT_OPEN', message: `活动未开启或已结束：${state.message || state.code}` });
        if (!state.ok) return say({ ok: false, code: state.code || 'STATE_FAILED', message: `查授权状态失败：${explainCode(state.code, state.message)}` });
        if (state.data.callGrant !== true) return say({ ok: false, code: 'AUTHORIZATION_PENDING', message: '暂未确认授权：请先在手机 App「领5元话费」页完成授权后重试。' });
        $.log('[领取] 授权已确认');

        // ③ 账号核对：userInfo（掩码比对，防跨账号串用）
        const ac = await retainQuery(ctx, API.account, 'POST', {});
        const acc = resultFrom(ac);
        if (!acc.ok) return say({ ok: false, code: acc.code || 'ACCOUNT_FAILED', message: `核对活动账号失败：${explainCode(acc.code, acc.message)}` });
        const accountPhone = String(acc.data.phone || acc.data.mobile || '');
        const myPhone = phoneOf(user);
        if (accountPhone && myPhone) {
            const pattern = new RegExp('^' + accountPhone.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*/g, '\\d') + '$');
            if (!pattern.test(myPhone)) return say({ ok: false, code: 'ACCOUNT_MISMATCH', message: `活动账号 ${accountPhone} 与本机号 ${myPhone.slice(0, 3)}****${myPhone.slice(7)} 不符，未领取。` });
        }

        // ④ 领取资格校验：getCardStatus
        const cd = await retainQuery(ctx, API.cardStatus, 'GET', null);
        const card = resultFrom(cd);
        if (!card.ok) return say({ ok: false, code: card.code || 'CARD_FAILED', message: `查领取资格失败：${explainCode(card.code, card.message)}` });
        const d = card.data || {};
        // 重复领取：已领标记 / prize.status 落在 0/1/2
        if (d.q3PrizeReceiveStatus === true || (d.prize && [0, 1, 2].includes(d.prize.status))) {
            return say({ ok: true, code: 'ALREADY_CLAIMED', message: '话费已领取（服务端显示已到账/发放中）。' });
        }
        // 条件未满足：字段不全
        if (d.q3PrizeReceiveStatus !== false || d.prize || typeof d.authPrizeStock !== 'number' || !Number.isFinite(d.authPrizeStock)) {
            return say({ ok: false, code: 'ELIGIBILITY_UNAVAILABLE', message: '暂时无法确认领取资格（资格字段不完整），请稍后再试。' });
        }
        // 活动未开启 / 无库存
        if (isActivityClosed(card.code, card.message)) return say({ ok: false, code: 'ACTIVITY_NOT_OPEN', message: `活动未开启：${card.message || card.code}` });
        if (d.authPrizeStock <= 0) return say({ ok: false, code: 'NO_STOCK', message: '本次话费已领完，明日请早。' });

        // ⑤ 执行领取：redeemAuthPrize（副作用接口，不盲目重试；先落账本防重复提交）
        const today = todayBj();
        if (ledgerSubmittedToday(today)) return say({ ok: false, code: 'IN_PROGRESS', message: '今日已提交过领取，按幂等规则跳过重复提交，仅复查落地。' });
        ledgerMarkSubmitted(today);
        const cr = await Request({ url: API.claim, method: 'post', headers: apiHeaders(ctx, { 'content-type': 'application/json' }), body: '{}', _timeout: 20000 });
        const claimRes = resultFrom(cr);
        $.log(`[领取回包] ${explainCode(claimRes.code, claimRes.message)} ${$.toStr(claimRes.data || {}, '{}')}`);

        // ⑥ 状态复查（唯一落地判据）：立即查 → 延迟查（落地有秒级延迟）
        const qCard = async () => {
            try {
                const r = await retainQuery(ctx, API.cardStatus, 'GET', null, { max: 2, gap: 800 });
                return resultFrom(r).data || {};
            } catch (e) { $.log(`[复查] 资格查询异常：${e.message || e}`); return null; }
        };
        let after = await qCard();
        const received = (x) => x && (x.q3PrizeReceiveStatus === true || (x.prize && [0, 1, 2].includes(x.prize.status)));
        if (after && !received(after) && claimRes.ok) { await $.wait(5000); after = await qCard(); }
        if (received(after) || /已领取|已到账|已发放|重复领取/.test(claimRes.message)) {
            return say({ ok: true, code: 'CLAIMED', message: `✅ 领取成功：5元话费已到账${claimRes.ok ? '' : `（领取回包 ${explainCode(claimRes.code, claimRes.message)}，以状态复查为准）`}` });
        }
        if (claimRes.code === '410000' || /2141\d\d/.test(claimRes.code)) {
            return say({ ok: false, code: /2141\d\d/.test(claimRes.code) ? 'RISK_BLOCKED' : 'SESSION_EXPIRED', message: `领取被拒：${explainCode(claimRes.code, claimRes.message)}。今日已记账防重复，勿连续重跑。` });
        }
        if (claimRes.ok) {
            return say({ ok: true, code: 'CLAIM_SUBMITTED', message: '✅ 领取请求已受理，但服务端暂未显示到账；已记账，请稍后在 App 核对，勿重复提交。' });
        }
        // 奖励发放失败：如实提示，不盲目重试
        return say({ ok: false, code: 'CLAIM_FAILED', message: `奖励发放失败：${explainCode(claimRes.code, claimRes.message)}。已记账防重复，请到 App 核对后再处理。` });
    } catch (e) {
        return say({ ok: false, code: 'ERROR', message: `领取异常：${shortMsg(e.message || e)}` });
    } finally { claimRunning = false; }
}
function say(r) { $.messages.push(r.message); $.log(r.message); return r; }

// ---------- 主流程 ----------
async function main() {
    if (!/^\d{6,16}$/.test(ACTIVITY_NO)) throw new Error(`活动号不合法：${ACTIVITY_NO}`);
    let autologin = getEnv(AUTOLOGIN_KEY) || '';
    if (typeof autologin === 'string') autologin = $.toObj(autologin, null);
    $.log(`\n🌀 开始执行 · 活动 ${ACTIVITY_NO}\n`);
    $.messages = [];
    const account = pickAccount() || {};
    try {
        // ① 换票（七日签到 token 逻辑）：大网票据 + User-Token
        const ticket = await fetchNativeTicket(account, autologin);
        Object.assign(user, ticket);
        user.userToken = await fetchUserToken(ticket, autologin);
        const ph = phoneOf(user);
        user.userName = ph ? `尾号 ${ph.slice(-4)}` : (String(ticket.maskedMobile || '').slice(-4) ? `尾号 ${String(ticket.maskedMobile).slice(-4)}` : '未命名');
        // ② 脚本内 SSO 换票 → 活动会话
        const ctx = await exchangeSession(user);
        $.log(`[SSO] 已建立活动会话（cookies: ${Object.keys(ctx.jar).join(', ')}）`);
        // ③ 领取
        await syncAndClaim(ctx, user);
    } catch (e) {
        say({ ok: false, code: 'FATAL', message: `❌ ${shortMsg(e.message || e)}` });
        $.logErr(e);
    }
    $.Messages = [`🔹 账号 移动领5元话费: ${user.userName || '未命名'}`].concat($.messages);
}
const user = {};

function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; return "POST" === e && (s = this.post), new Promise(((e, r) => { s.call(this, t, ((t, s, a) => { t ? r(t) : e(s) })) })) } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null) { try { return JSON.stringify(t) } catch { return e } } getjson(t, e) { let s = e; if (this.getdata(t)) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise((e => { this.get({ url: t }, ((t, s, r) => e(r))) })) } runScript(t, e) { return new Promise((s => { let r = this.getdata("@chavy_boxjs_userCfgs.httpapi"); r = r ? r.replace(/\n/g, "").trim() : r; let a = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); a = a ? 1 * a : 20, a = e && e.timeout ? e.timeout : a; const [i, o] = r.split("@"), n = { url: `http://${o}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: a }, headers: { "X-Key": i, Accept: "*/*" }, timeout: a }; this.post(n, ((t, e, r) => s(r))) })).catch((t => this.logErr(t))) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e); if (!s && !r) return {}; { const r = s ? t : e; try { return JSON.parse(this.fs.readFileSync(r)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e), a = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, a) : r ? this.fs.writeFileSync(e, a) : this.fs.writeFileSync(t, a) } } lodash_get(t, e, s = void 0) { const r = e.replace(/\[(\d+)\]/g, ".$1").split("."); let a = t; for (const t of r) if (a = Object(a)[t], void 0 === a) return s; return a } lodash_set(t, e, s) { return Object(t) !== t || (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce(((t, s, r) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[r + 1]) >> 0 == +e[r + 1] ? [] : {}), t)[e[e.length - 1]] = s), t } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, r] = /^@(.*?)\.(.*?)$/.exec(t), a = s ? this.getval(s) : ""; if (a) try { const t = JSON.parse(a); e = t ? this.lodash_get(t, r, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, r, a] = /^@(.*?)\.(.*?)$/.exec(e), i = this.getval(r), o = r ? "null" === i ? null : i || "{}" : "{}"; try { const e = JSON.parse(o); this.lodash_set(e, a, t), s = this.setval(JSON.stringify(e), r) } catch (e) { const i = {}; this.lodash_set(i, a, t), s = this.setval(JSON.stringify(i), r) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar)) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", ((t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } })).then((t => { const { statusCode: r, statusCode: a, headers: i, rawBody: o } = t, n = s.decode(o, this.encoding); e(null, { status: r, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: r, response: a } = t; e(r, a, a && s.decode(a.rawBody, this.encoding)) })) } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let r = require("iconv-lite"); this.initGotEnv(t); const { url: a, ...i } = t; this.got[s](a, i).then((t => { const { statusCode: s, statusCode: a, headers: i, rawBody: o } = t, n = r.decode(o, this.encoding); e(null, { status: s, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: s, response: a } = t; e(s, a, a && r.decode(a.rawBody, this.encoding)) })) } } time(t, e = null) { const s = e ? new Date(e) : new Date; let r = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in r) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? r[e] : ("00" + r[e]).substr(("" + r[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let r = t[s]; null != r && "" !== r && ("object" == typeof r && (r = JSON.stringify(r)), e += `${s}=${r}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", r = "", a) { const i = t => { switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: return { url: t.url || t.openUrl || t["open-url"] }; case "Loon": return { openUrl: t.openUrl || t.url || t["open-url"], mediaUrl: t.mediaUrl || t["media-url"] }; case "Quantumult X": return { "open-url": t["open-url"] || t.url || t.openUrl, "media-url": t["media-url"] || t.mediaUrl, "update-pasteboard": t["update-pasteboard"] || t.updatePasteboard }; case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, r, i(a)); break; case "Quantumult X": $notify(e, s, r, i(a)); case "Node.js": }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), r && t.push(r), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, t.stack) } } wait(t) { return new Promise((e => setTimeout(e, t))) } done(t = {}) { const e = ((new Date).getTime() - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${e} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }

!(async () => { await main(); })()
    .catch((e) => $.Messages.push(e.message || e) && $.logErr(e))
    .finally(async () => {
        await sendMsg($.Messages.join('\n').trimStart().trimEnd());
        if ($.daidaiTasks && $.daidaiTasks.length) await Promise.all($.daidaiTasks);
        $.isNode() || $.done();
    });
