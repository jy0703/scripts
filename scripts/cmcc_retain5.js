/**
 * 脚本名称：中国移动领5元话费
 * 活动：hlwyxhdhub nativeRetain 话费领取（活动号默认 1026101320，可用 cmcc_retain5_activity 覆盖）
 * 环境：NE / Node.js，多账号；凭证与「中国移动签到」共用 cmcc_data / cmcc_autologin_data
 *       抓包入口统一在 cmcc_sign.js，本脚本只跑定时：大网票据过期时自动向 @tools.address
 *       的 /api/cmcc/refresh 重放 autoLogin 换新票（多份凭证逐个试，换到即回写 cmcc_data）
 * 环境变量：cmcc_data / cmcc_autologin_data / cmcc_retain5_activity / cmcc_retain5_phone /
 *          TOOLS_API + TOOLS_API_TOKEN(取凭证网关) / cmcc_retain5_debug / cmcc_debug
 * 执行次序：换票建会话 → 授权上报(isCallGrant) → 授权校验(getNativeInfo.callGrant) → 账号核对(userInfo)
 *          → 资格校验(getCardStatus) → 领取(redeemAuthPrize) → 状态复查(唯一落地判据)
 * 幂等：领取前落当日账本，回包不作判据；重复跑只复查不重提
 * 更新时间：2026-12-05（按 cmcc_sign 框架重构）


------------------ Surge 配置 ------------------

[Script]
中国移动领5元话费 = type=cron,cronexp="12 8 * * *",wake-system=1,timeout=600,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_retain5.js,script-update-interval=0

------------------- Loon 配置 -------------------

[Script]
cron "12 8 * * *" script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_retain5.js, timeout=600, tag=中国移动领5元话费

--------------- Quantumult X 配置 ---------------

[task_local]
12 8 * * * https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_retain5.js, tag=中国移动领5元话费, img-url=https://raw.githubusercontent.com/jy0703/scripts/main/icons/cmcc.png, enabled=true

 */

const $ = new Env('移动领5元话费');

// Node 运行时（呆呆面板任务 / 本机 node）先把 box.dat 钉死再读缓存：
// 面板用 `task <相对路径>` 拉起脚本，只要 cwd 和脚本目录不是同一处，loaddata 就会落到另一份 box.dat，
// 上一轮写的状态自然读不回来（Loon 只有 $persistentStore 一条读写通路，不存在这种分叉）
bindBoxData();

$.is_debug = isOn(getEnv('cmcc_retain5_debug', 'cmcc_debug', 'is_debug'));  // 调试模式(打印每次请求/响应含头)
// 账号列表：呆呆先读 box.dat（每轮 saveUsers 落盘，token/sessionUid 都是最新的），
// 面板按名注入的 cmcc_data 只是抓包/daidai_sync 时的快照，拿它判状态会永远判成旧值
$.userInfo = ($.isNode() ? ($.getdata('cmcc_data') || getEnv('cmcc_data')) : getEnv('cmcc_data')) || '';
$.userArr = parseAccountList($.userInfo);  // 用户信息
$.Messages = [];
// 抓包即时推送呆呆的未决请求：入口 $.done() 前必须等完，否则 Loon/Surge 会掐断异步 POST
$.daidaiTasks = [];

// 业务常量
const BASE = 'https://wx.10086.cn';
const RETAIN_API = BASE + '/hlwyxhdhub/api/nativeRetain';
const RETAIN_ENTRY = no => `${BASE}/hlwyxhdhub/act-nativeRetain/${no}`;
const REPORT_URL = 'https://client.app.coc.10086.cn/biz-orange/DN/call/cson/appinfo/isCallGrant';
const ACTIVITY_NO = String(getEnv('cmcc_retain5_activity') || '1026101320');
const API = {
    state: RETAIN_API + '/getNativeInfo',
    account: RETAIN_API + '/userInfo',
    cardStatus: RETAIN_API + '/getCardStatus',
    claim: RETAIN_API + '/redeemAuthPrize',
};
// 换票网关：与 cmcc_sign 共用同一份配置（@tools.address / @tools.token）
const TOOLS_API = (getEnv('TOOLS_API', '@tools.address') || '').replace(/\/+$/, '');
const TOOLS_API_TOKEN = getEnv('TOOLS_API_TOKEN', '@tools.token') || '';
const LEDGER_KEY = 'cmcc_retain5_ledger';   // 当日领取账本：只防重复提交，落地以服务端 cardStatus 为准
const USER_AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.5.8/CMCCIT';
const SUCCESS_CODES = new Set(['0', '000000']);

// ---------- 主流程 ----------
async function main() {
    if (!/^\d{6,16}$/.test(ACTIVITY_NO)) throw new Error(`活动号不合法：${ACTIVITY_NO}`);
    if ($.userArr.length) {
        $.log(`\n🌀 找到 ${$.userArr.length} 个账号变量 · 活动 ${ACTIVITY_NO}\n`);

        for (let i = 0; i < $.userArr.length; i++) {
            $.log(`\n----- 账号 [${i + 1}/${$.userArr.length}] 开始执行 -----\n`);

            // 初始化
            $.beforeMsgs = '';
            $.messages = [];
            $.user = $.userArr[i];

            await doRetain($.user);

            // 账号信息作为该账号通知的开头
            if ($.beforeMsgs) $.beforeMsgs += '\n';
            $.beforeMsgs += `🔹 账号 移动领5元话费${i + 1}: 尾号 ${phoneTail($.user)}`;
            $.messages.splice(0, 0, $.beforeMsgs), $.Messages = $.Messages.concat($.messages);
        }
        $.log(`\n----- 所有账号执行完成 -----\n`);
    } else {
        throw new Error('未找到 cmcc_data 变量 ❌');
    }
}

// 单账号：换票建会话 → 领取链。会话异常交给 openCtx 重建，业务失败只影响本账号
async function doRetain(user) {
    try {
        const { ctx, state, reported } = await openCtx(user);
        $.log(`[会话] 已建立活动会话（cookies: ${Object.keys(ctx.jar).join(', ')}）`);
        await syncAndClaim(ctx, user, state, reported);
    } catch (e) {
        say({ ok: false, code: 'FATAL', message: `❌ ${shortMsg(e.message || e)}` });
        $.logErr(e);
    }
}

// 上报后读取授权状态。只在读取失败或会话失效时重建一次，避免重复上报。
async function openCtx(user) {
    let ctx = await exchangeSession(user, RETAIN_ENTRY(ACTIVITY_NO));
    const reported = await reportGrant(await ensureUserToken(user));
    for (let attempt = 1; ; attempt++) {
        const state = resultFrom(await retainQuery(ctx, API.state, 'GET', null));
        if (attempt === 2 || !['UNREADABLE', '40', '410000'].includes(state.code)) {
            return { ctx, state, reported };
        }
        $.log('[会话] 授权状态查询失败，重建会话后再查一次');
        ctx = await exchangeSession(user, RETAIN_ENTRY(ACTIVITY_NO));
    }
}

// 最近一次换票失败的原因，appTokenLogin 报错时带上：免得把「没配网关地址」说成「票据过期，请重新抓包」
let refreshNote = '';

async function refreshAppTokenFromApi(user) {
    const tag = '[换票]';
    refreshNote = '';
    const fail = (msg) => { refreshNote = msg; $.log(`${tag} ${msg}`); return false; };
    if (!TOOLS_API) return fail('未填 @tools.address（boxjs「取凭证网关(tools)」分区）');
    if (!TOOLS_API_TOKEN) return fail('填了 @tools.address 但没填 @tools.token');
    // 面板同名多行会冲突导致 process.env 拿不到值：面板侧直接从网关拉全部同名行（每台手机占一行），
    // 按 & 拼回再 parseAccountList 拆成多段 autologin，逐段试（新的优先），哪台手机的凭证还有效就用哪台。
    const allRaw = await getAllEnvByName('cmcc_autologin_data');
    const candidates = parseAccountList(allRaw.join('&'))
        .filter(a => a && a.url && a.body)
        .sort((a, b) => (Date.parse(b.capturedAt || '') || 0) - (Date.parse(a.capturedAt || '') || 0));
    if (!candidates.length) return fail('没有 cmcc_autologin_data：打开 App 进一次签到页（或触发自动登录）抓 autoLogin 传参');
    const t0 = Date.now();
    let lastWhy = '';
    for (let idx = 0; idx < candidates.length; idx++) {
        const autologin = candidates[idx];
        const capAt = Date.parse(autologin.capturedAt || '');
        // 抓太久更可能是被顶号，日志里带上抓取年龄
        $.log(`${tag} 用第 ${idx + 1}/${candidates.length} 份 autoLogin 向网关要新票据${capAt ? `（抓于 ${((Date.now() - capAt) / 86400000).toFixed(1)} 天前）` : ''}…`);
        try {
            // 网关服务偶发抖动：最多试 3 次（1s/2s 退避）；214100/尾号不符这类终态直接收尾不浪费重试
            let r = null, why = '', netErr = '';
            for (let attempt = 1; attempt <= 3; attempt++) {
                netErr = '';
                try {
                    r = await Request({
                        url: `${TOOLS_API}/api/cmcc/refresh`, method: 'post',
                        headers: { 'content-type': 'application/json', 'x-token': TOOLS_API_TOKEN },
                        body: autologin, _timeout: 30000,
                    });
                } catch (e) {
                    r = null;
                    netErr = shortMsg(e.message || e);
                }
                if (r && r.token) break;
                why = netErr || shortMsg((r && r.error) || '响应为空');
                if (!netErr) r = null;
                if (why.includes('214100')) break;
                if (attempt < 3) {
                    $.log(`${tag} ⚠️ 网关请求失败，${attempt}s 后重试（${attempt}/3）：${why}`);
                    await $.wait(1000 * attempt);
                }
            }
            if (!r && netErr) { lastWhy = `请求网关异常：${why}`; continue; }
            if (!r) {
                lastWhy = why.includes('214100') ? `${why} —— App 侧风控要求验证：开着抓取，在 App 里过一遍验证/重新登录再跑` : `网关未回票据：${why}`;
                continue;
            }
            if (r.userCheckId && user.userCheckId && r.userCheckId !== user.userCheckId) {
                // 这一份多半是另一台手机的账号，换下一份再试
                lastWhy = `换回的票据是尾号 ${phoneTail({ userCheckId: r.userCheckId })}，与当前账号尾号 ${phoneTail(user)} 不符`;
                continue;
            }
            user.token = r.token;
            // 顺手把大网 uid 存进 cmcc_data：领话费要用它向网关重签 User-Token
            const bigNetUid = String(r.sessionUid || ((/UID=([^;,\s]+)/.exec(String(r.token || '')) || [])[1] || ''));
            if (bigNetUid) user.sessionUid = bigNetUid;      // 旧版网关没回 sessionUid 字段时，仍从 token 串里抠
            if (r.provinceCode && !user.provinceCode) user.provinceCode = r.provinceCode;
            if (r.cityCode && !user.cityCode) user.cityCode = r.cityCode;
            // 票据换了，旧 User-Token 跟着作废：立刻按新 sessionUid 重签，否则授权上报必被拒
            user.userToken = '';
            await ensureUserToken(user);
            saveUsers();
            $.log(`${tag} 已换到新票据（第 ${idx + 1}/${candidates.length} 份，${((Date.now() - t0) / 1000).toFixed(1)}s，cellNum=${r.cellNumMode || 'script'}）`);
            return true;
        } catch (e) {
            lastWhy = `请求网关异常：${shortMsg(e.message || e)}`;
        }
    }
    return fail(lastWhy || '所有来源的 autoLogin 换票都失败');
}

async function exchangeSession(user, entryUrl) {
    const jar = {};
    const ua = user.userAgent || USER_AGENT;
    const actUrl = entryUrl || RETAIN_ENTRY(ACTIVITY_NO);

    // ① 登录中转页，提取一次性 sid
    const page = await Request({ url: `${BASE}/qwhdsso/login?dlwmh=true&actUrl=${encodeURIComponent(actUrl)}`, headers: baseHeaders(jar, ua), _respType: 'all', _timeout: 30000 });
    takeCookies(jar, page && page.headers);
    const sid = /loginPath\s*=\s*'([^']+)'/.exec((page && page.body) || '');
    if (!sid) throw new Error('登录页未返回 sid，SSO 入口可能已变更');
    const loginUrl = `${BASE}/qwhdsso${sid[1]}`;

    const baseBody = {
        provinceCode: user.provinceCode || '731',
        cityCode: user.cityCode || '0731',
        userCheckId: user.userCheckId,
        carrierOperator: user.carrierOperator || '002',
        appVersionCode: user.appVersionCode || '12.5.8',
        took: randomInt(120, 900),
    };

    // ② 首选 jwt + App 票据同发（App 的真实形态）
    let resp = null;
    if (user.jwt) {
        resp = await Request({ url: loginUrl, method: 'post', headers: baseHeaders(jar, ua), body: Object.assign({}, baseBody, { jwtToken: user.jwt, token: user.token || '' }), _timeout: 30000 });
        if (resp && resp.code === 'SUCCESS') {
            $.log(`jwt 续期成功（凭证链已 ${((Date.now() - (user.jwt_first || Date.now())) / 86400000).toFixed(1)} 天）`);
        } else {
            $.log(`jwt 续期失败：${shortMsg(resp && resp.msg)}，回落票据引导`);
            resp = null;
        }
    }

    // ③ 回落：只用 App 票据引导登录（jwt 缺失或同发被拒）
    if (!resp) {
        if (!user.token) { $.log('[换票] 本地没有 App 票据，先换一张'); await refreshAppTokenFromApi(user); }
        if (!user.token) throw new Error(`没有可用的 App 票据：${refreshNote || '请打开 App 签到页重新抓包更新凭证'}`);
        const sendTokenLogin = () => Request({ url: loginUrl, method: 'post', headers: baseHeaders(jar, ua), body: Object.assign({}, baseBody, { jwtToken: null, token: user.token }), _timeout: 30000 });
        resp = await sendTokenLogin();
        if (!resp || resp.code !== 'SUCCESS') {
            // 票据可能已过期/被顶：换新票后重试一次，换不成就把原因并进报错
            const why = shortMsg(resp && resp.msg);
            $.log(`票据引导被拒(${why})，尝试换票重试`);
            const refreshed = await refreshAppTokenFromApi(user);
            if (refreshed) resp = await sendTokenLogin();
            if (!resp || resp.code !== 'SUCCESS') {
                throw new Error(refreshed
                    ? `appTokenLogin 失败：${shortMsg(resp && resp.msg) || why} —— 换到的新票据仍被拒，App 会话已被顶号，需重新抓包`
                    : `appTokenLogin 失败：${why} —— 换票未生效：${refreshNote}`);
            }
        }
    }

    const data = resp.data || {};
    if (data.jwt) {
        user.jwt = data.jwt;
        user.jwt_first = user.jwt_first || Date.now();
        saveUsers();
    }

    // ④ 访问带 token 的活动页，服务器以 302 + Set-Cookie 下发活动会话令牌
    // 跳转地址来自服务端响应，限定在主站内；不跟随重定向，否则 302 上的 Set-Cookie 会被吞掉
    assertSafeUrl(data.url);
    const act = await Request({ url: data.url, headers: Object.assign(baseHeaders(jar, ua), { referer: actUrl }), _respType: 'all', followRedirect: false, _timeout: 30000 });
    takeCookies(jar, act && act.headers);
    if (act && act.statusCode >= 400) throw new Error(`活动页访问失败: HTTP ${act.statusCode}`);
    // hlwyxhdhub 落 HLWHD_SESSION_TOKEN，按后缀匹配即可
    if (!hasSessionToken(jar)) {
        // 部分环境不遵守"不跟随重定向"，302 上的 Set-Cookie 会被吞掉；此时交给判活那发请求定生死
        $.log(`未取得会话令牌: HTTP ${act && act.statusCode} cookies=[${Object.keys(jar).join(',')}]`);
    }

    return { jar, ua, referer: data.url };
}

// User-Token：授权上报(isCallGrant)要用，App 侧 loginCheck 签的短命票。
// cmcc_data 里现成的优先；票据刚换过(force)或没有时，用新 sessionUid 向网关重签一个。
async function ensureUserToken(user, force) {
    if (!force && user.userToken) return String(user.userToken);
    if (!user.sessionUid) return String(user.userToken || '');
    if (!TOOLS_API || !TOOLS_API_TOKEN) return String(user.userToken || '');
    try {
        const r = await Request({
            url: `${TOOLS_API}/api/cmcc/usertoken`, method: 'post',
            headers: { 'content-type': 'application/json', 'x-token': TOOLS_API_TOKEN },
            body: { sessionUid: String(user.sessionUid) }, _timeout: 30000,
        });
        if (r && r.userToken) {
            user.userToken = String(r.userToken);
            $.log('[换票] User-Token 已按新票据重签');
        } else {
            $.log(`[换票] User-Token 重签未回值：${shortMsg((r && (r.error || r.message)) || '响应为空')}`);
        }
    } catch (e) { $.log(`[换票] User-Token 重签跳过：${shortMsg(e.message || e)}`); }
    return String(user.userToken || '');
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
            last = out; err = out ? `${out.code} ${shortMsg(out.msg || out.message)}` : '未收到响应';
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
// 旧版单账号记录没有账号标识，当天继续保留原有的防重保护。
function ledgerSubmittedToday(key, today) {
    const legacy = $.toObj($.getdata(LEDGER_KEY), null);
    return $.getdata(key) === today ||
        Boolean(legacy && legacy.activity === ACTIVITY_NO && legacy.date === today && legacy.submitted === true);
}
function todayBj() {
    const t = new Date(Date.now() + 8 * 3600 * 1000);
    return t.getUTCFullYear() + String(t.getUTCMonth() + 1).padStart(2, '0') + String(t.getUTCDate()).padStart(2, '0');
}

// Node 下直连一个 HTTPS POST。TLS 参数照搬项目里已验证可用的 tools/cmcc post()：
// client.app.coc.10086.cn 只认 legacy 重协商，标准 Node(OpenSSL 3) 默认拒绝
// （write EPROTO ... unsafe legacy renegotiation disabled），必须放开
// SSL_OP_LEGACY_SERVER_CONNECT(0x4) | SSL_OP_ALLOW_UNSAFE_LEGACY_RENEGOTIATION(0x40000)，
// 并把最低版本和密码套件降到对端能接受的水平。
// 兼容性：BoringSSL 构建（Electron 自带的 node）不认 OpenSSL 的 @SECLEVEL 语法，
// 会抛 ERR_SSL_INVALID_COMMAND，那种环境本身不禁 legacy 重协商，退回不带 ciphers 的形态即可。
// 注意 Request() 会吞掉异常返回 undefined，走 Env 的 got 只会得到一条看不懂的 EPROTO 日志。
function nodePostJson(url, headers, payload) {
    const attempt = (tlsExtra, timeout) => new Promise((resolve, reject) => {
        const httpsMod = require('https');
        const u = new (require('url').URL)(url);
        const req = httpsMod.request(Object.assign({
            hostname: u.hostname, port: u.port || 443, path: u.pathname + u.search, method: 'POST',
            headers: Object.assign({}, headers, { 'Content-Length': Buffer.byteLength(payload) }),
            timeout,
        }, tlsExtra), res => {
            const cs = [];
            res.on('data', c => cs.push(c));
            res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(cs).toString('utf8') }));
        });
        req.on('timeout', () => req.destroy(new Error('授权上报超时')));
        req.on('error', reject);
        req.end(payload);
    });
    const OPENSSL_FORM = { secureOptions: 0x4 | 0x40000, minVersion: 'TLSv1', ciphers: 'DEFAULT@SECLEVEL=1' };
    const BORINGSSL_FORM = { secureOptions: 0x4 | 0x40000 };
    return attempt(OPENSSL_FORM, 20000).catch(e => {
        if (!/INVALID_COMMAND/i.test(String((e && (e.code || e.message)) || ''))) throw e;
        return attempt(BORINGSSL_FORM, 20000);
    });
}

// 授权上报（分析报告 report/isCallGrant）：用 User-Token 明文上报，返回是否发出去了。
// 真实判据始终是 getNativeInfo 返回的 callGrant —— 不模拟原生加密、不伪造授权结果。
// 上报失败和「服务端真的没授权」是两回事，必须分开报，否则用户会被误导去 App 里反复点授权。
async function reportGrant(userToken) {
    if (!userToken) { $.log('[授权上报] 没有 User-Token，跳过'); return false; }
    const headers = { 'content-type': 'application/json', 'user-agent': USER_AGENT, accept: '*/*', Cookie: `User-Token=${userToken}` };
    const payload = JSON.stringify({ isCallGrant: true });
    try {
        const r = $.isNode()
            ? await nodePostJson(REPORT_URL, headers, payload)
            : await Request({ url: REPORT_URL, method: 'post', headers, body: payload, _respType: 'all', _timeout: 15000 });
        const status = Number(r && (r.statusCode || r.status));
        $.log(status ? '[授权上报] HTTP ' + status : '[授权上报] 未取得 HTTP 响应');
        return status >= 200 && status < 300;
    } catch (e) {
        $.log('[授权上报] ' + shortMsg(e.message || e));
        return false;
    }
}

// ---------- 领取主流程（对齐分析报告 syncAndClaim） ----------
async function syncAndClaim(ctx, user, state, reported) {
    if (isActivityClosed(state.code, state.message)) return say({ ok: false, code: 'ACTIVITY_NOT_OPEN', message: `活动未开启或已结束：${state.message || state.code}` });
    if (!state.ok) return say({ ok: false, code: state.code || 'STATE_FAILED', message: `查授权状态失败：${explainCode(state.code, state.message)}` });
    if (state.data.callGrant !== true) return say({
        ok: false, code: 'AUTHORIZATION_PENDING',
        message: reported
            ? '暂未确认授权：请先在手机 App「领5元话费」页完成授权后重试。'
            : '授权上报未成功，活动也未确认授权。请在 App「领5元话费」页核对授权状态。',
    });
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
    const id = String(user.userCheckId || '').trim();
    if (!id) return say({ ok: false, code: 'ACCOUNT_UNKNOWN', message: '缺少账号标识，本次跳过提交。' });
    const ledgerKey = LEDGER_KEY + ':' + ACTIVITY_NO + ':' + id;
    if (ledgerSubmittedToday(ledgerKey, today)) return say({ ok: false, code: 'IN_PROGRESS', message: '今日已有提交记录，本次已复查领取状态。' });
    if (!$.setdata(today, ledgerKey)) throw new Error('领取记录写入失败，本次跳过提交');
    const cr = await Request({ url: API.claim, method: 'post', headers: apiHeaders(ctx), body: '{}', _timeout: 20000 });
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
    if (received(after)) {
        user.retainDay = today; saveUsers();   // 落账号级标记，下次跑一眼看出今天领过
        return say({ ok: true, code: 'CLAIMED', message: `活动已确认领取 5 元话费（到账或发放中）${claimRes.ok ? '' : `（领取回包 ${explainCode(claimRes.code, claimRes.message)}，以状态复查为准）`}` });
    }
    if (claimRes.code === '410000' || /2141\d\d/.test(claimRes.code)) {
        return say({ ok: false, code: /2141\d\d/.test(claimRes.code) ? 'RISK_BLOCKED' : 'SESSION_EXPIRED', message: `领取被拒：${explainCode(claimRes.code, claimRes.message)}。今日已记账防重复，勿连续重跑。` });
    }
    if (claimRes.ok) {
        return say({ ok: true, code: 'CLAIM_SUBMITTED', message: '✅ 领取请求已受理，但服务端暂未显示到账；已记账，请稍后在 App 核对，勿重复提交。' });
    }
    // 奖励发放失败：如实提示，不盲目重试
    return say({ ok: false, code: 'CLAIM_FAILED', message: `奖励发放失败：${explainCode(claimRes.code, claimRes.message)}。已记账防重复，请到 App 核对后再处理。` });
}
function say(r) { $.messages.push(r.message); $.log(r.message); return r; }

// ---------- 工具函数 ----------
// 服务端 msg 常带超长错误码方括号，日志里去掉并截断
function shortMsg(v, max = 40) {
    const t = String(v || '').replace(/错误码:\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
    return t.length > max ? t.slice(0, max) + '…' : t;
}

// 手机号十六进制(userCheckId) -> 尾号
function phoneTail(user) {
    try {
        return String(Number('0x' + user.userCheckId)).slice(-4);
    } catch (e) {
        return '????';
    }
}

// 完整手机号：优先 userCheckId 十六进制，其次 cmcc_retain5_phone（活动账号核对用）
function phoneOf(user) {
    const direct = String(getEnv('cmcc_retain5_phone') || '').replace(/\D/g, '');
    const fromHex = (() => { try { return BigInt('0x' + String((user && user.userCheckId) || '')).toString(); } catch (e) { return ''; } })();
    for (const p of [String((user && user.phone) || ''), fromHex, direct]) if (/^1\d{10}$/.test(p)) return p;
    return '';
}

function saveUsers() {
    $.setdata($.toStr($.userArr), 'cmcc_data');
}

// 活动 API 的固定头（抓包还原，缺一可能被拦）
function apiHeaders(ctx) {
    return Object.assign(baseHeaders(ctx.jar, ctx.ua), {
        origin: BASE,
        referer: ctx.referer,
        'login-check': '1',
        'x-requested-with': 'XMLHttpRequest',
    });
}

function baseHeaders(jar, ua) {
    const h = {
        accept: '*/*',
        'content-type': 'application/json;charset=UTF-8',
        'user-agent': ua || USER_AGENT,
        'accept-language': 'zh-CN,zh-Hans;q=0.9',
    };
    // jar 空时不下发空 Cookie 头，让环境自身的 cookie 管理生效
    if (Object.keys(jar).length) h.Cookie = cookieHeader(jar);
    return h;
}

// 会话令牌名按后缀匹配（不同 hub 前缀不同）
function hasSessionToken(jar) {
    return Object.keys(jar).some(k => /SESSION_TOKEN$/i.test(k));
}

// 动态 URL 出网前的边界校验：仅允许 https 且主机为签到主站
function assertSafeUrl(url) {
    const host = (/^https:\/\/([^/?#]+)/i.exec(url || '') || [])[1];
    if (!host || host.toLowerCase() !== 'wx.10086.cn') throw new Error(`跳转地址异常，已拒绝访问: ${url}`);
}

// key 转小写 (抓包头大小写不定)
function ObjectKeys2LowerCase(obj = {}) { return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v])); }

// 收集响应里的 Set-Cookie 到 jar
function takeCookies(jar, headers) {
    const raw = headers && (headers['set-cookie'] || headers['Set-Cookie']);
    if (!raw) return;
    for (const item of Array.isArray(raw) ? raw : [raw]) {
        // 多条 cookie 可能被拼成逗号分隔的字符串；日期里的逗号后面不跟 name=，故按此切分安全
        for (const part of String(item).split(/,(?=\s*[A-Za-z0-9_.-]+=)/)) {
            const kv = /^\s*([A-Za-z0-9_.-]+)=([^;]*)/.exec(part);
            if (kv) jar[kv[1]] = kv[2].trim();
        }
    }
}

function cookieHeader(jar) {
    return Object.keys(jar).map(k => `${k}=${jar[k]}`).join('; ');
}

function randomInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

// 每台手机一个稳定的来源标识：BoxJS「呆呆面板同步」分区的 @daidai.device 手填；
// 没填就自动生成一次并写回本地，保证同一台手机以后每次抓包都落在面板的同一行。
function getDaidaiSource() {
    try {
        let v = String($.getdata('@daidai.device') || $.getdata('DAIDAI_DEVICE') || '').trim();
        v = v.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
        if (v) return v;
        v = 'dev_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        $.setdata(v, '@daidai.device');
        $.log(`[呆呆推送] 未设置 @daidai.device，已自动生成来源标识: ${v}（可在 BoxJS 里改成好记的名字）`);
        return v;
    } catch (e) { return ''; }
}

// 即时推呆呆面板（仅手机侧；网关同值跳过，失败静默不影响主流程）
function pushDaidai(payload) {
    try {
        if ($.isNode()) return;
        const api = (getEnv('TOOLS_API', '@tools.address') || '').replace(/\/+$/, '');
        const token = getEnv('TOOLS_API_TOKEN', '@tools.token') || '';
        const envs = (payload.envs || []).map(([name, value]) => ({ name, value: String(value) }));
        const boxjs = (payload.boxjs || []).map(([key, value]) => ({ key, value: String(value) }));
        if (!api || !token) { $.log('[呆呆推送] 跳过：BoxJS「取凭证网关(tools)」的 @tools.address / @tools.token 未配置'); return; }
        if (!envs.length && !boxjs.length) return;
        const source = getDaidaiSource();   // 两台手机各占面板同名变量的一行
        const url = `${api}/api/daidai/env/sync`;
        const isLoon = typeof $.isLoon === 'function' && $.isLoon();
        const isQuanX = typeof $.isQuanX === 'function' && $.isQuanX();
        const opts = {
            url,
            headers: { 'X-Token': token, 'Content-Type': 'application/json' },
            body: $.toStr({ envs, boxjs, source }),
            // Loon 的 $httpClient 默认沿「当前路由」(代理节点) 发请求，局域网网关会被发到节点上超时；
            // 且它默认超时只有 5000ms、单位是毫秒（Surge/Stash/Shadowrocket 是秒），必须按平台区分
            timeout: (isLoon || isQuanX) ? 15000 : 15,
        };
        if (isLoon) opts.node = 'DIRECT';   // Loon 专用：强制直连，别把内网请求丢给代理节点
        $.log(`[呆呆推送] → ${url}${source ? ` (来源 ${source})` : ''}`);
        const task = new Promise((resolve) => {
            let settled = false;
            const finish = (line) => {
                if (settled) return;
                settled = true;
                if (line) $.log(line);
                resolve();
            };
            // 兜底超时：网关不通/隧道卡住也不能把脚本挂死（要大于客户端 timeout）
            const timer = setTimeout(() => finish('[呆呆推送] 超时已忽略(20s)'), 20000);
            try {
                $.post(opts, (err, resp, data) => {
                    clearTimeout(timer);
                    const r = $.toObj(data) || {};
                    const fail = (r.failed || []).map(f => f.name || f.key).join(',');
                    if (err || r.error || fail) {
                        finish(`[呆呆推送] 异常已忽略(${url}): ${err && (err.message || err) || r.error || fail}`);
                    } else {
                        const parts = [
                            r.source && `来源 ${r.source}`,
                            (r.created || []).length && `新建 ${r.created.length}`,
                            (r.updated || []).length && `更新 ${r.updated.length}`,
                            (r.unchanged || []).length && `同值跳过 ${r.unchanged.length}`,
                            (r.boxjs && r.boxjs.updated || []).length && `box.dat 写 ${r.boxjs.updated.length}`,
                            (r.config_sh && r.config_sh.updated || []).length && `config.sh 写 ${r.config_sh.updated.length}`,
                        ].filter(Boolean).join('、');
                        finish(`[呆呆推送] 完成: ${parts || '网关已受理'}`);
                    }
                });
            } catch (e) { clearTimeout(timer); finish(`[呆呆推送] 异常已忽略: ${e.message || e}`); }
        });
        $.daidaiTasks.push(task);
        return task;
    } catch (e) { $.log(`[呆呆推送] 异常已忽略: ${e.message || e}`); }
}

// ---------- 运行状态缓存：呆呆(Node) 与 Loon 的读写差异 ----------
// Loon/Surge：状态只有 $persistentStore 一份，脚本写什么下一轮读什么，直接可信。
// 呆呆面板：状态有两个来源——脚本自己写的 box.dat（每轮 $.setdata/saveUsers 落盘）+ 面板按名注入的
//   process.env（env_vars 里那行是抓包 / daidai_sync 那一刻的快照）。
//   旧实现 Node 分支是 process.env 优先、$.getdata 兜底，快照把当天状态盖回去 ⇒ 每轮都判「今日未运行」。
//   下面按「缓存优先、快照补缺」合并两份 cmcc_data。

// box.dat 定位：Node 下优先脚本目录（网关 /api/daidai/env/sync 写的就是这份），cwd 里已有旧状态时也不丢
function bindBoxData() {
    try {
        if (!$ || !$.isNode()) return;
        const fs = require('fs'), path = require('path');
        const explicit = process.env.CMCC_BOX_DATA || process.env.DAIDAI_BOX_DATA || '';
        if (explicit) {
            $.dataFile = path.resolve(explicit);
            $.log(`[缓存] 按环境变量使用 box.dat → ${$.dataFile}`);
            return;
        }
        const stat = f => { try { return fs.statSync(f); } catch (e) { return null; } };
        const cwdFile = path.resolve('box.dat');
        const dir = typeof __dirname === 'string' && __dirname ? __dirname : '';
        const scriptFile = dir ? path.join(dir, 'box.dat') : '';
        let pick = cwdFile, why = 'cwd（取不到脚本目录）';
        if (scriptFile) {
            pick = scriptFile; why = '脚本目录';
            if (!stat(scriptFile)) {
                if (stat(cwdFile)) { pick = cwdFile; why = 'cwd（脚本目录尚无 box.dat）'; }
                else why = '脚本目录（首次创建）';
            } else if (scriptFile !== cwdFile && stat(cwdFile) && stat(cwdFile).mtimeMs > stat(scriptFile).mtimeMs) {
                pick = cwdFile; why = 'cwd（比脚本目录那份更新）';
            }
        }
        $.dataFile = pick;
        const hit = stat(pick);
        $.log(`[缓存] box.dat → ${pick}（${why}${hit ? `，${hit.size} 字节` : '，暂不存在，本轮新建'}）`);
    } catch (e) {
        try { $.log(`[缓存] box.dat 定位失败，沿用 cwd：${e.message || e}`); } catch (e2) { }
    }
}

// 本机 box.dat 里的账号（脚本自己写的那份）；Loon 下等价于 $persistentStore.read
function cacheAccounts() {
    try {
        return parseAccountList($.getdata('cmcc_data') || '');
    } catch (e) {
        return [];
    }
}

function accountKeyOf(acc) {
    return String((acc && (acc.userCheckId || acc.userName)) || '').trim();
}

// 合并 cmcc_data：缓存优先（token/sessionUid/状态都是脚本最后写下的），面板/网关快照只补缓存里没有的字段。
// ★ 必须逐字段补齐：retain5 与 cmcc_sign 共用同一份 cmcc_data，saveUsers 回写时不能把签到那边的
//   signDay/skWinDay/wedSkDay 冲掉，否则第二天签到会重签一遍。
function mergeAccountLists(cacheList, snapshotList) {
    const out = [], index = new Map();
    const put = acc => {
        const key = accountKeyOf(acc);
        if (key && index.has(key)) return;
        if (key) index.set(key, out.length);
        out.push(acc);
    };
    for (const acc of cacheList || []) {
        if (acc && typeof acc === 'object') put(Object.assign({}, acc));
    }
    for (const snap of snapshotList || []) {
        if (!snap || typeof snap !== 'object') continue;
        const key = accountKeyOf(snap);
        if (!key) continue;
        const at = index.get(key);
        if (at === undefined) { put(Object.assign({}, snap)); continue; }
        const cur = out[at];
        for (const k of Object.keys(snap)) {
            if (cur[k] === undefined || cur[k] === '' || cur[k] === null) cur[k] = snap[k];
        }
        // 日期型状态取两边较新的那个
        for (const k of ['signDay', 'skWinDay', 'wedSkDay', 'retainDay']) {
            if (String(snap[k] || '') > String(cur[k] || '')) {
                cur[k] = snap[k];
                if (k === 'skWinDay') cur.skWinPrize = snap.skWinPrize;
            }
        }
    }
    return out;
}

// 今日是否已领取：按合并后的 retainDay 数人数（日志里能直接看出这次走的是哪条分支）
function countRunToday(list, today) {
    return (list || []).filter(a => String((a && a.retainDay) || '') === String(today || '')).length;
}

// 账号变量兼容面板同名多行合并格式：row&row（每行一台手机的 JSON），也兼容单数组/单对象
function parseAccountList(raw) {
    if (!raw) return [];
    const out = [];
    const s = String(raw);
    let depth = 0, inStr = false, esc = false, start = 0;
    const emit = seg => { const a = $.toObj(seg); if (Array.isArray(a)) out.push(...a); else if (a && typeof a === 'object') out.push(a); };
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
        if (ch === '"') inStr = true;
        else if (ch === '[' || ch === '{') depth++;
        else if (ch === ']' || ch === '}') depth--;
        else if (ch === '&' && depth <= 0) { emit(s.slice(start, i)); start = i + 1; }
    }
    emit(s.slice(start));
    return out;
}

// 脚本自己维护的状态键（_state/_cache/_fail/_jar_at）：呆呆下只在 box.dat 里是新的，
// process.env 里同名的那份是面板快照，先读缓存再退回环境变量
function isLocalStateKey(key) {
    return /_state$|_cache$|_cache_|_fail$|_jar_at$/.test(String(key || ''));
}
function getEnv(...keys) {
    for (let key of keys) {
        if ($.isNode() && isLocalStateKey(key)) {
            const cached = $.getdata(key);
            if (cached) return cached;
        }
        var value = $.isNode() ? process.env[key] || process.env[key.toUpperCase()] || process.env[key.toLowerCase()] || $.getdata(key) : $.getdata(key);
        if (value) return value;
    }
}

// BoxJS 的 boolean 项在 Quantumult X 里 $prefs.valueForKey 回的是真布尔，Loon/Surge 回字符串 'true'
function isOn(v) { return v === true || v === 'true' || v === 1 || v === '1'; }
function isOff(v) { return v === false || v === 'false' || v === 0 || v === '0'; }

// 面板按名注入环境变量时同名会冲突（同名多行 → 脚本 process.env 拿不到值）。
// 面板侧改成直接从网关拉全部同名行（含被面板注入的 1 条 + 网关里其余行），手机侧维持 $.getdata。
// 返回原始值数组（每个元素是一段 JSON 串），调用方用 parseAccountList 按 & 拆。
async function getAllEnvByName(name) {
    if (!$.isNode()) return [$.getdata(name) || ''].filter(Boolean);
    const raw = [];
    const pe = process.env[name] || process.env[name.toUpperCase()] || process.env[name.toLowerCase()];
    if (pe) raw.push(pe);
    if (TOOLS_API && TOOLS_API_TOKEN) {
        try {
            const r = await Request({
                url: `${TOOLS_API}/api/daidai/env/list`, method: 'post',
                headers: { 'content-type': 'application/json', 'x-token': TOOLS_API_TOKEN },
                body: { name }, _timeout: 15000,
            });
            for (const it of (r && r.items) || []) {
                if (it.masked) { $.log(`[换票] ${name} 第 ${it.id} 行被面板遮蔽，跳过（请在呆呆面板取消遮蔽）`); continue; }
                if (it.value && !raw.includes(it.value)) raw.push(it.value);
            }
        } catch (e) {
            $.log(`[换票] 从网关拉取 ${name} 失败（沿用 process.env）：${shortMsg(e.message || e)}`);
        }
    }
    return raw;
}

// 面板按名注入环境变量时同名多行冲突 → process.env 只拿到一行 cmcc_data（一个账号列表），另一台手机的账号跑不到。
// 面板侧从网关拉全部同名行补齐；但无论哪条快照，运行状态都以本机 box.dat 为准（见 mergeAccountLists）。
async function loadCmccData() {
    if (!$.isNode()) return;
    const cached = cacheAccounts();
    if (!cached.length) $.log(`[缓存] box.dat 里没有 cmcc_data（首次运行或缓存被清），本轮只能靠面板/网关快照判断状态`);
    const raws = await getAllEnvByName('cmcc_data');   // process.env 快照 + 网关同名行（失败时内部已记日志）
    const snapshots = [];
    for (const raw of raws) snapshots.push(...parseAccountList(raw));
    const merged = mergeAccountLists(cached, snapshots);
    if (!merged.length) return;
    const today = todayBj();
    const cacheKeys = new Set(cached.map(accountKeyOf));
    const fromCache = merged.filter(a => cacheKeys.has(accountKeyOf(a))).length;
    const runToday = countRunToday(merged, today);
    $.userArr = merged;
    $.userInfo = $.toStr(merged);
    $.log(`[账号] 共 ${merged.length} 个（box.dat ${fromCache} 个 + 面板/网关补充 ${merged.length - fromCache} 个）；`
        + `今日已领 ${runToday} 个，待领 ${merged.length - runToday} 个`);
}

function debug(content, title = 'debug') {
    let start = `\n----- ${title} -----\n`;
    let end = `\n----- ${$.time('HH:mm:ss')} -----\n`;
    if ($.is_debug) {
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
        // HTTP 层超时：_timeout 只是 JS 层 Promise.race 的兜底计时，不传给 $httpClient 时
        // Loon 用自身默认（约 10s）先掐断，长耗时请求（网关换票）会报 LNHTTPClientDomain Code=1。
        // 仅当调用方显式传 _httpTimeout 时才写入 options.timeout，其它分支不传、行为保持原样。
        if (options._httpTimeout) { options.timeout = Number(options._httpTimeout); delete options._httpTimeout; }

        if ((_method.toLowerCase() === 'post' || _method.toLowerCase() === 'put') && options.body && typeof options.body === 'object') {
            options.body = JSON.stringify(options.body);
            options.headers = options.headers || {};
            if (!options.headers['Content-Type'] && !options.headers['content-type']) {
                options.headers['Content-Type'] = 'application/json';
            }
        }

        // 内部控制参数只用于本层，Node 的 got 不接受这些选项。
        const opts = Object.assign({}, options);
        delete opts._method;
        delete opts._respType;
        delete opts._timeout;
        let timer;
        try {
            return await new Promise((resolve, reject) => {
                timer = setTimeout(() => reject(new Error('请求超时')), _timeout);
                debug(_method.toUpperCase(), '[Request]');
                $[_method.toLowerCase()](opts, (error, response) => {
                    if (error && !response) return reject(error);
                    debug(String(response?.statusCode || response?.status || ''), '[response]');
                    if (_respType === 'all') return resolve(response);
                    resolve($.toObj(response?.[_respType], response?.[_respType]));
                });
            });
        } finally {
            clearTimeout(timer);
        }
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

// 脚本执行入口：本脚本只跑定时任务。凭证抓取（appTokenLogin / autoLogin）统一由
// 「中国移动签到」(cmcc_sign.js) 负责，两个脚本共用同一份 cmcc_data / cmcc_autologin_data。
!(async () => {
    await loadCmccData();  // 面板侧从网关合并全部手机的全部账号（cmcc_data 同名多行注入会冲突）
    await main();  // 主函数
})()
    .catch((e) => $.Messages.push(e.message || e) && $.logErr(e))
    .finally(async () => {
        await sendMsg($.Messages.join('\n').trimStart().trimEnd());  // 推送通知
        if ($.daidaiTasks && $.daidaiTasks.length) await Promise.all($.daidaiTasks);
        $.isNode() || $.done();
    });

// prettier-ignore
function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; return "POST" === e && (s = this.post), new Promise(((e, r) => { s.call(this, t, ((t, s, a) => { t ? r(t) : e(s) })) })) } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null) { try { return JSON.stringify(t) } catch { return e } } getjson(t, e) { let s = e; if (this.getdata(t)) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise((e => { this.get({ url: t }, ((t, s, r) => e(r))) })) } runScript(t, e) { return new Promise((s => { let r = this.getdata("@chavy_boxjs_userCfgs.httpapi"); r = r ? r.replace(/\n/g, "").trim() : r; let a = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); a = a ? 1 * a : 20, a = e && e.timeout ? e.timeout : a; const [i, o] = r.split("@"), n = { url: `http://${o}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: a }, headers: { "X-Key": i, Accept: "*/*" }, timeout: a }; this.post(n, ((t, e, r) => s(r))) })).catch((t => this.logErr(t))) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e); if (!s && !r) return {}; { const r = s ? t : e; try { return JSON.parse(this.fs.readFileSync(r)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e), a = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, a) : r ? this.fs.writeFileSync(e, a) : this.fs.writeFileSync(t, a) } } lodash_get(t, e, s = void 0) { const r = e.replace(/\[(\d+)\]/g, ".$1").split("."); let a = t; for (const t of r) if (a = Object(a)[t], void 0 === a) return s; return a } lodash_set(t, e, s) { return Object(t) !== t || (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce(((t, s, r) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[r + 1]) >> 0 == +e[r + 1] ? [] : {}), t)[e[e.length - 1]] = s), t } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, r] = /^@(.*?)\.(.*?)$/.exec(t), a = s ? this.getval(s) : ""; if (a) try { const t = JSON.parse(a); e = t ? this.lodash_get(t, r, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, r, a] = /^@(.*?)\.(.*?)$/.exec(e), i = this.getval(r), o = r ? "null" === i ? null : i || "{}" : "{}"; try { const e = JSON.parse(o); this.lodash_set(e, a, t), s = this.setval(JSON.stringify(e), r) } catch (e) { const i = {}; this.lodash_set(i, a, t), s = this.setval(JSON.stringify(i), r) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar)) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", ((t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } })).then((t => { const { statusCode: r, statusCode: a, headers: i, rawBody: o } = t, n = s.decode(o, this.encoding); e(null, { status: r, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: r, response: a } = t; e(r, a, a && s.decode(a.rawBody, this.encoding)) })) } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let r = require("iconv-lite"); this.initGotEnv(t); const { url: a, ...i } = t; this.got[s](a, i).then((t => { const { statusCode: s, statusCode: a, headers: i, rawBody: o } = t, n = r.decode(o, this.encoding); e(null, { status: s, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: s, response: a } = t; e(s, a, a && r.decode(a.rawBody, this.encoding)) })) } } time(t, e = null) { const s = e ? new Date(e) : new Date; let r = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in r) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? r[e] : ("00" + r[e]).substr(("" + r[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let r = t[s]; null != r && "" !== r && ("object" == typeof r && (r = JSON.stringify(r)), e += `${s}=${r}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", r = "", a) { const i = t => { switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: return { url: t.url || t.openUrl || t["open-url"] }; case "Loon": return { openUrl: t.openUrl || t.url || t["open-url"], mediaUrl: t.mediaUrl || t["media-url"] }; case "Quantumult X": return { "open-url": t["open-url"] || t.url || t.openUrl, "media-url": t["media-url"] || t.mediaUrl, "update-pasteboard": t["update-pasteboard"] || t.updatePasteboard }; case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, r, i(a)); break; case "Quantumult X": $notify(e, s, r, i(a)); case "Node.js": }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), r && t.push(r), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, t.stack) } } wait(t) { return new Promise((e => setTimeout(e, t))) } done(t = {}) { const e = ((new Date).getTime() - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${e} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }
