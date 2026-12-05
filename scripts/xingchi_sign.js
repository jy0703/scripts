/**
 * 脚本名称：星驰API公益站签到
 * 活动规则：每日签到领取站内额度，具体奖励以服务端返回为准
 * 脚本说明：支持多账号、NE / Node.js；打开 https://xingchiapi.com/dashboard 刷新页面抓取 Bearer Token；Token 失效时用 refresh_token 自动续期，免重复抓包
 * 环境变量：xingchi_data，JSON 数组 [{"token":"登录Token","refresh_token":"刷新Token","userName":"备注"}]，token 可带 Bearer 前缀；xingchi_debug 调试开关
 * refresh_token 获取：浏览器登录后在控制台执行 localStorage.getItem('refresh_token') 填入；抓包模式下刷新页面触发 /auth/refresh 也会自动写入
 * 备注：不保存账号密码、不自动执行邮箱密码登录（站点有 Cloudflare Turnstile 人机验证），不依赖 code 服务
 * 更新时间：2026-12-05

------------------ Surge 配置 ------------------

[Script]
星驰API获取凭证 = type=http-request,pattern=^https?:\/\/xingchiapi\.com\/api\/v1\/(user\/(profile|checkin)|auth\/refresh)(\?.*)?$,requires-body=1,max-size=0,timeout=600,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/xingchi_sign.js,script-update-interval=0

星驰API签到 = type=cron,cronexp="0 1 * * *",wake-system=1,timeout=600,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/xingchi_sign.js,script-update-interval=0

[MITM]
hostname = %APPEND% xingchiapi.com

------------------- Loon 配置 -------------------

[Script]
http-request ^https?:\/\/xingchiapi\.com\/api\/v1\/(user\/(profile|checkin)|auth\/refresh)(\?.*)?$ script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/xingchi_sign.js,requires-body=true,timeout=600,tag=星驰API获取凭证

cron "0 1 * * *" script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/xingchi_sign.js,timeout=600,tag=星驰API签到

[MITM]
hostname = xingchiapi.com

--------------- Quantumult X 配置 ---------------

[rewrite_local]
^https?:\/\/xingchiapi\.com\/api\/v1\/(user\/(profile|checkin)|auth\/refresh)(\?.*)?$ url script-request-body https://raw.githubusercontent.com/jy0703/scripts/main/scripts/xingchi_sign.js

[task_local]
0 1 * * * https://raw.githubusercontent.com/jy0703/scripts/main/scripts/xingchi_sign.js, tag=星驰API签到, img-url=https://raw.githubusercontent.com/jy0703/scripts/main/icons/xingchi.png, enabled=true

[MITM]
hostname = xingchiapi.com

 */

const $ = new Env('星驰API公益站');
$.is_debug = getEnv('xingchi_debug', 'is_debug') || 'false';
$.userInfo = getEnv('xingchi_data') || '';
$.userArr = parseAccountList($.userInfo);
$.Messages = [];
$.daidaiTasks = [];

const HOST = 'https://xingchiapi.com';
const CAPTURE_URL = /^https?:\/\/xingchiapi\.com\/api\/v1\/(user\/(profile|checkin)|auth\/refresh)(\?.*)?$/;
const USER_AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Mobile/15E148 Safari/604.1';


async function main() {
    if (!$.userArr.length) throw new Error('未找到 xingchi_data 变量');
    $.log(`找到 ${$.userArr.length} 个账号变量`);
    for (let i = 0; i < $.userArr.length; i++) {
        const user = $.userArr[i];
        $.messages = [];
        $.log(`\n----- 账号 [${i + 1}/${$.userArr.length}] -----`);
        await doSign(user);
        await getBalance(user);
        $.Messages.push(`账号 ${i + 1}: ${user?.userName || (user?.id ? `用户${user.id}` : '未备注')}`, ...$.messages);
    }
}

async function GetCookie() {
    try {
        if (String($request.method).toUpperCase() === 'OPTIONS' || !CAPTURE_URL.test($request.url)) return;
        const header = ObjectKeys2LowerCase($request.headers);
        const ua = header['user-agent'] || USER_AGENT;
        // /auth/refresh 请求体携带 refresh_token；抓包脚本先于浏览器请求执行，立即换取新 token 对并保存
        if (/\/auth\/refresh/.test($request.url)) {
            const body = $.toObj($request.body) || {};
            const rt = normalizeToken(body.refresh_token);
            if (!rt) return;
            const fresh = await requestRefresh(rt, ua);
            await saveFreshAccount(fresh, ua, '获取凭证成功');
            return;
        }
        const token = normalizeToken(header.authorization);
        if (!token || !/^Bearer\s+/i.test(header.authorization || '')) return;
        const user = { token, ua };
        const profile = await apiRequest(user, '/me');
        if (profile?.id === undefined || profile.id === null || profile.id === '') throw new Error('用户信息缺少账号 ID，未保存凭证');
        const index = $.userArr.findIndex(e => e && (String(e.id || '') === String(profile.id) || normalizeToken(e.token) === token));
        const oldData = index >= 0 ? $.userArr[index] : {};
        const newData = { ...oldData, ...user, id: String(profile.id), userName: oldData.userName || profile.username || `用户${profile.id}` };
        if (index >= 0 && $.toStr(oldData) === $.toStr(newData)) { $.log('Token 未变化，跳过写入'); return; }
        index >= 0 ? $.userArr[index] = newData : $.userArr.push(newData);
        await persistAccounts();
        const msg = `获取 Token 成功：${newData.userName}（共 ${$.userArr.length} 个账号）`;
        $.Messages.push(msg);
        $.log(msg);
    } catch (e) {
        const msg = `凭证获取失败：${e.message || e}`;
        $.Messages.push(msg);
        $.log(msg);
    }
}

// 用 refresh_token 换取新 token 对；返回 { access_token, refresh_token, user }
async function requestRefresh(refreshToken, ua) {
    const rt = normalizeToken(refreshToken);
    if (!rt || /\s/.test(rt)) throw new Error('缺少有效 refresh_token');
    const response = await Request({
        url: `${HOST}/api/v1/auth/refresh`,
        method: 'post',
        headers: {
            Accept: 'application/json, text/plain, */*',
            'Content-Type': 'application/json',
            Origin: HOST,
            Referer: `${HOST}/dashboard`,
            'Accept-Language': 'zh',
            'User-Agent': ua || USER_AGENT
        },
        body: { refresh_token: rt },
        _respType: 'all'
    });
    if (!response) throw new Error('续期接口无响应');
    const httpStatus = Number(response.statusCode || response.status);
    const body = typeof response.body === 'string' ? $.toObj(response.body) : response.body;
    if (!body || typeof body !== 'object') throw new Error(`续期接口返回非 JSON（HTTP ${httpStatus || '未知'}）`);
    if (httpStatus < 200 || httpStatus >= 300 || body.code !== 0) throw new Error(body.message || body.msg || `续期失败（HTTP ${httpStatus || '未知'}，code=${body.code}）`);
    if (!body.data?.access_token) throw new Error('续期响应缺少 access_token');
    return body.data;
}

// 将续期得到的 token 对按用户 ID 合并进账号列表（不存在则新增）
async function saveFreshAccount(fresh, ua, action) {
    const id = fresh?.user?.id;
    if (id === undefined || id === null || id === '') throw new Error('续期响应缺少账号 ID，未保存凭证');
    const index = $.userArr.findIndex(e => e && String(e.id || '') === String(id));
    const oldData = index >= 0 ? $.userArr[index] : {};
    const newData = {
        ...oldData,
        token: fresh.access_token,
        refresh_token: fresh.refresh_token || oldData.refresh_token,
        ua: oldData.ua || ua,
        id: String(id),
        userName: oldData.userName || fresh.user?.username || `用户${id}`
    };
    if (index >= 0 && $.toStr(oldData) === $.toStr(newData)) { $.log('凭证未变化，跳过写入'); return; }
    index >= 0 ? $.userArr[index] = newData : $.userArr.push(newData);
    await persistAccounts();
    const msg = `${action}：${newData.userName}（共 ${$.userArr.length} 个账号）`;
    $.Messages.push(msg);
    $.log(msg);
}

async function persistAccounts() {
    if (!$.setdata($.toStr($.userArr), 'xingchi_data')) throw new Error('账号数据保存失败');
    pushDaidai({ envs: [['xingchi_data', $.toStr($.userArr)]] });
}

async function doSign(user) {
    let msg;
    try {
        let status = await apiRequest(user, '/checkin');
        if (status?.enabled === false) {
            msg = '签到：活动未开启';
        } else if (status?.claimed_today === true) {
            msg = `签到：今日已签到${formatStatus(status)}`;
        } else {
            if (typeof status?.claimed_today !== 'boolean') throw new Error('签到状态格式异常，未发起签到');
            let claim;
            try {
                claim = await apiRequest(user, '/checkin', 'post');
            } catch (e) {
                if (e.reason !== 'CHECKIN_ALREADY_CLAIMED') throw e;
                status = await apiRequest(user, '/checkin');
                if (status?.claimed_today !== true) throw new Error('接口提示已签到，但状态未确认');
                msg = `签到：今日已签到${formatStatus(status)}`;
            }
            if (!msg) {
                status = claim?.status;
                if (status?.claimed_today !== true) status = await apiRequest(user, '/checkin');
                if (status?.claimed_today !== true) throw new Error('领取响应未确认签到成功，请到网页核对');
                const amount = formatAmount(claim?.amount);
                msg = `签到：成功${amount ? `，到账 ${amount} 额度` : ''}${formatStatus(status)}`;
            }
        }
    } catch (e) {
        msg = `签到失败：${e.message || e}`;
    }
    $.log(msg);
    $.messages.push(msg);
}

async function getBalance(user) {
    let msg;
    try {
        const profile = await apiRequest(user, '/me');
        const balance = formatAmount(profile.balance);
        if (!balance || !['number', 'string'].includes(typeof profile.balance)) throw new Error('接口未返回有效余额');
        msg = `总余额：${balance} 额度`;
    } catch (e) {
        msg = `余额查询失败：${e.message || e}`;
    }
    $.log(msg);
    $.messages.push(msg);
}

// ---------- 工具函数 ----------

// key 转小写 (抓包头大小写不定)
function ObjectKeys2LowerCase(obj = {}) { return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k.toLowerCase(), v])); }

// 账号变量兼容呆呆面板同名多行合并格式：row&row（每行一台手机的 JSON），也兼容单数组/单对象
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

// 重写抓到的数据即时推呆呆面板（仅手机侧；网关同值跳过，失败静默不影响主流程）
// 凭证（*_data 等）走 envs 通道→面板环境变量；配置/抓包产物走 boxjs 通道→面板 config.sh/box.dat
function pushDaidai(payload) {
    try {
        if ($.isNode()) return;
        const api = (getEnv('TOOLS_API', '@tools.address') || '').replace(/\/+$/, '');
        const token = getEnv('TOOLS_API_TOKEN', '@tools.token') || '';
        const envs = (payload.envs || []).map(([name, value]) => ({ name, value: String(value) }));
        const boxjs = (payload.boxjs || []).map(([key, value]) => ({ key, value: String(value) }));
        if (!api || !token || (!envs.length && !boxjs.length)) return;
        const task = new Promise(resolve => {
            const timer = setTimeout(resolve, 10000);
            $.post({ url: `${api}/api/daidai/env/sync`, headers: { 'X-Token': token, 'Content-Type': 'application/json' }, body: $.toStr({ envs, boxjs, source: getDaidaiSource() }) }, (err, resp, data) => {
                clearTimeout(timer);
                const r = $.toObj(data);
                const fail = (r && r.failed || []).map(f => f.name || f.key).join(',');
                (err || (r && r.error) || fail) && $.log(`[呆呆推送] 异常已忽略: ${err && (err.message || err) || (r && r.error) || fail}`);
                resolve();
            });
        }).catch(e => $.log(`[呆呆推送] 异常已忽略: ${e.message || e}`));
        $.daidaiTasks.push(task);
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
    if ($.is_debug === 'true') {
        if (typeof content == 'string') $.log(start + content + end);
        else if (typeof content == 'object') $.log(start + $.toStr(content) + end);
    }
}

// 请求函数二次封装
async function Request(options) {
    const { _method, _respType = 'body', _timeout = 15000, ...request } = options.url ? options : { url: options };
    const method = (_method || request.method || ('body' in request ? 'post' : 'get')).toLowerCase();
    request.method = method;
    request.followRedirect = false;
    if ((method === 'post' || method === 'put') && request.body && typeof request.body === 'object') {
        request.body = JSON.stringify(request.body);
        request.headers = { 'Content-Type': 'application/json', ...request.headers };
    }
    // Node 禁止 HTTP 错误抛出和自动重试，保留 409 响应并避免重复领取。
    if ($.isNode()) {
        request.throwHttpErrors = false;
        request.retry = { limit: 0 };
        request.timeout = { request: _timeout };
    }
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('接口请求超时')), _timeout);
        try {
            debug(request, '[Request]');
            $[method](request, (error, response) => {
                clearTimeout(timer);
                debug(response, '[response]');
                if (error && !response) return reject(new Error('网络请求失败，请检查连接'));
                resolve(_respType === 'all' ? response : $.toObj(response?.[_respType], response?.[_respType]));
            });
        } catch (e) {
            clearTimeout(timer);
            reject(e);
        }
    });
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

function getDaidaiSource() {
    let source = String(getEnv('DAIDAI_DEVICE', '@daidai.device') || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
    if (!source) {
        source = 'dev_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        $.setdata(source, '@daidai.device');
    }
    return source;
}

function normalizeToken(value) {
    return typeof value === 'string' ? value.trim().replace(/^Bearer\s+/i, '').trim() : '';
}

async function apiRequest(user, path, method = 'get', _retried = false) {
    const token = normalizeToken(user?.token);
    if (!token || /\s/.test(token)) throw new Error('账号缺少有效 token，请重新抓取');
    const headers = {
        Accept: 'application/json, text/plain, */*',
        Authorization: `Bearer ${token}`,
        Origin: HOST,
        Referer: `${HOST}/dashboard`,
        'X-User-UI-Request': '1',
        'Accept-Language': 'zh',
        'User-Agent': user.ua || USER_AGENT
    };
    if (path === '/me') headers['X-User-UI-Request'] = '1';
    const url = `${HOST}/api/v1${path === '/me' ? '/auth/me' : `/user${path}`}`;
    const response = await Request({ url, method, headers, _respType: 'all' });
    if (!response) throw new Error('接口无响应，请检查网络');
    const httpStatus = Number(response.statusCode || response.status);
    const body = typeof response.body === 'string' ? $.toObj(response.body) : response.body;
    const unauthorized = httpStatus === 401 || httpStatus === 403 || [401, 403].includes(Number(body?.code));
    if (unauthorized) {
        if (!_retried && !user?._refreshFailed && normalizeToken(user?.refresh_token)) {
            try {
                const fresh = await requestRefresh(user.refresh_token, user.ua);
                user.token = fresh.access_token;
                user.refresh_token = fresh.refresh_token || user.refresh_token;
                if (fresh.user?.id !== undefined) user.id = String(fresh.user.id);
                await persistAccounts();
                $.log(`Token 已续期：${user.userName || (user.id ? `用户${user.id}` : '账号')}`);
                return await apiRequest(user, path, method, true);
            } catch (e) {
                Object.defineProperty(user, '_refreshFailed', { value: true, configurable: true, enumerable: false });
                throw new Error(`Token 续期失败：${e.message || e}，请重新抓包`);
            }
        }
        throw new Error('Token 已失效或无权限，请重新登录并抓取');
    }
    if (!body || typeof body !== 'object') throw new Error(`接口返回非 JSON（HTTP ${httpStatus || '未知'}）`);
    if (httpStatus < 200 || httpStatus >= 300 || body.code !== 0) {
        const error = new Error(body.message || body.msg || `接口异常（HTTP ${httpStatus || '未知'}，code=${body.code}）`);
        error.reason = body.reason;
        throw error;
    }
    if (!body.data || typeof body.data !== 'object') throw new Error('接口返回缺少 data');
    return body.data;
}

function formatAmount(value) {
    if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) return '';
    return String(Number(Number(value).toFixed(2)));
}

function formatStatus(status) {
    const details = [];
    if (Number.isInteger(status.total_count) && status.total_count >= 0) details.push(`累计 ${status.total_count} 天`);
    const amount = formatAmount(status.total_amount);
    if (amount) details.push(`累计领取 ${amount} 额度`);
    return details.length ? `；${details.join('，')}` : '';
}

!(async () => {
    if (typeof $request !== 'undefined') {
        await GetCookie();
    } else {
        await main();
    }
})()
    .catch((e) => $.Messages.push(e.message || e) && $.logErr(e))
    .finally(async () => {
        await Promise.all($.daidaiTasks);
        await sendMsg($.Messages.join('\n').trimStart().trimEnd());
        $.isNode() || $.done();
    });

function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; return "POST" === e && (s = this.post), new Promise(((e, r) => { s.call(this, t, ((t, s, a) => { t ? r(t) : e(s) })) })) } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null) { try { return JSON.stringify(t) } catch { return e } } getjson(t, e) { let s = e; if (this.getdata(t)) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise((e => { this.get({ url: t }, ((t, s, r) => e(r))) })) } runScript(t, e) { return new Promise((s => { let r = this.getdata("@chavy_boxjs_userCfgs.httpapi"); r = r ? r.replace(/\n/g, "").trim() : r; let a = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); a = a ? 1 * a : 20, a = e && e.timeout ? e.timeout : a; const [i, o] = r.split("@"), n = { url: `http://${o}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: a }, headers: { "X-Key": i, Accept: "*/*" }, timeout: a }; this.post(n, ((t, e, r) => s(r))) })).catch((t => this.logErr(t))) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e); if (!s && !r) return {}; { const r = s ? t : e; try { return JSON.parse(this.fs.readFileSync(r)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e), a = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, a) : r ? this.fs.writeFileSync(e, a) : this.fs.writeFileSync(t, a) } } lodash_get(t, e, s = void 0) { const r = e.replace(/\[(\d+)\]/g, ".$1").split("."); let a = t; for (const t of r) if (a = Object(a)[t], void 0 === a) return s; return a } lodash_set(t, e, s) { return Object(t) !== t || (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce(((t, s, r) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[r + 1]) >> 0 == +e[r + 1] ? [] : {}), t)[e[e.length - 1]] = s), t } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, r] = /^@(.*?)\.(.*?)$/.exec(t), a = s ? this.getval(s) : ""; if (a) try { const t = JSON.parse(a); e = t ? this.lodash_get(t, r, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, r, a] = /^@(.*?)\.(.*?)$/.exec(e), i = this.getval(r), o = r ? "null" === i ? null : i || "{}" : "{}"; try { const e = JSON.parse(o); this.lodash_set(e, a, t), s = this.setval(JSON.stringify(e), r) } catch (e) { const i = {}; this.lodash_set(i, a, t), s = this.setval(JSON.stringify(i), r) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar)) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", ((t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } })).then((t => { const { statusCode: r, statusCode: a, headers: i, rawBody: o } = t, n = s.decode(o, this.encoding); e(null, { status: r, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: r, response: a } = t; e(r, a, a && s.decode(a.rawBody, this.encoding)) })) } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let r = require("iconv-lite"); this.initGotEnv(t); const { url: a, ...i } = t; this.got[s](a, i).then((t => { const { statusCode: s, statusCode: a, headers: i, rawBody: o } = t, n = r.decode(o, this.encoding); e(null, { status: s, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: s, response: a } = t; e(s, a, a && r.decode(a.rawBody, this.encoding)) })) } } time(t, e = null) { const s = e ? new Date(e) : new Date; let r = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in r) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? r[e] : ("00" + r[e]).substr(("" + r[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let r = t[s]; null != r && "" !== r && ("object" == typeof r && (r = JSON.stringify(r)), e += `${s}=${r}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", r = "", a) { const i = t => { switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: return { url: t.url || t.openUrl || t["open-url"] }; case "Loon": return { openUrl: t.openUrl || t.url || t["open-url"], mediaUrl: t.mediaUrl || t["media-url"] }; case "Quantumult X": return { "open-url": t["open-url"] || t.url || t.openUrl, "media-url": t["media-url"] || t.mediaUrl, "update-pasteboard": t["update-pasteboard"] || t.updatePasteboard }; case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, r, i(a)); break; case "Quantumult X": $notify(e, s, r, i(a)); case "Node.js": }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), r && t.push(r), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, t.stack) } } wait(t) { return new Promise((e => setTimeout(e, t))) } done(t = {}) { const e = ((new Date).getTime() - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${e} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }
