/**
 * 脚本名称：移动七日夺宝
 * 活动规则：中国移动 App「每日登录活动」H5 —— 七日打卡分百万（连续打卡领奖）+ 天天来夺宝（每天 1 次，打卡获得）
 * 脚本说明：全自动、本地零加密（加密与换票全在取凭证网关里）：换 User-Token 先用 cmcc_data 里的大网 uid
 *            （cmcc_sign 换票时顺手写入，不顶号），换不到才回落到重放「中国移动签到」抓的 autoLogin 传参（会顶号）
 * 环境变量：cmcc_autologin_data(由 cmcc_sign 抓) / cmcc_sevenday_prize_cfg(本脚本抓) / @tools.address / @tools.token
 *           / cmcc_sevenday_prize_phone(兜底手机号) / cmcc_sevenday_prize_zw(ZWRisk 设备 cookie) / cmcc_sevenday_prize_gdp(gdp cookie jar)
 *           / cmcc_sevenday_prize_debug
 *           ↑ zw/gdp 开着抓包进一次活动页就自动填充（GetCfg 收割）；不填时 zw 缺省无、gdp 由网关按手机号现造
 * 更新时间：2026-11-04
 *
------------------ Surge 配置 ------------------
# 一个模块：抓取（进活动页即触发，含设备 cookie 收割）+ 定时都在 rewrite/surge/cmcc_sevenday_prize.sgmodule 里

[Script]
中国移动抓活动参数 = type=http-request,pattern=^https?:\/\/dev\.coc\.10086\.cn\/coc\/(web6\/dailyLoginEvent(?!\/assets)|activities\/prize\/(drawDayNum|consecutiveClockInQuery|clockIn|templatePrize)),requires-body=1,max-size=0,timeout=60,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sevenday_prize.js,script-update-interval=0
中国移动抓七日金额 = type=http-response,pattern=^https?:\/\/dev\.coc\.10086\.cn\/coc\/web6\/dailyLoginEvent\/assets\/index-,requires-body=1,max-size=2097152,timeout=60,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sevenday_prize.js,script-update-interval=0

移动七日夺宝 = type=cron,cronexp="5 8 * * *",wake-system=1,timeout=600,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sevenday_prize.js,script-update-interval=0

[MITM]
hostname = %APPEND% dev.coc.10086.cn

------------------- Loon 配置 -------------------

[Script]
cron "5 8 * * *" script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sevenday_prize.js, timeout=600, tag=移动七日夺宝
http-request ^https?:\/\/dev\.coc\.10086\.cn\/coc\/(web6\/dailyLoginEvent(?!\/assets)|activities\/prize\/(drawDayNum|consecutiveClockInQuery|clockIn|templatePrize)) script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sevenday_prize.js,requires-body=true,timeout=60,tag=移动抓活动参数
http-response ^https?:\/\/dev\.coc\.10086\.cn\/coc\/web6\/dailyLoginEvent\/assets\/index- script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sevenday_prize.js,requires-body=true,timeout=60,tag=移动抓七日金额

[Mitm]
hostname = dev.coc.10086.cn

--------------- Quantumult X 配置 ---------------

[rewrite_local]
^https?:\/\/dev\.coc\.10086\.cn\/coc\/(web6\/dailyLoginEvent(?!\/assets)|activities\/prize\/(drawDayNum|consecutiveClockInQuery|clockIn|templatePrize)) url script-request-body https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sevenday_prize.js
^https?:\/\/dev\.coc\.10086\.cn\/coc\/web6\/dailyLoginEvent\/assets\/index- url script-response-body https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sevenday_prize.js

[task_local]
5 8 * * * https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sevenday_prize.js, tag=移动七日夺宝, img-url=https://raw.githubusercontent.com/jy0703/scripts/main/icons/cmcc.png, enabled=true

[MITM]
hostname = dev.coc.10086.cn
 */

const $ = new Env('移动七日夺宝');
$.is_debug = isOn(getEnv('cmcc_sevenday_prize_debug', 'is_debug'));
$.Messages = [];
// 抓包即时推送呆呆的未决请求：入口 $.done() 前必须等完，否则 Loon/Surge 会掐断异步 POST
$.daidaiTasks = [];

const COC = 'https://dev.coc.10086.cn';
// 活动参数：内置默认值够跑当期活动，抓一次活动页会写进 cmcc_sevenday_prize_cfg 覆盖（活动改期不用改代码）
const DEFAULT_CFG = {
    drawActivityId: '2125485811118845952',    // 天天来夺宝（每日抽奖）—— 2026-11-28 HAR 实测
    clockInActivityId: '2125475757811294208', // 七日打卡分百万（连续打卡）—— 2026-11-28 HAR 实测
    touchCode: 'P00000005743',                // 页面 channelId
    pageId: '2090341662452445184',
    clockInRewards: ['1.0', '0.6', '0.5', '0.5', '0.6', '0.7', '1.1'], // 七日金额表只在页面包里，接口不回
    clockInTotal: '5',                        // 集满后的话费券面额
    cocEnVersion: '1586234121417629696',      // 打卡请求头 coc-en-version：页面 service chunk 写死，H5 一发版就变，抓包自动覆盖
};
// 已知失效的历史活动号：活动换期后，boxjs 里旧的抓包覆盖不能继续压过新默认值
const STALE_IDS = new Set(['2110928691993350144', '2110926553960751104']);
const LEDGER_KEY = 'cmcc_sevenday_prize_ledger';   // 当日打卡账本：只防重复提交，落地仍以服务端日期列表为准
const CFG_KEY = 'cmcc_sevenday_prize_cfg';
const UA_H5 = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.5.8/CMCCIT';  // HAR[507/508] 真机值（原 12.5.6/12.5.7）
const AUTOLOGIN_KEY = 'cmcc_autologin_data';
// 取凭证网关：与 cmcc_sign 共用同一份配置
const TOOLS_API = (getEnv('TOOLS_API', '@tools.address') || '').replace(/\/+$/, '');
const TOOLS_API_TOKEN = getEnv('TOOLS_API_TOKEN', '@tools.token') || '';

let cfg = Object.assign({}, DEFAULT_CFG);
const pageUrl = () => `${COC}/coc/web6/dailyLoginEvent/index?pageId=${cfg.pageId}&channelId=${cfg.touchCode}`;

// 只认白名单字段、且形状对得上，手填/抓错都不会把请求拼坏
function isCfgVal(key, val) {
    if (key === 'clockInRewards') return Array.isArray(val) && val.length > 0 && val.length <= 31 && val.every((x) => /^\d+(\.\d+)?$/.test(String(x)));
    if (key === 'clockInTotal') return typeof val === 'string' && /^\d+(\.\d+)?$/.test(val.trim());
    return typeof val === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(val.trim());
}

function pickCfg() {
    const out = {};
    for (const k of Object.keys(DEFAULT_CFG)) out[k] = cfg[k];
    return out;
}

function loadCfg() {
    const raw = getEnv(CFG_KEY) || '';
    const src = (typeof raw === 'string' ? $.toObj(raw, null) : raw) || {};
    for (const k of Object.keys(DEFAULT_CFG)) {
        if (!isCfgVal(k, src[k])) continue;
        const v = k === 'clockInRewards' ? src[k].map(String) : String(src[k]).trim();
        // 旧期活动号已失效：忽略覆盖，用内置当期值（否则抓过一次就永远卡在死活动上）
        if (STALE_IDS.has(String(v))) continue;
        cfg[k] = v;
    }
    cfg.capturedAt = String(src.capturedAt || '');
    return cfg;
}

// ---------- coc 接口 ----------
function apiHeaders(extra) {
    const h = {
        'content-type': 'application/json',
        accept: 'application/json, text/plain, */*',
        origin: COC,
        referer: pageUrl(),
        'user-agent': UA_H5,
        // 真机抓包里 H5 请求带这些（Chromium 套 iPhone UA 的画像的一部分）
        'accept-language': 'zh-CN,zh-Hans;q=0.9',
        'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty',
    };
    const t = $.user && $.user.token;
    if (t) h.Cookie = `User-Token=${t}`;
    return Object.assign(h, extra || {});
}

// 单次 POST（不重试）——查询类接口专用；副作用接口的"重试"必须走带幂等复查的上层流程
async function cocPost(path, body, extraHeaders) {
    const res = await Request({
        url: COC + path, method: 'POST', headers: apiHeaders(extraHeaders),
        body: JSON.stringify(body), _respType: 'all', _timeout: 20000,
    });
    if (!res) throw new Error(`${path} 无响应`);
    let out = null;
    try { out = $.toObj(res.body, null); } catch (e) { }
    if (!out) throw new Error(`${path} 非 JSON 响应（HTTP ${res.status || res.statusCode}）`);
    if ($.is_debug) $.log(`[${path}] HTTP ${res.status || res.statusCode} ${String(res.body).slice(0, 200)}`);
    return out;
}

// 可重试的查询：仅对"瞬时故障"（网络/无响应/非JSON/5xx/限流码 203）重试，业务明确拒绝（40/参数错）立即返回
const RETRY_CODES = new Set(['203', '429', '500', '502', '503', '504']); // 203=活动太火爆（HAR 425 实测）
function retryable(out) {
    if (!out) return true;                                   // 无响应/非 JSON 交给调用方传 null
    const c = String(out.code || '');
    return RETRY_CODES.has(c) || /太火爆|稍后再试|系统繁忙/.test(String(out.message || ''));
}
async function cocQuery(path, body, extraHeaders, opt = {}) {
    const max = Math.max(1, Math.min(4, Number(opt.max || 3)));   // 最多 3 次尝试
    const gap = Math.max(100, Math.min(5000, Number(opt.gap || 1200)));
    let last = null, err = '';
    for (let i = 1; i <= max; i++) {
        try {
            const out = await cocPost(path, body, extraHeaders);
            if (!retryable(out)) return out;                     // 业务结论，立即返回
            last = out;
            err = `${out.code} ${out.message || ''}`;
        } catch (e) {
            err = String(e.message || e).slice(0, 120);
        }
        if (i < max) {
            $.log(`[重试 ${i}/${max - 1}] ${path}：${err} → ${gap * i}ms 后重试`);
            await $.wait(gap * i);                             // 线性退避，避免瞬间连打
        }
    }
    if (last) return last;                                       // 限流到顶：交给上层按 code 判读，不误报为"无响应"
    throw new Error(`${path} 重试 ${max} 次仍失败：${err}`);
}

async function gatewayTools(path, body) {
    if (!TOOLS_API) throw new Error('未填 @tools.address（boxjs「取凭证网关(tools)」分区）');
    if (!TOOLS_API_TOKEN) throw new Error('填了 @tools.address 但没填 @tools.token');
    return await Request({
        url: `${TOOLS_API}${path}`, method: 'post',
        headers: { 'content-type': 'application/json', 'x-token': TOOLS_API_TOKEN },
        body, _timeout: 30000,
    });
}

// cmcc_data 里找「中国移动签到」换票时存下的大网 uid：有它就只走 loginCheck，不重放 autoLogin（不顶号、不惹风控）
function pickSessionUid() {
    const arr = $.toObj($.getdata('cmcc_data'), []) || [];
    const hits = (Array.isArray(arr) ? arr : []).filter((u) => u && u.sessionUid);
    if (!hits.length) return null;
    if (hits.length > 1) $.log(`[凭证] cmcc_data 里有 ${hits.length} 个带大网 uid 的账号，先用第一个`);
    const u = hits[0];
    let phone = '';
    try { const p = BigInt('0x' + String(u.userCheckId)).toString(); if (/^1\d{10}$/.test(p)) phone = p; } catch (e) { }
    return { sessionUid: String(u.sessionUid), phone };
}

// 换 User-Token：先用 cmcc_data 里的大网 uid（不顶号），换不到（没有/过期/被拒）才重放 autoLogin
async function fetchUserToken(autologin) {
    const u = pickSessionUid();
    if (u) {
        let why = '';
        try {
            const t = await gatewayTools('/api/cmcc/usertoken', { sessionUid: u.sessionUid, cfg: pickCfg() });
            if (t && t.userToken) {
                if (!t.phone) t.phone = u.phone;
                $.log(`[凭证] 用 cmcc_data 的大网 uid 换到 User-Token（${String(t.userToken).length} 字符，没重放 autoLogin）`);
                return t;
            }
            why = String((t && (t.error || t.message)) || '响应为空').slice(0, 90);
        } catch (e) { why = String(e.message || e).slice(0, 90); }
        $.log(`[凭证] ⚠️ 大网 uid 没换出 User-Token（${why}），回落到 autoLogin 重放`);
    }
    if (!autologin || !autologin.url || !autologin.body) {
        throw new Error(u ? '大网 uid 换不到、又没有 cmcc_autologin_data 可重放：在「中国移动签到」插件开「捕获 autoLogin」进一次 App' : `既没有 cmcc_data 里的大网 uid，也没有 ${AUTOLOGIN_KEY}：先在签到插件开「捕获 autoLogin」抓一次传参`);
    }
    const body = Object.assign({}, autologin, { cfg: pickCfg() });
    let r = null, why = '';
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            r = await gatewayTools('/api/cmcc/usertoken', body);
        } catch (e) {
            r = null;
            why = String(e.message || e);
        }
        if (r && r.userToken) { $.log('[凭证] 用 autoLogin 重放换到 User-Token（本次会顶掉 App 当前登录）'); return r; }
        why = why || String((r && (r.error || r.message)) || '响应为空');
        // 风控要求验证（2141xx）、或网关还没有这个路由（跑的是旧进程），都不必再试——重试用只会加重风控
        if (/2141\d\d/.test(why) || /接口不存在|404/.test(why)) break;
        if (attempt < 3) await $.wait(1000 * attempt);
    }
    if (why.includes('214103')) throw new Error(`${why} —— 短时间换票太频繁被风控拦住，要人脸识别：去 App 里过一次人脸（或等几小时），这期间别再重跑本脚本`);
    if (why.includes('214100')) throw new Error(`${why} —— App 侧风控要求验证：开着抓取，在 App 里过一遍验证/重新登录再跑`);
    if (/接口不存在|404/.test(why)) throw new Error('网关还没有 /api/cmcc/usertoken，重启取凭证网关后再跑');
    throw new Error(`换 User-Token 失败：${why}`);
}

// 手机号：换票那次的号码优先（打卡 payload 的 account 必须和 User-Token 同一个号），
// 其次 cmcc_sevenday_prize_phone，最后从 cmcc_data 的 userCheckId 还原。
// 早期是 boxjs 手填优先：多号场景下手填的是另一个号，拿 A 的 token 打 B 的号，风控必拒（code=10）
function phoneOfUser() {
    const tokenPhone = String(($.user && $.user.phone) || '').replace(/\D/g, '');
    const direct = String(getEnv('cmcc_sevenday_prize_phone') || '').replace(/\D/g, '');
    if (/^1\d{10}$/.test(direct) && /^1\d{10}$/.test(tokenPhone) && direct !== tokenPhone) {
        $.log(`[凭证] ⚠️ boxjs 手填号码 ${direct.slice(0, 3)}****${direct.slice(7)} 与本次 User-Token 的号码 ${tokenPhone.slice(0, 3)}****${tokenPhone.slice(7)} 不一致，按 token 的号码打卡`);
    }
    if (/^1\d{10}$/.test(tokenPhone)) return tokenPhone;
    if (/^1\d{10}$/.test(direct)) return direct;
    const arr = $.toObj($.getdata('cmcc_data'), []) || [];
    for (const u of Array.isArray(arr) ? arr : []) {
        if (u && u.userCheckId) {
            try { const p = BigInt('0x' + String(u.userCheckId)).toString(); if (/^1\d{10}$/.test(p)) return p; } catch (e) { }
        }
    }
    return '';
}

function clockInAmount(days) {
    return cfg.clockInRewards.slice(0, Math.max(0, Math.min(Number(days) || 0, cfg.clockInRewards.length)))
        .reduce((sum, x) => sum + Number(x), 0).toFixed(1);
}

// 打卡密文由网关的 wasm 出：wasm 的 g_dt() 要自己发一次 POST /coc/wasmrc/gDT 取设备令牌（请求得带 User-Token），
// 手机脚本环境里没有 fetch、那个字段就是空的，服务端只回「参数不合法/领取失败」，所以整段 wasm 放网关里跑。
// gdp cookie 两条腿都要（11-04 实测 code 0 的形态）：网关灌进 payload 的 document.cookie + 请求头一起带
// gdp cookie：boxjs 配了用真机抓包值；没配则网关按手机号自动造（tools/cmcc/gdpjar.js，同号稳定同设备身份）
const GDP_COOKIES = (getEnv('cmcc_sevenday_prize_gdp') || '').split(';').map(s => s.trim()).filter(Boolean);
async function clockInToday() {
    const phone = phoneOfUser();
    if (!phone) throw new Error('拿不到手机号：boxjs 填 cmcc_sevenday_prize_phone，或让 cmcc_data 里有该账号');
    const c = await gatewayTools('/api/cmcc/clockin', {
        lotteryId: cfg.clockInActivityId, account: phone, pageId: cfg.pageId, touchCode: cfg.touchCode,
        // page 必须给：wasm 里的 location.href 就是它，不给的话密文里是 .../dailyLoginEvent/（无 index 无参数），
        // 而请求头 Referer 是 .../index?pageId=…&channelId=…，同一个"页面"两个形态，风控一眼看出是拼的
        page: pageUrl(), enVersion: cfg.cocEnVersion,
        userToken: $.user && $.user.token, zw: getEnv('cmcc_sevenday_prize_zw') || undefined, gdp: GDP_COOKIES,
    });
    if (!c || (!c.cocEnContent && !c.cocAurora)) throw new Error(`网关没出打卡密文：${(c && (c.error || c.message)) || '响应为空'}`);
    assertCipher(c);                                   // 形态不对直接拒，不发半吊子请求
    // 风控参数缺口提示：网关检测到 _zw/deviceToken 形态问题时透传，明确告知而不伪造
    for (const w of (Array.isArray(c.warnings) ? c.warnings : [])) $.log(`[风控提示] ⚠️ ${w}`);
    if ($.is_debug) $.log(`[打卡密文] aurora=${String(c.cocAurora).length} content=${String(c.cocEnContent).length} gdt=${$.toStr(c.gdt || {}, '{}')}`);
    // 头腿的 jar 直接用网关回传那串（已含 _zw 且顺序与密文内 document.cookie 同源）：
    // 早期这里再按 GDP_COOKIES 拼一次，会拼出一份和密文不一致的头腿
    const jar = (Array.isArray(c.gdpJar) ? c.gdpJar : []).filter(x => !/^User-Token=/.test(x));
    const cookie = ['User-Token=' + ($.user && $.user.token), ...jar].join('; ');
    const r = await cocPost('/coc/activities/prize/clockIn', { cocEnContent: c.cocEnContent }, { 'coc-aurora': c.cocAurora, 'coc-en-version': c.cocEnVersion, cookie });
    if ($.is_debug || String(r.code) !== '0') $.log(`[打卡回包] ${explainCode(r.code, r.message)} data=${$.toStr(r.data || {}, '{}')}`);
    return r;
}

// 活动按北京时间算日期（跑在手机上时本地就是 +8，但 Node/UTC 环境直接取本地日期会差一天）
function todayBj() {
    const t = new Date(Date.now() + 8 * 3600 * 1000);
    return t.getUTCFullYear() + String(t.getUTCMonth() + 1).padStart(2, '0') + String(t.getUTCDate()).padStart(2, '0');
}

// ---------- 幂等账本 / 异常映射 / 出参校验 ----------
// 账本只记"今天发起过打卡提交"，不是判定成功的依据（判定只认服务端 clockInDateList）。
// 作用：同一天多轮定时（00:58/07:58）里，即便服务端显示未落地，也不重复提交——避免重复打卡惹风控。
function ledgerRead() {
    const x = $.toObj($.getdata(LEDGER_KEY) || '', null);
    return x && typeof x === 'object' ? x : {};
}
function ledgerSubmittedToday(today, activityId) {
    const l = ledgerRead();
    return l.date === today && String(l.activityId || '') === String(activityId) && l.submitted === true;
}
function ledgerMarkSubmitted(today, activityId, extra) {
    $.setdata($.toStr(Object.assign({ date: today, activityId: String(activityId), submitted: true, at: new Date().toISOString() }, extra || {})), LEDGER_KEY);
}

// 异常码 → 人话提示（HAR 实测：0 成功 / 203 太火爆 / 10 领取失败 / 40 token 被拒）
function explainCode(code, msg) {
    const c = String(code || '');
    const m = String(msg || '');
    const known = {
        '0': '成功', '10': '领取失败（属领奖那一层，奖励未在这一步发）',
        '40': 'User-Token 被拒，重抓 autoLogin 再跑',
        '203': '活动太火爆被限流，稍后重试',
        '50': '设备令牌校验失败，网关 gDT 取票可能没成功',
    };
    return `${c}${known[c] ? '（' + known[c] + '）' : ''}${m ? ' ' + m : ''}`;
}

// 出参校验：密文形态不对就不发请求（真机 clockIn 体 9287B / aurora 344 字符 / en-version 1586234121417629696）
function assertCipher(c) {
    if (!c || !c.cocEnContent || !c.cocAurora) throw new Error('网关没出打卡密文');
    const content = String(c.cocEnContent), aurora = String(c.cocAurora);
    if (content.length < 4000) throw new Error(`打卡密文异常：content 仅 ${content.length} 字符（真机约 9287），拒绝提交`);
    if (aurora.length !== 344) throw new Error(`打卡签名异常：coc-aurora 仅 ${aurora.length} 字符（真机 344），拒绝提交`);
    const ver = String(c.cocEnVersion || '');
    if (ver && !/^\d{10,20}$/.test(ver)) throw new Error(`coc-en-version 形态异常：${ver.slice(0, 30)}`);
    return true;
}

// 主函数：一个 autoLogin 信封 = 一个账号
async function main() {
    loadCfg();
    // 启动前验证：参数形态不对就早失败，避免拿错活动号跑一整条换票+打卡链
    for (const k of ['clockInActivityId', 'drawActivityId']) {
        if (!/^\d{10,20}$/.test(String(cfg[k]))) throw new Error(`活动参数 ${k} 不合法：${String(cfg[k]).slice(0, 30)}（进活动页重新抓包）`);
    }
    if (!Array.isArray(cfg.clockInRewards) || !cfg.clockInRewards.length) throw new Error('七日金额表为空，进活动页重新抓包');
    let autologin = getEnv(AUTOLOGIN_KEY) || '';
    if (typeof autologin === 'string') autologin = $.toObj(autologin, null);
    const okAuto = !!(autologin && autologin.url && autologin.body);
    if (!okAuto && !pickSessionUid()) {
        throw new Error(`既没有 cmcc_data 里的大网 uid，也没有 ${AUTOLOGIN_KEY}：在「中国移动签到」插件开「捕获 autoLogin」进一次 App 抓传参 ❌`);
    }
    const age = (okAuto && autologin.capturedAt) ? `（autoLogin 抓于 ${((Date.now() - Date.parse(autologin.capturedAt)) / 86400000).toFixed(1)} 天前）` : '';
    $.log(`\n🌀 开始执行${age}\n`);
    if (cfg.capturedAt) $.log(`[活动参数] 抓于 ${((Date.now() - Date.parse(cfg.capturedAt)) / 86400000).toFixed(1)} 天前 · 抽奖 ${cfg.drawActivityId} · 打卡 ${cfg.clockInActivityId}`);
    $.messages = [];
    $.user = { autologin };
    try {
        await runAccount($.user);
    } catch (e) {
        $.messages.push(`❌ 异常: ${String(e.message || e).slice(0, 100)}`);
        $.logErr(e);
    }
    $.Messages = [`🔹 账号 移动七日夺宝: ${$.user.userName || '未命名'}`].concat($.messages);
}

// 单个账号：打卡 + 抽奖
async function runAccount(account) {
    const say = (t) => { $.messages.push(t); $.log(t); };

    // ① 换票
    try {
        const t = await fetchUserToken(account.autologin);
        account.token = t.userToken;
        account.phone = String(t.phone || '');
        const tail = String(t.phone || '').slice(-4) || String(t.maskedMobile || '').slice(-4);
        account.userName = tail ? `尾号 ${tail}` : '未命名';
    } catch (e) { say(`❌ 换票: ${e.message || e}`); return; }

    // ② 打卡：必须先打卡再查次数，否则漏掉今天这次抽奖
    // 查询类接口走带退避的重试；副作用接口 clockIn 不盲目重试，改由"账本 + 服务端日期复查"保证幂等
    const ci = await cocQuery('/coc/activities/prize/consecutiveClockInQuery', { activityId: cfg.clockInActivityId });
    if (String(ci.code) === '40') { say(`❌ 查打卡进度：${explainCode(ci.code, ci.message)}`); return; }
    if (String(ci.code) !== '0') { say(`❌ 查打卡进度失败：${explainCode(ci.code, ci.message)}（本次未提交打卡）`); return; }
    const ciData = ci.data || {};
    const days = Array.isArray(ciData.clockInDateList) ? ciData.clockInDateList : [];
    const today = todayBj();
    const checkedToday = days.includes(today);
    const allDone = String(ciData.taskCompleted) === '0';       // '0' = 七天已集满（与页面同判据）
    $.log(`[七日打卡] 进度 ${days.length}/${cfg.clockInRewards.length} 天 · 已累计 ${clockInAmount(days.length)} 元 · ${checkedToday ? '今天已打' : '今天未打'}${allDone ? ' · 已集满' : ''}`);

    // 进度查询是唯一权威判据：今天已在列表 → 任何轮次都整步跳过提交（幂等第一层）
    if (checkedToday) {
        say(`✅ 七日打卡今日已落地（进度 ${days.length}/${cfg.clockInRewards.length}），本轮跳过提交`);
    } else if (ledgerSubmittedToday(today, cfg.clockInActivityId)) {
        // 第二层：服务端还没显示今天，但账本记着今天已提交过。绝不重复提交，只复查。
        say('⏳ 今日已提交过打卡、服务端尚未显示，按幂等规则跳过重复提交，仅复查落地');
    } else {
        // 首次提交：先落账本再发请求（先记账可防"请求超时但服务端已收"导致的重复提交）
        ledgerMarkSubmitted(today, cfg.clockInActivityId);
        let code = '', msg = '', notSent = false;
        try {
            const r = await clockInToday();
            code = String(r.code); msg = String(r.message || '');
        } catch (e) {
            msg = String(e.message || e).slice(0, 100);
            // 密文没生成出来 = 请求根本没发出，属"未提交"：清账本允许下次重试，不做落地复查
            notSent = /网关没出|密文异常|签名异常|en-version|打卡密文/.test(msg);
            $.log(`[七日打卡] clockIn 异常${notSent ? '（未发出请求）' : ''}: ${msg}`);
        }
        if (notSent) {
            $.setdata('', LEDGER_KEY);
            say(`❌ 打卡未提交（密文生成失败）：${msg}。请检查 @tools.address 网关与 wasm 后重试`);
        } else {
            // 回包码不能当结论：实测 code:0 但 data 全 null，code:10/40 但日期照样记上（奖励不在这步发）
            // 唯一判据是复查 clockInDateList 里有没有今天：立即查 → 延迟查（落地有秒级延迟）
            const qProgress = async () => {
                try {
                    const r = await cocQuery('/coc/activities/prize/consecutiveClockInQuery', { activityId: cfg.clockInActivityId }, null, { max: 2, gap: 800 });
                    return ((String(r.code) === '0' && r.data) || {}).clockInDateList || [];
                } catch (e) { $.log(`[复查] 进度查询异常：${e.message || e}`); return null; }
            };
            let daysAfter = await qProgress();
            if (daysAfter && !daysAfter.includes(today)) {
                await $.wait(5000);
                daysAfter = await qProgress();
            }
            const landed = !!(daysAfter && daysAfter.includes(today));
            if (landed || /已签到/.test(msg)) {
                const got = (daysAfter && daysAfter.length) || Number(days.length) + 1;
                const reward = cfg.clockInRewards[got - 1];
                say(`✅ 七日打卡完成：进度 ${got}/${cfg.clockInRewards.length} 天 · 累计 ${clockInAmount(got)} 元${reward ? `（今日 ${reward} 元）` : ''}${code === '0' ? '' : `；clockIn 回 ${explainCode(code, msg)}，以日期复查为准`}`);
                if (got >= cfg.clockInRewards.length) say(`✅ 已集满 ${cfg.clockInRewards.length} 天，可领 ${cfg.clockInTotal} 元话费券`);
            } else if (code === '40' || /2141\d\d/.test(msg)) {
                // 风控/票据问题：记账保留，但明确告知不要盲目重跑
                say(`❌ 打卡被拒：${explainCode(code, msg)}。今日已记账防重复，请先处理票据/验证，勿连续重跑`);
            } else {
                say(`⚠️ 打卡已提交但日期未落地：${explainCode(code, msg)}。账本已记，本轮不重复提交；请稍后在 App 核对，勿连续重跑`);
            }
        }
    }
    if (days.length >= cfg.clockInRewards.length && !checkedToday) {
        say(`✅ 七日打卡已满 ${cfg.clockInRewards.length} 天：累计 ${clockInAmount(days.length)} 元，可领 ${cfg.clockInTotal} 元话费券`);
    }

    // ③ 今日次数：只看 dayRemainNum，本月/总剩余是累计值，与当天无关
    let left = 0;
    {
        let st;
        try { st = await cocQuery('/coc/activities/prize/drawDayNum', { activityId: cfg.drawActivityId }); }
        catch (e) { say(`❌ 查次数失败（重试后仍不可用）：${e.message || e}`); return; }
        if (String(st.code) === '40') { say('❌ User-Token 被拒（code=40）：重抓一次 autoLogin 再跑'); return; }
        if (String(st.code) !== '0') { say(`❌ 查次数失败：${explainCode(st.code, st.message)}`); return; }
        left = Number((st.data || {}).dayRemainNum || 0);
        $.log(left <= 0 ? '[夺宝] 今日可抽 0 次，不抽奖' : `[夺宝] 今日可抽 ${left} 次`);
    }

    // ④ 抽奖：次数全看服务端给的 dayRemainNum
    let n = 0;
    const drew = [];
    while (left > 0) {
        n++;
        const r = await cocPost('/coc/activities/prize/templatePrize', { activityId: cfg.drawActivityId, touchCode: cfg.touchCode });
        if (String(r.code) !== '0') {
            // 副作用接口不重试：抽奖请求可能已扣次数，重试会多扣。如实提示去 App 核对。
            say(`❌ 抽奖: ${explainCode(r.code, r.message)}（未自动重试，次数可能已扣，请到 App 核对后再跑）`);
            break;
        }
        const pr = r.data || {};
        drew.push(pr);
        $.log(`[夺宝] 第 ${n} 次：prizeId=${pr.prizeId} code=${pr.prizeCode}`);
        left--;
        await $.wait(1200);
    }
    if (drew.length) {
        // 抽奖接口只回 prizeId/prizeCode，奖品名要查订单列表；"感谢参与"(skuType 99) 就是未中奖
        const or = await cocPost('/coc/activities/prize/activityOrderList', { activityId: cfg.drawActivityId });
        const orders = (or.code === '0' && (or.data || {}).activityOrderDTO) || [];
        for (const d of drew) {
            const o = orders.find((x) => String(x.prizeId) === String(d.prizeId));
            if (!o) { say(`⚠️ 夺宝: 已抽奖，奖品名待确认（prizeId ${d.prizeId}）`); continue; }
            const name = String(o.skuName || d.skuName || '').trim();
            if (!name || name.includes('感谢参与') || name.includes('谢谢参与') || Number(o.skuType) === 99) say('✅ 夺宝: 未中奖');
            else say(`🎉 夺宝中奖：${name}${d.prizeCode ? `（券码 ${d.prizeCode}）` : ''}`);
        }
        const after = await cocPost('/coc/activities/prize/drawDayNum', { activityId: cfg.drawActivityId });
        if (after.code === '0') $.log(`[夺宝] 抽完今日剩 ${(after.data || {}).dayRemainNum} 次`);
    }
}

// 抓活动参数：页面 URL 给 pageId/channelId，三个业务接口给 activityId，活动包体给七日金额表，
// 打卡请求头给 coc-en-version（H5 发版就变，抓不到就会拿旧版号去撞风控）
function GetCfg() {
    try {
        const req = $request || {};
        const url = String(req.url || '');
        let patch = null;
        const query = (name) => {
            const m = new RegExp('[?&]' + name + '=([^&#]+)').exec(url);
            return m ? decodeURIComponent(m[1]) : '';
        };
        if (/\/coc\/activities\/prize\/(drawDayNum|templatePrize)/.test(url)) patch = { drawActivityId: bodyId(req) };
        else if (/consecutiveClockInQuery/.test(url)) patch = { clockInActivityId: bodyId(req) };
        else if (/\/coc\/activities\/prize\/clockIn/.test(url)) {
            // 真机打卡请求是 coc-en-version 的唯一真值来源，形态不对就不写（宁可用内置值，也不写脏值）
            const ver = hdrOf(req.headers, 'coc-en-version');
            patch = Object.assign({ clockInActivityId: bodyId(req) }, /^\d{10,20}$/.test(ver) ? { cocEnVersion: ver } : {});
        }
        else if (/\/coc\/web6\/dailyLoginEvent\/assets\/index-/.test(url)) patch = rewardsOf(String((typeof $response !== 'undefined' && $response.body) || ''));
        else if (/\/coc\/web6\/dailyLoginEvent\//.test(url)) patch = { pageId: query('pageId'), touchCode: query('channelId') };
        if (patch) saveCfg(patch);
        harvestDeviceCookies(req, url);
    } catch (e) {
        $.log('❌ 活动参数获取失败'), $.log(e);
    }
}

// 抓包客户端给的头名大小写不统一（Surge/Loon 小写、QX 原样），统一按小写查
function hdrOf(hs, name) {
    const key = String(name).toLowerCase();
    for (const k of Object.keys(hs || {})) if (String(k).toLowerCase() === key) return String(hs[k] == null ? '' : hs[k]).trim();
    return '';
}

// 顺带收割设备 cookie：App 打开活动页的请求头里自带 _zw_kvani5r（ZWRisk，生成不了只能抓）与 gdp_*，
// 抓到就写进本脚本 boxjs 键，cron 端自动可用；值没变不写，避免每次刷屏
function harvestDeviceCookies(req, url) {
    if (!/dev\.coc\.10086\.cn\/coc\/(web6\/dailyLoginEvent|activities\/prize)\//.test(url)) return;
    const hs = req.headers || {};
    const ck = String(hs.cookie || hs.Cookie || '');
    if (!ck) return;
    const zw = (ck.match(/_zw_kvani5r=([^;\s]+)/) || [])[1] || '';
    if (zw && $.getdata('cmcc_sevenday_prize_zw') !== zw) {
        $.setdata(zw, 'cmcc_sevenday_prize_zw');
        pushDaidai({ boxjs: [['cmcc_sevenday_prize_zw', zw]] });
        $.log(`[抓取] _zw_kvani5r 已更新（${zw.length} 字符）→ cmcc_sevenday_prize_zw`);
    }
    // 会话 id 每次回访轮换，带旧的等于自报"同一设备的会话对不上"，整条剔掉（原正则多写一位下划线，
    // 真名是 9e4e5fa7244c6b6e_gdp_session_id，一条都没拦住）；剩下的按"密文前五"排序：
    // document.cookie 只收前 5 条，gdp_user_id 必须排最前，cs1/gio_id 紧跟
    const rank = (c) => (/gdp_user_id=/.test(c) ? 0 : /_gdp_cs1=/.test(c) ? 1 : /_gdp_gio_id=/.test(c) ? 2 : 3);
    const gdps = ck.split(/;\s*/)
        .filter(c => /^[^=]*gdp_[a-z0-9_]+=/.test(c) && !/_?gdp_session_id/.test(c))
        .sort((a, b) => rank(a) - rank(b));
    if (gdps.length) {
        const jar = gdps.join('; ');
        if ($.getdata('cmcc_sevenday_prize_gdp') !== jar) {
            $.setdata(jar, 'cmcc_sevenday_prize_gdp');
            pushDaidai({ boxjs: [['cmcc_sevenday_prize_gdp', jar]] });
            $.log(`[抓取] gdp cookie 已更新（${gdps.length} 条）→ cmcc_sevenday_prize_gdp`);
        }
    }
}

function bodyId(req) {
    const b = typeof req.body === 'string' ? $.toObj(req.body, null) : req.body;
    return (b && b.activityId) || '';
}

// 页面包里的形态：rewards:Object.freeze(["1.0",...].map(...)),total:5
function rewardsOf(text) {
    const m = /rewards:Object\.freeze\(\[((?:"[\d.]+"\s*,?\s*)+)\]/.exec(text);
    if (!m) return null;
    const list = (m[1].match(/"[\d.]+"/g) || []).map((x) => x.replace(/"/g, ''));
    const out = {};
    if (list.length) {
        out.clockInRewards = list;
        const t = /total:(\d+)/.exec(text.slice(m.index, m.index + 400));
        if (t) out.clockInTotal = t[1];
    }
    return Object.keys(out).length ? out : null;
}

// 只在真的不同时动手：与已存值相同不动，抓回的就是内置默认值也不动（否则定时任务自己的请求会把这份参数"抓"回来）；
// 反过来，若 App 已经回到默认值而这里还压着旧覆盖，就把那一项撤掉，免得一直用错期的参数跑
function saveCfg(patch) {
    const cur = $.toObj($.getdata(CFG_KEY) || '', {}) || {};
    const valid = {};
    for (const [k, v] of Object.entries(patch || {})) {
        if (!isCfgVal(k, v)) continue;
        valid[k] = k === 'clockInRewards' ? v.map(String) : String(v).trim();
    }
    if (!Object.keys(valid).length) return;            // 这条请求里没有可用参数
    const ackKey = CFG_KEY + '_ack';
    const upd = [], rst = [];
    for (const [k, val] of Object.entries(valid)) {
        if (JSON.stringify(cur[k]) === JSON.stringify(val)) continue;                  // 与已存值相同
        if (JSON.stringify(DEFAULT_CFG[k]) === JSON.stringify(val)) {
            if (cur[k] === undefined) continue;                                        // 本来就走默认值
            delete cur[k];
            rst.push(k);
            continue;
        }
        cur[k] = val;
        upd.push(k);
    }
    let msg = '';
    if (upd.length || rst.length) {
        const parts = [];
        if (upd.length) parts.push('更新 ' + upd.join('/'));
        if (rst.length) parts.push('回落默认 ' + rst.join('/'));
        msg = '🎉已抓到活动参数：' + parts.join(' · ');
        cur.capturedAt = new Date().toISOString();
        $.setdata($.toStr(cur), CFG_KEY);
    } else if ($.getdata(ackKey) !== JSON.stringify(valid)) {
        msg = '✅已抓到活动参数（与内置默认值一致，不用写入）：' + Object.keys(valid).join('/');   // 一组值只确认一次
    }
    if (!msg) return;
    $.setdata(JSON.stringify(valid), ackKey);
    $.Messages.push(msg);
    $.log(msg);
}

// ---------- 工具函数 ----------

function isOn(v) { return v === true || v === 'true' || v === 1 || v === '1'; }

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

// 重写抓到的数据即时推呆呆面板（仅手机侧；网关同值跳过，失败静默不影响主流程）
// 注意：抓包脚本会在 finally 里立刻 $.done()，Loon/Surge 在 $done() 后结束脚本、丢弃未完成请求。
// 所以这里把 POST 包成 Promise 登记进 $.daidaiTasks，由入口统一 await，否则「抓包成功但呆呆没数据」。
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
            // 兜底超时：网关不通/隧道卡住也不能把重写脚本挂死（要大于客户端 timeout）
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

function getEnv(...keys) {
    for (let key of keys) {
        var value = $.isNode() ? process.env[key] || process.env[key.toUpperCase()] || process.env[key.toLowerCase()] || $.getdata(key) : $.getdata(key);
        if (value) return value;
    }
}

function debug(content, title = 'debug') {
    let start = `\n----- ${title} -----\n`;
    let end = `\n----- ${$.time('HH:mm:ss')} -----\n`;
    if ($.is_debug) {
        if (typeof content == 'string') $.log(start + content + end);
        else if (typeof content == 'object') $.log(start + $.toStr(content) + end);
    }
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
            if (!options.headers['Content-Type'] && !options.headers['content-type']) {
                options.headers['Content-Type'] = 'application/json';
            }
        }

        const _http = [
            new Promise((_, reject) => setTimeout(() => reject(`❌ 请求超时： ${options['url']}`), _timeout)),
            new Promise((resolve, reject) => {
                debug(options, '[Request]');
                // 去掉本封装自用的键，got/Loon 对未知选项会报错
                const opts = Object.assign({}, options);
                delete opts._respType; delete opts._timeout; delete opts._method; delete opts._authorization;
                $[_method.toLowerCase()](opts, (error, response, data) => {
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

// 脚本执行入口：$request 存在 → 抓活动参数，否则 → 定时任务
!(async () => { if (typeof $request !== `undefined`) { GetCfg(); } else { await main(); } })()
    .catch((e) => $.Messages.push(e.message || e) && $.logErr(e))
    .finally(async () => {
        await sendMsg($.Messages.join('\n').trimStart().trimEnd());
        // 抓包即时推送是异步 POST：必须等它落地再 $.done()，Loon/Surge 在 $done() 后会丢弃未完成请求
        if ($.daidaiTasks && $.daidaiTasks.length) await Promise.all($.daidaiTasks);
        $.isNode() || $.done();  // Node(呆呆面板) 下不调 done
    });

function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; return "POST" === e && (s = this.post), new Promise(((e, r) => { s.call(this, t, ((t, s, a) => { t ? r(t) : e(s) })) })) } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null) { try { return JSON.stringify(t) } catch { return e } } getjson(t, e) { let s = e; if (this.getdata(t)) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise((e => { this.get({ url: t }, ((t, s, r) => e(r))) })) } runScript(t, e) { return new Promise((s => { let r = this.getdata("@chavy_boxjs_userCfgs.httpapi"); r = r ? r.replace(/\n/g, "").trim() : r; let a = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); a = a ? 1 * a : 20, a = e && e.timeout ? e.timeout : a; const [i, o] = r.split("@"), n = { url: `http://${o}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: a }, headers: { "X-Key": i, Accept: "*/*" }, timeout: a }; this.post(n, ((t, e, r) => s(r))) })).catch((t => this.logErr(t))) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e); if (!s && !r) return {}; { const r = s ? t : e; try { return JSON.parse(this.fs.readFileSync(r)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e), a = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, a) : r ? this.fs.writeFileSync(e, a) : this.fs.writeFileSync(t, a) } } lodash_get(t, e, s = void 0) { const r = e.replace(/\[(\d+)\]/g, ".$1").split("."); let a = t; for (const t of r) if (a = Object(a)[t], void 0 === a) return s; return a } lodash_set(t, e, s) { return Object(t) !== t || (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce(((t, s, r) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[r + 1]) >> 0 == +e[r + 1] ? [] : {}), t)[e[e.length - 1]] = s), t } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, r] = /^@(.*?)\.(.*?)$/.exec(t), a = s ? this.getval(s) : ""; if (a) try { const t = JSON.parse(a); e = t ? this.lodash_get(t, r, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, r, a] = /^@(.*?)\.(.*?)$/.exec(e), i = this.getval(r), o = r ? "null" === i ? null : i || "{}" : "{}"; try { const e = JSON.parse(o); this.lodash_set(e, a, t), s = this.setval(JSON.stringify(e), r) } catch (e) { const i = {}; this.lodash_set(i, a, t), s = this.setval(JSON.stringify(i), r) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar)) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", ((t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } })).then((t => { const { statusCode: r, statusCode: a, headers: i, rawBody: o } = t, n = s.decode(o, this.encoding); e(null, { status: r, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: r, response: a } = t; e(r, a, a && s.decode(a.rawBody, this.encoding)) })) } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let r = require("iconv-lite"); this.initGotEnv(t); const { url: a, ...i } = t; this.got[s](a, i).then((t => { const { statusCode: s, statusCode: a, headers: i, rawBody: o } = t, n = r.decode(o, this.encoding); e(null, { status: s, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: s, response: a } = t; e(s, a, a && r.decode(a.rawBody, this.encoding)) })) } } time(t, e = null) { const s = e ? new Date(e) : new Date; let r = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in r) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? r[e] : ("00" + r[e]).substr(("" + r[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let r = t[s]; null != r && "" !== r && ("object" == typeof r && (r = JSON.stringify(r)), e += `${s}=${r}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", r = "", a) { const i = t => { switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: return { url: t.url || t.openUrl || t["open-url"] }; case "Loon": return { openUrl: t.openUrl || t.url || t["open-url"], mediaUrl: t.mediaUrl || t["media-url"] }; case "Quantumult X": return { "open-url": t["open-url"] || t.url || t.openUrl, "media-url": t["media-url"] || t.mediaUrl, "update-pasteboard": t["update-pasteboard"] || t.updatePasteboard }; case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, r, i(a)); break; case "Quantumult X": $notify(e, s, r, i(a)); case "Node.js": }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), r && t.push(r), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, t.stack) } } wait(t) { return new Promise((e => setTimeout(e, t))) } done(t = {}) { const e = ((new Date).getTime() - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${e} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }
