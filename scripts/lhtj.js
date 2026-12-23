/**
 * 脚本名称：龙湖天街签到 - 签到、抽奖
 * 活动规则：每日签到获得积分、珑珠奖励，可参与抽奖
 * 脚本说明：支持多账号，支持 NE / Node.js 环境。
 * 环境变量：lhtj_data、lhtj_dx_param、lhtj_debug、lhtj_lottery_app
 * 更新时间：2026-12-22 定时任务运行前现刷 x-lf-dxrisk-token（带 boxjs 设备指纹 Param 向 ly-sta 现签）和 cookie 里的 acw_tc；
 *           设备指纹由「获取设备指纹」抓包写入 boxjs 的 lhtj_dx_param，未抓到时不带 Param 直签

------------------ Surge 配置 ------------------

[Script]
龙湖天街获取Cookie = type=http-request,pattern=^https?:\/\/gw2c\-hw\-open\.longfor\.com\/lmarketing\-task\-api\-mvc\-prod\/openapi\/task\/v1\/signature\/clock,requires-body=0,max-size=0,timeout=600,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/lhtj.js,script-update-interval=0

龙湖天街获取设备指纹 = type=http-request,pattern=^https?:\/\/ly\-sta\.longhu\.net\/udid\/(c1|w1),requires-body=1,max-size=0,timeout=60,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/lhtj.js,script-update-interval=0

龙湖天街获取抽奖ID = type=http-request,pattern=^https?:\/\/gw2c\-hw\-open\.longfor\.com\/llt\-gateway\-prod\/api\/v1\/activity\/auth\/lottery\/(sign|chance|click),requires-body=1,max-size=0,timeout=600,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/lhtj.js,script-update-interval=0

龙湖天街 = type=cron,cronexp="0 1 * * *",wake-system=1,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/lhtj.js,timeout=600,script-update-interval=0

[MITM]
hostname = gw2c-hw-open.longfor.com, ly-sta.longhu.net

------------------- Loon 配置 -------------------

[Script]
http-request ^https?:\/\/gw2c\-hw\-open\.longfor\.com\/lmarketing\-task\-api\-mvc\-prod\/openapi\/task\/v1\/signature\/clock script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/lhtj.js, timeout=600, tag=龙湖天街获取Cookie

http-request ^https?:\/\/ly\-sta\.longhu\.net\/udid\/(c1|w1) script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/lhtj.js, requires-body=true, timeout=60, tag=龙湖天街获取设备指纹

http-request ^https?:\/\/gw2c\-hw\-open\.longfor\.com\/llt\-gateway\-prod\/api\/v1\/activity\/auth\/lottery\/(sign|chance|click) script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/lhtj.js, requires-body=true, timeout=600, tag=龙湖天街获取抽奖ID

cron "0 1 * * *" script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/lhtj.js, timeout=600, tag=龙湖天街

[MITM]
hostname = gw2c-hw-open.longfor.com, ly-sta.longhu.net

--------------- Quantumult X 配置 ---------------

[rewrite_local]
^https?:\/\/gw2c\-hw\-open\.longfor\.com\/lmarketing\-task\-api\-mvc\-prod\/openapi\/task\/v1\/signature\/clock url script-request-body https://raw.githubusercontent.com/jy0703/scripts/main/scripts/lhtj.js

^https?:\/\/ly\-sta\.longhu\.net\/udid\/(c1|w1) url script-request-body https://raw.githubusercontent.com/jy0703/scripts/main/scripts/lhtj.js

^https?:\/\/gw2c\-hw\-open\.longfor\.com\/llt\-gateway\-prod\/api\/v1\/activity\/auth\/lottery\/(sign|chance|click) url script-request-body https://raw.githubusercontent.com/jy0703/scripts/main/scripts/lhtj.js

[task_local]
0 1 * * * https://raw.githubusercontent.com/jy0703/scripts/main/scripts/lhtj.js, tag=龙湖天街, img-url=https://raw.githubusercontent.com/jy0703/scripts/main/icons/lhtj.png, enabled=true

[MITM]
hostname = gw2c-hw-open.longfor.com, ly-sta.longhu.net

 */

const $ = new Env('龙湖天街');
$.is_debug = getEnv('lhtj_debug', 'is_debug') || 'false';  // 调试模式
$.userInfo = getEnv('lhtj_data') || '';  // 获取账号
$.userArr = parseAccountList($.userInfo);  // 用户信息
$.Messages = [];
// 抓包即时推送呆呆的未决请求：入口 $.done() 前必须等完，否则 Loon/Surge 会掐断异步 POST
$.daidaiTasks = [];

// APP抽奖组件ID：内置默认值，抽奖签到回包给出新一期时自动写入 lhtj_lottery_app 覆盖
const LOTTERY_KEY = 'lhtj_lottery_app';
const LOTTERY_DEFAULT = { component_no: 'CF09V55S45360MKT', activity_no: 'AP26W092U9CKJWLC' };
const LOTTERY_CAPTURE_RE = /\/llt-gateway-prod\/api\/v1\/activity\/auth\/lottery\/(sign|chance|click)/;
// ---------- 动态风控头：x-lf-dxrisk-token + acw_tc ----------
// x-lf-dxrisk-token：向 ly-sta/udid/c1 现签，优先带 boxjs 里的设备指纹 Param，未抓到或不带就直签（40/41 位，前 8 位 = 签发时间戳 hex）
// acw_tc：8 位 hex 前缀 + 13 位毫秒时间戳 + 41 位 hex 随机串，本地生成替换 cookie 里的旧值
const DX_TOKEN_URL = 'https://ly-sta.longhu.net/udid/c1';
const DX_TOKEN_TTL_MS = 5 * 60 * 1000;   // 5 分钟内复用内存里刚签到的 token
const DX_FULL_PARAM_MIN = 500;           // 短 Param 100~300 字符（校验用），完整设备指纹 > 1000 字符
const DX_PARAM_KEY = 'lhtj_dx_param';
const DX_CAPTURE_RE = /\/\/ly-sta\.longhu\.net\/udid\/(c1|w1)/;
const DX_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Safari/537.36 MicroMessenger/7.0.20.1781(0x6700143B) NetType/WIFI MiniProgramEnv/Windows WindowsWechat/WMPF WindowsWechat(0x63090a13) UnifiedPCWindowsWechat(0xf254171e) XWEB/26134 miniProgram/wx50282644351869da';


// 主函数
async function main() {
    if ($.userArr.length) {
        $.log(`\n🌀 找到 ${$.userArr.length} 个 Cookie 变量`);

        for (let i = 0; i < $.userArr.length; i++) {
            $.log(`\n----- 账号 [${i + 1}] 开始执行 -----\n`);

            $.beforeMsgs = '';
            $.messages = [];
            $.user = $.userArr[i];
            $.user.totalPoints = 0;
            $.user.totalLZ = 0;

            // 每次运行现刷两个「每次都会变」的风控字段：cookie 里的 acw_tc（本地生成）和 x-lf-dxrisk-token（ly-sta 现签）
            await refreshDxHeaders($.user);
            await doMiniProgramSign($.user);
            await doAppSign($.user);
            await doAppLotterySign($.user);
            await doAppLottery($.user);
            await getUserInfo($.user);
            await getBalance($.user);

            // 逐账号推送：副标题放本次统计，附件图用该账号头像
            $.messages.splice(0, 0, $.beforeMsgs.trimEnd());
            await sendMsg($.messages.join('\n').trimEnd(), $.user.avatar, `本次获得 ${$.user.totalPoints} 积分, ${$.user.totalLZ} 珑珠`);
        }

        $.log(`\n----- 所有账号执行完成 -----\n`);
    } else {
        throw new Error('未找到 lhtj_data 变量 ❌');
    }
}

// 获取Cookie数据
function GetCookie() {
    try {
        if ($request && $request.method === 'OPTIONS') return;

        const header = ObjectKeys2LowerCase($request.headers);
        if (!header.cookie) throw new Error("获取Cookie错误，值为空");

        const newData = {
            "userName": '微信用户',
            'x-lf-dxrisk-token': header['x-lf-dxrisk-token'],
            "x-lf-channel": header['x-lf-channel'],
            "token": header.token,
            'x-lf-usertoken': header['x-lf-usertoken'],
            "cookie": header.cookie,
            "x-lf-bu-code": header['x-lf-bu-code'],
            'x-lf-dxrisk-source': header['x-lf-dxrisk-source']
        }
        
        const index = $.userArr.findIndex(e => e.token == newData.token);
        index !== -1 ? $.userArr[index] = newData : $.userArr.push(newData);
        $.setdata($.toStr($.userArr), 'lhtj_data');
        pushDaidai({ envs: [['lhtj_data', $.toStr($.userArr)]] });
        $.Messages.push('🎉获取Cookie成功!');
        $.log('🎉获取Cookie成功!');
    } catch (e) {
        $.log("❌ Cookie获取失败"), $.log(e);
    }
}

// 当前生效的APP抽奖组件ID：boxjs/环境变量覆盖优先，没覆盖就用内置默认值
function getLotteryGroup() {
    const raw = String(getEnv(LOTTERY_KEY) || '').trim();
    const [component_no = '', activity_no = ''] = raw.split(/[,，;；\s]+/).filter(Boolean);
    return component_no && activity_no ? { component_no, activity_no } : { ...LOTTERY_DEFAULT };
}

// 从回包里收集所有同时带 component_no 与 activity_no 的对象
function collectLotteryIds(node, depth = 0, found = []) {
    if (!node || typeof node !== 'object' || depth > 6) return found;
    if (!Array.isArray(node)) {
        const component_no = node.component_no || node.Component_no || node.componentNo;
        const activity_no = node.activity_no || node.Activity_no || node.activityNo;
        if (typeof component_no === 'string' && typeof activity_no === 'string' && component_no && activity_no) {
            found.push({ component_no, activity_no });
        }
    }
    for (const value of Object.values(node)) collectLotteryIds(value, depth + 1, found);
    return found;
}

// 抽奖ID落盘规则：同值静默；抓回内置默认值则清掉覆盖；变更时通知一次
function storeLotteryIds(group, source) {
    const val = `${group.component_no},${group.activity_no}`;
    const saved = getEnv(LOTTERY_KEY) || '';
    if (val === saved) return;
    if (val === `${LOTTERY_DEFAULT.component_no},${LOTTERY_DEFAULT.activity_no}`) {
        if (!saved) return;
        $.setdata('', LOTTERY_KEY);
        pushDaidai({ boxjs: [[LOTTERY_KEY, '']] });
        $.Messages.push(`↩️ 抽奖ID已回到内置默认: ${val}（${source}，boxjs 覆盖已清空）`);
        return;
    }
    $.setdata(val, LOTTERY_KEY);
    pushDaidai({ boxjs: [[LOTTERY_KEY, val]] });
    $.Messages.push(`🎉 抽奖ID已自动更新: ${saved ? `${saved} → ` : ''}${val}（${source}）\n可在 boxjs「龙湖天街签到」的 ${LOTTERY_KEY} 里核对`);
}

// 抽奖签到回包给出新一期组件ID时写入 boxjs
function syncLotteryIds(sent, result) {
    try {
        const groups = collectLotteryIds(result?.data ?? result);
        if (!groups.length) return;
        const toStr = (g) => `${g.component_no},${g.activity_no}`;
        if (groups.some(g => toStr(g) === toStr(sent))) return;   // 回包认可当前ID，无需变更
        if (groups.length > 1) {
            $.log(`⚠️ 抽奖回包给出 ${groups.length} 组组件ID，无法判定当期，未自动更新: ${groups.map(toStr).join(' | ')}`);
            return;
        }
        storeLotteryIds(groups[0], '抽奖签到回包');
    } catch (e) {
        $.log(`❌ 抽奖ID同步失败: ${e.message}`);
    }
}

// 抓包获取当期抽奖组件ID：只认 component_no/activity_no 这一对，其余一律不存
function CaptureLottery() {
    try {
        const url = $request?.url || '';
        const raw = typeof $request?.body === 'string' ? $request.body : ($request?.body ? $.toStr($request.body) : '');
        let bodyObj = {};
        try { bodyObj = JSON.parse(raw) || {}; } catch (e) { }
        const pick = (key) => bodyObj[key] || (new RegExp('[?&]' + key + '=([^&#]*)', 'i').exec(url) || [])[1] || '';
        const group = { component_no: pick('component_no'), activity_no: pick('activity_no') };
        if (!group.component_no || !group.activity_no) throw new Error('未解析到组件ID');
        storeLotteryIds(group, '抓包');
    } catch (e) {
        $.log(`❌ 抽奖ID抓取失败: ${e.message}`);
    }
}

// ---------- 动态风控头：运行前现刷 x-lf-dxrisk-token 与 acw_tc ----------
function randHex(n) { // n 位十六进制随机串（优先 WebCrypto，拿不到就退回 Math.random）
    let s = '';
    while (s.length < n) {
        try {
            if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
                const buf = new Uint8Array(4);
                crypto.getRandomValues(buf);
                s += Array.prototype.map.call(buf, x => x.toString(16).padStart(2, '0')).join('');
                continue;
            }
        } catch (e) { }
        s += Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, '0');
    }
    return s.slice(0, n);
}

// 算法 1（acw_tc，62 位）：8 位 hex 节点前缀 + 13 位毫秒时间戳 + 41 位 hex 随机串
function genAcwTc() {
    return randHex(8) + String(Date.now()) + randHex(41);
}

// 把 cookie 里的 acw_tc 换成新生成的（没有就补上，其余 cookie 原样保留）
function patchCookieAcwTc(cookie) {
    const parts = String(cookie || '').split(/\s*;\s*/).filter(x => x && !/^acw_tc=/.test(x));
    parts.push('acw_tc=' + genAcwTc());
    return parts.join('; ');
}

// 算法 2（x-lf-dxrisk-token）：解析 ly-sta 回包。带 Param 是纯 JSON，不带 Param 是 JSONP `_callback({&quot;data&quot;...})`，统一剥壳再取 data
// 返回 { status, token }：status=1 表示 If-None-Match 缓存 token 校验有效，status=2 表示新签发
function parseDxToken(raw) {
    if (!raw) return { status: 0, token: '' };
    let s = String(raw).replace(/&quot;/g, '"');
    const jp = /^\s*[A-Za-z_$][\w$]*\(([\s\S]*)\)\s*;?\s*$/.exec(s);
    if (jp) s = jp[1];
    const j = $.toObj(s, null);
    if (j && typeof j === 'object') {
        const status = Number(j.status);
        const tok = String(j.data || '');
        const okStatus = status === 1 || status === 2;
        return { status, token: okStatus && /^[0-9a-fA-F]{8}[A-Za-z0-9]{32,33}$/.test(tok) ? tok : '' };
    }
    const m = s.match(/"data"\s*:\s*"([0-9a-fA-F]{8}[A-Za-z0-9]{32,33})"/);
    return m ? { status: 2, token: m[1] } : { status: 0, token: '' };
}

// 业务网关不认跨天旧 token（c1 仍回 token valid，但 clock 回 8040016），只允许沿用当天签发的缓存 token
function isTodayToken(tok) {
    const m = /^([0-9a-fA-F]{8})/.exec(String(tok || ''));
    if (!m) return false;
    const d = new Date(parseInt(m[1], 16) * 1000);
    const now = new Date();
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

// 按小程序 SDK 逻辑换 x-lf-dxrisk-token：当天签发的缓存 token 带 If-None-Match + 设备指纹 Param 做校验，
// status=1（token valid）直接沿用；status=2 用新签的；校验没过或缓存是往天的，去掉 If-None-Match 重新签（带 Param → 无 Param 直签）
async function fetchDxRiskToken(cachedToken) {
    const captured = String(getEnv(DX_PARAM_KEY) || '').trim();
    const param = captured.length >= DX_FULL_PARAM_MIN ? captured : '';
    const cached = isTodayToken(cachedToken) ? cachedToken : '';
    const tryGet = async (p, ifNoneMatch) => {
        const opts = {
            url: DX_TOKEN_URL,
            headers: {
                'Accept': 'application/json, text/plain, */*',
                'Origin': 'https://longzhu.longfor.com',
                'Referer': 'https://longzhu.longfor.com/',
                'User-Agent': DX_UA
            }
        };
        if (p) opts.headers['Param'] = p;
        if (ifNoneMatch) opts.headers['If-None-Match'] = ifNoneMatch;
        // Loon / QuanX 的 timeout 是毫秒，Surge 是秒；Node 的 got 不传 timeout（由 Request 的 15s 超时兜底）
        if (!$.isNode()) opts.timeout = (typeof $.isLoon === 'function' && $.isLoon()) || (typeof $.isQuanX === 'function' && $.isQuanX()) ? 15000 : 15;
        try {
            const result = await Request(opts);
            return parseDxToken(typeof result === 'string' ? result : $.toStr(result));
        } catch (e) {
            $.log(`[DXRisk] ❌ 调用 ${DX_TOKEN_URL} 失败: ${e.message || e}`);
            return { status: 0, token: '' };
        }
    };
    if (cached) {
        const v = await tryGet(param, cached);
        if (v.token && v.status === 1) {
            $.log('[DXRisk] 缓存 token 校验有效（token valid），沿用缓存');
            return v.token;
        }
        if (v.token && v.status === 2) return v.token;
    } else if (cachedToken) {
        $.log('[DXRisk] 缓存 token 非当日签发，不沿用，重新签发');
    }
    const t1 = await tryGet(param, '');
    if (t1.token) return t1.token;
    if (!param) return '';
    $.log('[DXRisk] 带 Param 未换到 token（指纹可能过期），改走不带 Param 直签');
    return (await tryGet('', '')).token;
}

// 每个账号开跑前调用：acw_tc 现生成写回 user.cookie；x-lf-dxrisk-token 现签（5 分钟内存缓存，一台设备一份）；失败沿用抓包旧值
async function refreshDxHeaders(user) {
    try {
        user.cookie = patchCookieAcwTc(user.cookie);
        if ($.dxToken && (Date.now() - $.dxToken.ts) < DX_TOKEN_TTL_MS) {
            user['x-lf-dxrisk-token'] = $.dxToken.token;
        } else {
            const oldToken = user['x-lf-dxrisk-token'];
            const token = await fetchDxRiskToken(oldToken);
            if (token) {
                $.dxToken = { token, ts: Date.now() };
                user['x-lf-dxrisk-token'] = token;
                if (token === oldToken) $.log(`[DXRisk] x-lf-dxrisk-token 校验有效，沿用缓存（${token.slice(0, 8)}…，${token.length} 位）`);
                else $.log(`[DXRisk] x-lf-dxrisk-token 已刷新（${token.slice(0, 8)}…，${token.length} 位）`);
            } else {
                $.log('[DXRisk] ⚠️ 未换到新的 x-lf-dxrisk-token，沿用抓包旧值');
            }
        }
        if (!user['x-lf-dxrisk-source']) user['x-lf-dxrisk-source'] = '5';
    } catch (e) {
        $.log(`[DXRisk] ❌ 刷新风控头失败: ${e.message || e}`);
    }
}

// 抓包获取真机设备指纹：c1（H5）完整指纹在请求头 Param，平时只带短 Param + If-None-Match 校验缓存 token，
// 摘掉 If-None-Match 可强制 SDK 重新签发完整 Param；w1（原生）是 POST 表单 body「Param=<urlencoded>」。
const DX_TIP_KEY = 'lhtj_dx_tip_at';
const DX_SAVED_AT_KEY = 'lhtj_dx_saved_at';   // 上次保存完整指纹的时间（本地去重用，不写 boxjs）
const DX_DEDUPE_MS = 60 * 1000;               // 同批 SDK 会连发多条完整 Param，60 秒内只认第一条
let DX_DONE_OPTS = null;   // 需要改写请求头时暂存给入口的 $.done(...)
function CaptureDxParam() {
    try {
        if ($request && $request.method === 'OPTIONS') return;
        const isC1 = /\/udid\/c1/.test(String($request.url || ''));
        const rawHeaders = $request.headers || {};
        const header = ObjectKeys2LowerCase(rawHeaders);
        let param = String(header.param || '').trim();
        if (!param && $request.body) {
            const m = /(?:^|&)[Pp]aram=([^&]*)/.exec(String($request.body));
            if (m) {
                try { param = decodeURIComponent(m[1]); } catch { param = m[1]; }
                param = param.trim();
            }
        }
        if (param.length < DX_FULL_PARAM_MIN) {
            $.log(`[DXRisk] udid 命中（${isC1 ? 'c1' : 'w1'}），但只带短 Param（${param.length} 字符，校验用），不保存`);
            if (!isC1) return;
            let forced = false;
            if (header['if-none-match']) {
                const newHeaders = {};
                for (const k of Object.keys(rawHeaders)) if (k.toLowerCase() !== 'if-none-match') newHeaders[k] = rawHeaders[k];
                DX_DONE_OPTS = { headers: newHeaders };
                forced = true;
                $.log('[DXRisk] 已摘掉 If-None-Match，强制 SDK 重新签发完整指纹');
            }
            if (String(getEnv(DX_PARAM_KEY) || '').length >= DX_FULL_PARAM_MIN) return;
            const now = Date.now();
            if (now - Number(getEnv(DX_TIP_KEY) || 0) < 60 * 1000) return;
            $.setdata(String(now), DX_TIP_KEY);
            $.Messages.push(forced
                ? `ℹ️命中设备指纹请求：只带短 Param（${param.length} 字符），已强制重新签发，完整指纹马上到`
                : `ℹ️命中设备指纹请求：只带短 Param（${param.length} 字符）未保存，在微信里删掉小程序重新进入可触发完整指纹`);
            return;
        }
        if (String(getEnv(DX_PARAM_KEY) || '') === param) return;
        const now = Date.now();
        if (now - Number(getEnv(DX_SAVED_AT_KEY) || 0) < DX_DEDUPE_MS) {
            $.log(`[DXRisk] 重复设备指纹（${param.length} 字符，60 秒内已保存过），跳过不写 boxjs`);
            return;
        }
        $.setdata(param, DX_PARAM_KEY);
        $.setdata(String(now), DX_SAVED_AT_KEY);
        pushDaidai({ boxjs: [[DX_PARAM_KEY, param]] });
        $.Messages.push(`🎉设备指纹获取成功!（${param.length} 字符）`);
        $.log(`🎉 设备指纹获取成功（${param.length} 字符）→ ${DX_PARAM_KEY}`);
    } catch (e) {
        $.log('❌ 设备指纹获取失败'), $.log(e);
    }
}

// clock 偶发 8040016（跨天/瞬断），隔 2 秒重试最多 2 次
async function signClockWithRetry(options) {
    let result = await Request(options);
    for (let i = 0; i < 2 && String(result?.code) === '8040016'; i++) {
        $.log(`[DXRisk] clock 返回 8040016，2 秒后重试(${i + 1}/2)`);
        await new Promise(r => setTimeout(r, 2000));
        result = await Request(options);
    }
    return result;
}

function judgeClock(result) {
    const code = String(result?.code ?? '');
    const data = result?.data || {};
    const isPopup = Number(data.is_popup) === 1;
    const rewards = Array.isArray(data.reward_info) ? data.reward_info : [];
    if (code !== '0000') {
        return { ok: false, state: 'fail', code, isPopup, rewards, message: result?.message || '未知错误' };
    }
    return { ok: true, state: isPopup ? 'success' : 'signed', code, isPopup, rewards, message: '' };
}

// 汇总 clock 回包奖励：reward_type 20=积分/成长值，10=珑珠
function sumClockRewards(rewards) {
    let points = 0, lz = 0;
    for (const item of rewards) {
        const num = Number(item?.reward_num) || 0;
        if (Number(item?.reward_type) === 20) points += num;
        else if (Number(item?.reward_type) === 10) lz += num;
    }
    return { points, lz };
}

// 小程序签到
async function doMiniProgramSign(user) {
    let msg = '';
    try {
        const options = {
            url: "https://gw2c-hw-open.longfor.com/lmarketing-task-api-mvc-prod/openapi/task/v1/signature/clock",
            headers: {
                'cookie': user.cookie,
                'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.48(0x18003029) NetType/4G Language/zh_CN miniProgram/wx50282644351869da',
                'token': user.token,
                'x-lf-dxrisk-token': user['x-lf-dxrisk-token'],
                'x-gaia-api-key': 'c06753f1-3e68-437d-b592-b94656ea5517',
                'x-lf-bu-code': user['x-lf-bu-code'],
                'x-lf-channel': user['x-lf-channel'],
                'origin': 'https://longzhu.longfor.com',
                'referer': 'https://longzhu.longfor.com/',
                'x-lf-dxrisk-source': user['x-lf-dxrisk-source'],
                'Connection': 'keep-alive',
                'content-type': 'application/json',
                'Accept-Encoding': 'gzip,compress,br,deflate',
                'x-lf-usertoken': user['x-lf-usertoken']
            },
            body: {
                'activity_no': '11111111111686241863606037740000'
            }
        }

        const result = await signClockWithRetry(options);
        const j = judgeClock(result);

        if (!j.ok) {
            msg += `小程序签到: ❌ 失败(code=${j.code || '-'}): ${j.message}`;
        } else if (j.state === 'success') {
            const { points, lz } = sumClockRewards(j.rewards);
            user.totalPoints = (user.totalPoints || 0) + points;
            user.totalLZ = Number((parseFloat(user.totalLZ || 0) + lz).toFixed(2));
            msg += `小程序签到: ✅ 签到成功, 获得 ${points} 分${lz ? `, ${lz} 珑珠` : ''}`;
        } else {
            // code=0000 但 is_popup!=1：幂等返回，今日已签到（无新奖励）
            msg += `小程序签到: 📝 今日已签到(无新奖励)`;
        }
    } catch (e) {
        msg += `小程序签到: ❌ ${e.message}`;
        $.log(`❌ 小程序签到失败: ${e.message}`);
    }
    $.log(msg);
}

// APP签到
async function doAppSign(user) {
    let msg = '';
    try {
        const options = {
            url: "https://gw2c-hw-open.longfor.com/lmarketing-task-api-mvc-prod/openapi/task/v1/signature/clock",
            headers: {
                'cookie': user.cookie,
                'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.48(0x18003029) NetType/4G Language/zh_CN miniProgram/wx50282644351869da',
                'token': user.token,
                'x-lf-dxrisk-token': user['x-lf-dxrisk-token'],
                'x-gaia-api-key': 'c06753f1-3e68-437d-b592-b94656ea5517',
                'x-lf-bu-code': user['x-lf-bu-code'],
                'x-lf-channel': user['x-lf-channel'],
                'origin': 'https://longzhu.longfor.com',
                'referer': 'https://longzhu.longfor.com/',
                'x-lf-dxrisk-source': user['x-lf-dxrisk-source'],
                'x-lf-usertoken': user['x-lf-usertoken']
            },
            
            body: {
                'activity_no': '11111111111736501868255956070000'
            }
        };

        const result = await signClockWithRetry(options);
        const j = judgeClock(result);

        if (!j.ok) {
            msg += `APP签到: ❌ 失败(code=${j.code || '-'}): ${j.message}`;
        } else if (j.state === 'success') {
            const { points, lz } = sumClockRewards(j.rewards);
            user.totalPoints = (user.totalPoints || 0) + points;
            user.totalLZ = Number((parseFloat(user.totalLZ || 0) + lz).toFixed(2));
            msg += `APP签到: ✅ 签到成功, 获得 ${points} 分, ${lz} 珑珠`;
        } else {
            // code=0000 但 is_popup!=1：幂等返回，今日已签到（无新奖励）
            msg += `APP签到: 📝 今日已签到(无新奖励)`;
        }
    } catch (e) {
        msg += `APP签到: ❌ ${e.message}`;
        $.log(`❌ APP签到失败: ${e.message}`);
    }
    $.log(msg);
}

// APP抽奖签到
async function doAppLotterySign(user) {
    let msg = '';
    try {
        // ID组来自 boxjs 覆盖或内置默认值；回包若给出新一期则自动写回
        const idGroups = [getLotteryGroup()];

        for(const group of idGroups) {
            const options = {
                url: "https://gw2c-hw-open.longfor.com/llt-gateway-prod/api/v1/activity/auth/lottery/sign",
                headers: {
                    'cookie': user.cookie,
                    'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.48(0x18003029) NetType/4G Language/zh_CN miniProgram/wx50282644351869da',
                    'authtoken': user.token,
                    'x-gaia-api-key': '2f9e3889-91d9-4684-8ff5-24d881438eaf',
                    'x-lf-dxrisk-token': user['x-lf-dxrisk-token'],
                    'bucode': user['x-lf-bu-code'],
                    'channel': user['x-lf-channel'],
                    'x-lf-dxrisk-source': user['x-lf-dxrisk-source'],
                    'origin': 'https://llt.longfor.com',
                    'referer': 'https://llt.longfor.com'
                },
                
                body: {
                    "component_no": group.component_no,
                    "activity_no": group.activity_no
                }
            };
            
            const result = await Request(options);
            syncLotteryIds(group, result);
            
            if (result?.code == '0000') {
                msg += `APP抽奖签到(${group.activity_no}): ✅ 成功, 获得 ${result?.data?.chance} 次抽奖机会\n`;
            } else {
                msg += `APP抽奖签到(${group.activity_no}): ❌ ${result?.message}\n`;
            }
        }
        
        // 清理多余换行
        msg = msg.trim();
    } catch (e) {
        msg = `APP抽奖签到: ❌ ${e.message}`;
        $.log(`❌ APP抽奖签到失败: ${e.message}`);
    }
    $.log(msg);
}

// APP抽奖
async function doAppLottery(user) {
    let msg = '';
    try {
        // 与签到同源，签到若刷新过新一期这里会直接读到新值
        const idGroups = [getLotteryGroup()];
        
        for(const group of idGroups) {
            // 先获取该组的抽奖次数
            const chanceOptions = {
                url: `https://gw2c-hw-open.longfor.com/llt-gateway-prod/api/v1/activity/auth/lottery/chance?component_no=${group.component_no}&activity_no=${group.activity_no}`,
                headers: {
                    'cookie': user.cookie,
                    'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.48(0x18003029) NetType/4G Language/zh_CN miniProgram/wx50282644351869da',
                    'authtoken': user.token,
                    'x-gaia-api-key': '2f9e3889-91d9-4684-8ff5-24d881438eaf',
                    'x-lf-dxrisk-token': user['x-lf-dxrisk-token'],
                    'bucode': user['x-lf-bu-code'],
                    'channel': user['x-lf-channel'],
                    'x-lf-dxrisk-source': user['x-lf-dxrisk-source'],
                    'origin': 'https://llt.longfor.com',
                    'referer': 'https://llt.longfor.com'
                },
                method: 'get'
            };
            
            const chanceResult = await Request(chanceOptions);
            
            if (chanceResult?.code == '0000' && chanceResult?.data?.chance > 0) {
                // 执行该组的抽奖
                const options = {
                    url: "https://gw2c-hw-open.longfor.com/llt-gateway-prod/api/v1/activity/auth/lottery/click",
                    headers: {
                        'cookie': user.cookie,
                        'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.48(0x18003029) NetType/4G Language/zh_CN miniProgram/wx50282644351869da',
                        'authtoken': user.token,
                        'x-gaia-api-key': '2f9e3889-91d9-4684-8ff5-24d881438eaf',
                        'x-lf-dxrisk-token': user['x-lf-dxrisk-token'],
                        'bucode': user['x-lf-bu-code'],
                        'channel': user['x-lf-channel'],
                        'origin': 'https://llt.longfor.com',
                        'referer': 'https://llt.longfor.com',
                        'x-lf-dxrisk-source': user['x-lf-dxrisk-source']
                    },
                    
                    body: {
                        "component_no": group.component_no,
                        "activity_no": group.activity_no,
                        "batch_no": ""
                    }
                };
                
                const result = await Request(options);
                
                if (result?.code == '0000' && result?.data?.reward_num > 0) {
                    // 更新累计珑珠，修复浮点数精度问题
                    user.totalLZ = Number((parseFloat(user.totalLZ || 0) + parseFloat(result?.data?.reward_num || 0)).toFixed(2));
                    msg += `APP抽奖(${group.activity_no}): ✅ 成功, 获得 ${result?.data?.reward_num} ${result?.data?.prize_name}\n`;
                } else if (result?.code == '0000' && result?.data?.reward_num == 0) {
                    msg += `APP抽奖(${group.activity_no}): 😐 成功, 获得 空气\n`;
                } else {
                    msg += `APP抽奖(${group.activity_no}): ❌ ${result?.message}\n`;
                }
            } else {
                msg += `APP抽奖(${group.activity_no}): 📝 无抽奖机会\n`;
            }
        }
        
        // 清理多余换行
        msg = msg.trim();
    } catch (e) {
        msg = `APP抽奖: ❌ ${e.message}`;
        $.log(`❌ APP抽奖失败: ${e.message}`);
    }
    $.log(msg);
}

// 获取用户信息
async function getUserInfo(user) {
    try {
        const options = {
            url: "https://longzhu-api.longfor.com/lmember-member-open-api-prod/api/member/v1/mine-info",
            headers: {
                'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.48(0x18003029) NetType/4G Language/zh_CN miniProgram/wx50282644351869da',
                'Referer': 'https://servicewechat.com/wx50282644351869da/424/page-frame.html',
                'token': user.token,
                'X-Gaia-Api-Key': 'd1eb973c-64ec-4dbe-b23b-22c8117c4e8e'
            },
            
            body: {
                "channel": user['x-lf-channel'],
                "bu_code": user['x-lf-bu-code'],
                "token": user.token
            }
        };
       
        const result = await Request(options);
        
        if (result?.code == '0000') {
            const userData = result?.data || {};
            const growth_value = userData?.growth_value || 0;
            const level = userData?.level || 0;
            const nick_name = userData?.nick_name || '未知';
            user.avatar = userData?.head_portrait || '';

            if ($.beforeMsgs) {
                $.beforeMsgs += '\n';
            }
            
            $.beforeMsgs += `当前用户: ${nick_name}\n`;
            $.beforeMsgs += `成长值: ${growth_value}  `;
            $.beforeMsgs += `等级: V${level}  `;
        } else {
            $.log(`❌ 查询用户信息失败: ${$.toStr(result)}`);
        }
    } catch (e) {
        $.log(`❌ 查询用户信息失败: ${e.message}`);
    }
}

// 获取珑珠余额
async function getBalance(user) {
    try {
        const options = {
            url: "https://longzhu-api.longfor.com/lmember-member-open-api-prod/api/member/v1/balance",
            headers: {
                'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 15_8 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.48(0x18003029) NetType/4G Language/zh_CN miniProgram/wx50282644351869da',
                'Referer': 'https://servicewechat.com/wx50282644351869da/424/page-frame.html',
                'token': user.token,
                'X-Gaia-Api-Key': 'd1eb973c-64ec-4dbe-b23b-22c8117c4e8e'
            },
            
            body: {
                "channel": user['x-lf-channel'],
                "bu_code": user['x-lf-bu-code'],
                "token": user.token
            }
        };
        
        const result = await Request(options);
        
        if (result?.code == '0000') {
            const balanceData = result?.data || {};
            const balance = balanceData?.balance || 0;
            const expiring_lz = balanceData?.expiring_lz || 0;

            $.beforeMsgs += `珑珠余额: ${balance}  `;
            $.beforeMsgs += `即将过期: ${expiring_lz}\n`;
        } else {
            $.log(`❌ 查询珑珠余额失败: ${$.toStr(result)}`);
        }
    } catch (e) {
        $.log(`❌ 查询珑珠余额失败: ${e.message}`);
    }
}

// 请求函数二次封装
async function Request(options) {
    try {
    options = options.url ? options : { url: options };
    const _method = options?._method || options?.method || ('body' in options ? 'post' : 'get');
    const _respType = options?._respType || 'body';
    const _timeout = options?._timeout || 15000;
    
    // 如果请求方法是post且有body，则将body序列化为JSON字符串
    if ((_method.toLowerCase() === 'post' || _method.toLowerCase() === 'put') && options.body && typeof options.body === 'object') {
        options.body = JSON.stringify(options.body);
        // 设置正确的Content-Type头部
        if (!options.headers) {
            options.headers = {};
        }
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
        })
        })
    ];
    return await Promise.race(_http);
    } catch (err) {
    $.logErr(err);
    }
}

// 发送消息（副标题放一行统计，附件图用账号头像；拿不到头像就不传该参数）
async function sendMsg(message, avatar, title) {
    if (!message) return;
    try {
        if ($.isNode()) {
            try {
                var notify = require('./sendNotify');
            } catch (e) {
                var notify = require('./utils/sendNotify');
            }
            await notify.sendNotify($.name, title ? `${title}\n${message}` : message);
        } else {
            $.msg($.name, title || '', message, avatar ? { 'media-url': avatar } : undefined);
        }
    } catch (e) {
        $.log(`\n\n----- ${$.name} -----\n${message}`);
    }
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
function getEnv(...keys) {
    for (let key of keys) {
        var value = $.isNode() ? process.env[key] || process.env[key.toUpperCase()] || process.env[key.toLowerCase()] || $.getdata(key) : $.getdata(key);
        if (value) return value;
    }
}


// debug：is_debug 开启时输出调试内容
function debug(content, title = "debug") {
    let start = `\n----- ${title} -----\n`;
    let end = `\n----- ${$.time('HH:mm:ss')} -----\n`;
    if ($.is_debug === 'true') {
        if (typeof content == "string") {
            $.log(start + content + end);
        } else if (typeof content == "object") {
            $.log(start + $.toStr(content) + end);
        }
    }
}

//From xream's ObjectKeys2LowerCase
function ObjectKeys2LowerCase(obj) { return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v])) };

// 脚本执行入口
!(async () => {
    if (typeof $request !== `undefined`) {
        if (DX_CAPTURE_RE.test($request?.url || '')) CaptureDxParam();
        else if (LOTTERY_CAPTURE_RE.test($request.url || '')) CaptureLottery();
        else GetCookie();
    } else {
        await main();
    }
})()
    .catch((e) => $.Messages.push(e.message || e) && $.logErr(e))
    .finally(async () => {
        // 抓取模式与致命错误走这里；定时任务的每账号通知已在 main 内推送
        if ($.Messages.length) await sendMsg($.Messages.join('\n').trimStart().trimEnd());
        // 抓包即时推送是异步 POST：必须等它落地再 $.done()，Loon/Surge 在 $done() 后会丢弃未完成请求
        if ($.daidaiTasks && $.daidaiTasks.length) await Promise.all($.daidaiTasks);
        $.isNode() || $.done(DX_DONE_OPTS || {});  // Node(呆呆面板) 下不调 done；抓指纹强制重签时回写改写后的请求头
    });

// prettier-ignore
function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; return "POST" === e && (s = this.post), new Promise(((e, r) => { s.call(this, t, ((t, s, a) => { t ? r(t) : e(s) })) })) } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null) { try { return JSON.stringify(t) } catch { return e } } getjson(t, e) { let s = e; if (this.getdata(t)) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise((e => { this.get({ url: t }, ((t, s, r) => e(r))) })) } runScript(t, e) { return new Promise((s => { let r = this.getdata("@chavy_boxjs_userCfgs.httpapi"); r = r ? r.replace(/\n/g, "").trim() : r; let a = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); a = a ? 1 * a : 20, a = e && e.timeout ? e.timeout : a; const [i, o] = r.split("@"), n = { url: `http://${o}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: a }, headers: { "X-Key": i, Accept: "*/*" }, timeout: a }; this.post(n, ((t, e, r) => s(r))) })).catch((t => this.logErr(t))) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e); if (!s && !r) return {}; { const r = s ? t : e; try { return JSON.parse(this.fs.readFileSync(r)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e), a = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, a) : r ? this.fs.writeFileSync(e, a) : this.fs.writeFileSync(t, a) } } lodash_get(t, e, s = void 0) { const r = e.replace(/\[(\d+)\]/g, ".$1").split("."); let a = t; for (const t of r) if (a = Object(a)[t], void 0 === a) return s; return a } lodash_set(t, e, s) { return Object(t) !== t || (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce(((t, s, r) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[r + 1]) >> 0 == +e[r + 1] ? [] : {}), t)[e[e.length - 1]] = s), t } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, r] = /^@(.*?)\.(.*?)$/.exec(t), a = s ? this.getval(s) : ""; if (a) try { const t = JSON.parse(a); e = t ? this.lodash_get(t, r, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, r, a] = /^@(.*?)\.(.*?)$/.exec(e), i = this.getval(r), o = r ? "null" === i ? null : i || "{}" : "{}"; try { const e = JSON.parse(o); this.lodash_set(e, a, t), s = this.setval(JSON.stringify(e), r) } catch (e) { const i = {}; this.lodash_set(i, a, t), s = this.setval(JSON.stringify(i), r) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar)) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", ((t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } })).then((t => { const { statusCode: r, statusCode: a, headers: i, rawBody: o } = t, n = s.decode(o, this.encoding); e(null, { status: r, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: r, response: a } = t; e(r, a, a && s.decode(a.rawBody, this.encoding)) })) } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let r = require("iconv-lite"); this.initGotEnv(t); const { url: a, ...i } = t; this.got[s](a, i).then((t => { const { statusCode: s, statusCode: a, headers: i, rawBody: o } = t, n = r.decode(o, this.encoding); e(null, { status: s, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: s, response: a } = t; e(s, a, a && r.decode(a.rawBody, this.encoding)) })) } } time(t, e = null) { const s = e ? new Date(e) : new Date; let r = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in r) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? r[e] : ("00" + r[e]).substr(("" + r[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let r = t[s]; null != r && "" !== r && ("object" == typeof r && (r = JSON.stringify(r)), e += `${s}=${r}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", r = "", a) { const i = t => { switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: return { url: t.url || t.openUrl || t["open-url"] }; case "Loon": return { openUrl: t.openUrl || t.url || t["open-url"], mediaUrl: t.mediaUrl || t["media-url"] }; case "Quantumult X": return { "open-url": t["open-url"] || t.url || t.openUrl, "media-url": t["media-url"] || t.mediaUrl, "update-pasteboard": t["update-pasteboard"] || t.updatePasteboard }; case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, r, i(a)); break; case "Quantumult X": $notify(e, s, r, i(a)); case "Node.js": }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), r && t.push(r), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, t.stack) } } wait(t) { return new Promise((e => setTimeout(e, t))) } done(t = {}) { const e = ((new Date).getTime() - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${e} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }
