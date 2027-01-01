/**
 * 脚本名称：天翼云盘签到
 * 活动规则：绿色体系每日签到、云盘存储签到、绿色任务、绿色等级权益
 * 脚本说明：走 PC 统一登录（unifyLoginForPC.action 取 j_rsaKey，账密 RSA 加密），
 *          登录后缓存 sessionKey/sessionSecret 与信任设备到 tyyp_cache，失效自动重登；
 *          每次执行依次完成绿色体系签到、云盘存储签到、绿色任务、绿色等级权益与云盘容量查询。
 *          已移除失效的存储抽奖及平台专用环境变量/文件缓存等配置，账号格式保持 账号;密码。
 * 配置说明：boxjs「天翼云盘」区域填写 tyyp_account，格式 账号;密码，多账号以 # 或换行分隔
 *          Node 环境变量同名可用: TYYP_ACCOUNT；tyyp_cache 由脚本自动维护；tyyp_debug 调试日志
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

const $ = new Env('天翼云盘');
$.is_debug = String(getEnv('tyyp_debug', 'is_debug') || 'false') === 'true';
$.Messages = [];

// ---- 业务常量 ----
const APP_NAME = '天翼云盘';
const ACCOUNT_KEY = 'tyyp_account';
const CACHE_KEY = 'tyyp_cache';
const ACTIVITY_ID = 'ACT2024cztx';
const LOGIN_APP_KEY = '8025431004';
const LOGIN_CLIENT_TYPE = '10020';
const BASE_M = 'https://m.cloud.189.cn';
const BASE_API = 'https://api.cloud.189.cn';
const BASE_CLOUD = 'https://cloud.189.cn';
const BASE_AUTH = 'https://open.e.189.cn/api/logbox/oauth2';
const GREEN_REFERER = 'https://m.cloud.189.cn/zt/2024/green-task-system/index.html?uxChannel=10021132000';
const PC_SUFFIX_PARAM = 'clientType=TELEMAC&version=1.0.0&channelId=web_cloud.189.cn';
const APP_UA = 'Mozilla/5.0 (Linux; Android 13; SM-N9860) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Ecloud/11.1.0 Mobile Safari/537.36';
const PC_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) cloud189/1.0.0 Chrome/69.0.3497.128 Electron/4.2.12 Safari/537.36';
const PHONE_MASK = '***********';
const DEVICE_SALT = 'tianyi-green-qinglong-device-v1';

// 已确认可直连完成的任务（含强制白名单任务）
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
const FORCE_TASK_NAME_PATTERNS = ['月月备份减碳排', '完成1次手动上传文件', '完成1次分享'];
const TASK_MAX_DO_OVERRIDES = { TASK_2024_SDshangchuan: 10 };
const PAID_TASK_NAME_RE = /订购|购买|开通|空间包|办公包|会员|付费/;
const TASK_TYPES = [1, 2, 3, 4];
const MAX_DO_PER_TASK = 5;
const INTERVAL_MIN = 0;
const INTERVAL_MAX = 30;

// ---- 主函数 ----
async function main() {
    const accounts = parseAccounts(getEnv(ACCOUNT_KEY));
    if (!accounts.length) throw new Error(`未配置账号：请在 boxjs「${APP_NAME}」填写 ${ACCOUNT_KEY}（账号;密码，多账号以 # 或换行分隔）❌`);

    $.log(`\n----- ${APP_NAME} 开始执行 -----`);
    $.log(`👥 账号数量：${accounts.length}`);
    const cache = loadCache();
    const loginManager = new TianyiLoginManager(cache);

    let ok = 0, fail = 0;
    for (let i = 0; i < accounts.length; i++) {
        const acc = accounts[i];
        const account = new TianyiGreenAccount({ username: acc.username, password: acc.password }, i + 1, loginManager);
        $.log(`\n----- 账号 [${i + 1}/${accounts.length}] ${mask(acc.username)} 开始执行 -----`);
        try {
            await account.run();
            ok++;
        } catch (e) {
            fail++;
            const msg = `❌ ${sanitizeLogText(e && e.message || e)}`;
            $.log(msg);
            account.addSummary(msg);
        }
        for (const item of account.summary) $.Messages.push(`[${account.name}] ${item}`);
        if (i < accounts.length - 1) await $.wait(randInt(INTERVAL_MIN, INTERVAL_MAX) * 1000 || 1200);
    }
    $.Messages.push(`📊 ${APP_NAME}: 成功 ${ok} / 失败 ${fail}`);
    $.log(`\n----- 所有账号执行完成 -----`);
}

// ---------- 缓存（boxjs / box.dat） ----------
function loadCache() {
    let data = $.getjson(CACHE_KEY, {});
    if (!data || typeof data !== 'object') data = {};
    if (!data.accounts || typeof data.accounts !== 'object') data.accounts = {};
    return data;
}

function saveCache(cache) {
    try {
        $.setjson(cache, CACHE_KEY);
    } catch (e) {
        $.log(`缓存写入失败：${e.message || e}`);
    }
}

// ---------- 账号解析 ----------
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

// ---------- 登录管理 ----------
class TianyiLoginManager {
    constructor(cache) {
        this.cache = cache;
    }

    key(username) {
        return sha1Hex(`tyyp:${username}`);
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
        delete e.pendingLogin;
        delete e.pendingSmsLogin;
        e.trustedDevice = true;
        return e;
    }

    makeDeviceId(username) {
        return Crypt('sha256', `${username}|${DEVICE_SALT}|SM-N9860|Android13`).slice(0, 32);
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
            if (!seed.DEVICEID) seed.DEVICEID = `${String(e.deviceId).toUpperCase()}=${sha1Hex(e.deviceId).slice(0, 32).toUpperCase()}`;
            if (!seed.GUID) seed.GUID = String(e.deviceId).slice(0, 32);
        }
        return seed;
    }

    pinTrustedDevice(e, jarCookies = {}) {
        if (!e.pinnedCookies || typeof e.pinnedCookies !== 'object') e.pinnedCookies = {};
        for (const key of ['DEVICEID', 'GUID', 'GRAYNUMBER', 'OPENINFO']) {
            if (jarCookies && jarCookies[key]) e.pinnedCookies[key] = jarCookies[key];
        }
        e.trustedDevice = true;
        e.devicePinnedAt = new Date().toISOString();
    }

    deviceHeaders(deviceId) {
        return {
            'X-Ecloud-Device-Id': deviceId,
            'X-Device-Id': deviceId,
            'X-Request-Device': deviceId,
            'x-request-id': randomId(32),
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
            $.log(`[${mask(account.username)}] 复用缓存 sessionKey=${mask(e.sessionKey)}｜信任设备=${e.deviceId.slice(0, 12)}...`);
            this.pinTrustedDevice(e, e.storageCookies || {});
            saveCache(this.cache);
            return e.sessionKey;
        }
        if (e.sessionKey) $.log(`[${mask(account.username)}] 缓存 sessionKey 已失效，使用固定设备重登 deviceId=${e.deviceId.slice(0, 12)}...`);
        const loginInfo = await this.loginByPassword(account, e);
        e.sessionKey = loginInfo.sessionKey;
        e.sessionSecret = loginInfo.sessionSecret || '';
        e.accessToken = loginInfo.accessToken || '';
        e.updatedAt = new Date().toISOString();
        saveCache(this.cache);
        return e.sessionKey;
    }

    async ensureStorageCookieJar(account) {
        const e = this.entry(account.username);
        if (e.storageCookies && Object.keys(e.storageCookies).length) return new CookieJar(e.storageCookies);
        if (!account.username || !account.password) throw new Error('云盘存储签到需要账号密码登录 Cookie');
        $.log(`[${mask(account.username)}] 云盘存储签到缺少网页登录 Cookie，尝试刷新登录态`);
        const loginInfo = await this.loginByPassword(account, e);
        e.sessionKey = loginInfo.sessionKey;
        e.sessionSecret = loginInfo.sessionSecret || '';
        e.accessToken = loginInfo.accessToken || '';
        e.updatedAt = new Date().toISOString();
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
        if (!validHeaderValue(pre.lt) && pre.cookies && pre.cookies.LT) pre.lt = pre.cookies.LT;
        pre.lt = sanitizeHeaderValue(pre.lt);
        if (!validHeaderValue(pre.lt)) throw new Error('登录页缺少合法 LT Cookie');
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
        const body = { appKey: LOGIN_APP_KEY, accountType: '02', userName };
        try {
            const res = await httpRequest('POST', `${BASE_AUTH}/needcaptcha.do`, { body, headers, jar });
            const text = String(res.text || '').trim();
            return text && text !== '0';
        } catch (err) {
            $.log(`[${mask(account.username)}] needcaptcha 检测失败，改由 loginSubmit 判断：${err.message}`);
            return false;
        }
    }

    async loginByPassword(account, e) {
        const pre = await this.getPrelogin(account, e);
        const needCaptcha = await this.checkNeedCaptcha(account, pre, e);
        if (needCaptcha) throw new Error('登录需要图形验证码，请稍后重试或先在天翼云盘 APP 登录一次');

        const jar = new CookieJar(pre.cookies || {});
        const data = {
            appKey: LOGIN_APP_KEY,
            accountType: '02',
            userName: `{RSA}${rsaEncode(pre.jRsakey, account.username)}`,
            password: `{RSA}${rsaEncode(pre.jRsakey, account.password)}`,
            validateCode: '',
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
                throw new Error(`登录需要图形验证码：${msg.slice(0, 120)}`);
            }
            if (/设备ID不存在|二次设备校验|设备锁|device/i.test(msg) || String(json.result) === '-133' || String(json.result) === '-134') {
                throw new Error(`登录需要设备/短信二次验证：${msg.slice(0, 120)}`);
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
        }).catch(err => $.log(`[${mask(account.username)}] 存储签到 Cookie 刷新失败：${err.message}`));
        e.storageCookies = jar.export();
        this.pinTrustedDevice(e, e.storageCookies);
        $.log(`[${mask(account.username)}] 已固定信任设备 deviceId=${e.deviceId.slice(0, 12)}...`);

        const sessionUrl = `${BASE_API}/getSessionForPC.action?redirectURL=${encodeURIComponent(json.toUrl)}&${PC_SUFFIX_PARAM}`;
        const sRes = await requestJson('GET', sessionUrl, {
            headers: {
                'User-Agent': PC_UA,
                'Accept': 'application/json;charset=UTF-8',
                ...this.deviceHeaders(e.deviceId)
            }
        });
        if (!sRes.sessionKey) throw new Error(`getSessionForPC 未返回 sessionKey：${JSON.stringify(sRes).slice(0, 200)}`);
        $.log(`[${mask(account.username)}] 登录成功，sessionKey=${mask(sRes.sessionKey)}`);
        return sRes;
    }
}

// ---------- 账号业务 ----------
class TianyiGreenAccount {
    constructor(info, index, loginManager) {
        this.index = index;
        this.name = mask(info.username || info.name) || `账号${index}`;
        this.username = info.username || '';
        this.password = info.password || '';
        this.sessionKey = '';
        this.loginManager = loginManager;
        this.summary = [];
    }

    log(msg) {
        $.log(`[${this.name}] ${sanitizeLogText(msg)}`);
    }

    section(title) {
        $.log(`\n----- ${this.name}｜${title} -----`);
    }

    addSummary(msg) {
        this.summary.push(msg);
    }

    commonParams(extra = {}) {
        return { sessionKey: this.sessionKey, activityId: ACTIVITY_ID, ...extra };
    }

    async ensureSession() {
        this.sessionKey = await this.loginManager.ensureSession({ username: this.username, password: this.password, name: this.name });
    }

    async signInfo() {
        return get(`${BASE_M}/market/signInNewInfo.action`, this.commonParams());
    }

    async signIn() {
        this.section('绿色体系签到');
        const before = await this.signInfo().catch(e => ({ error: e.message }));
        if (before.error) this.log(`签到状态读取失败：${before.error}`);
        else this.log(`签到状态：day=${before.data}，status=${before.status}，result=${before.result}`);

        const res = await get(`${BASE_M}/market/signInNew.action`, this.commonParams()).catch(e => ({ error: e.message }));
        if (res.error) {
            this.log(`绿色体系签到失败：${res.error}`);
            this.addSummary(`绿色体系签到失败：${res.error}`);
        } else if (ok(res) && res.result === true) {
            const rewardTexts = extractRewardTexts(res);
            const rewardText = rewardTexts.length ? `，奖励：${rewardTexts.join('，')}` : '，接口未返回明确奖励字段';
            this.log(`绿色体系签到：成功/已签到${rewardText}`);
            this.addSummary(`绿色体系签到：成功/已签到${rewardText}`);
        } else {
            const rewardTexts = extractRewardTexts(res);
            const rewardText = rewardTexts.length ? `，奖励：${rewardTexts.join('，')}` : '';
            this.log(`绿色体系签到返回${rewardText}：${compactJson(res)}`);
            this.addSummary(`绿色体系签到返回${rewardText}：${res.msg || compactJson(res, 80)}`);
        }

        const after = await this.signInfo().catch(() => null);
        if (after) this.log(`签到后天数：${after.data}`);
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

    async storageSignIn() {
        this.section('云盘存储签到');
        let jar = null;
        try {
            jar = await this.loginManager.ensureStorageCookieJar({ username: this.username, password: this.password, name: this.name });
        } catch (e) {
            this.log(`Cookie 获取失败：${e.message}`);
            this.addSummary(`云盘存储签到失败：${e.message}`);
            return;
        }

        const cacheEntry = this.loginManager.entry(this.username);
        const apiSessionKey = cacheEntry.sessionKey || this.sessionKey;
        const apiSessionSecret = cacheEntry.sessionSecret || '';
        if (!apiSessionKey || !apiSessionSecret) {
            this.log('存储签到失败：缺少 sessionKey/sessionSecret');
            this.addSummary('云盘存储签到失败：缺少 sessionKey/sessionSecret');
            return;
        }

        const res = await this.storageUserSign(jar, apiSessionKey, apiSessionSecret).catch(e => ({ error: e.message }));
        if (res.error) {
            this.log(`存储签到失败：${res.error}`);
            this.addSummary(`云盘存储签到失败：${res.error}`);
            return;
        }
        const bonus = storageBonusText(res);
        const signText = bonus ? sanitizeLogText(bonus) : `接口返回：${sanitizeLogText(compactJson(res, 120))}`;
        this.log(`存储签到：${signText}`);
        this.addSummary(`云盘存储签到：${signText}`);
    }

    async getTaskList(taskType) {
        return get(`${BASE_M}/market/getGreenTaskList.action`, this.commonParams({
            random: Math.random(),
            taskType
        }));
    }

    skipReason(task) {
        const taskId = task.taskId;
        const taskName = String(task.taskName || '');
        if (!taskId) return '缺少 taskId';
        if (task.status === true) return '已完成';
        if (DIRECT_TASKS.has(taskId)) return '';
        if (isForceTask(task)) return '';
        if (PAID_TASK_NAME_RE.test(taskName)) return '订购/付费任务跳过';
        return '未在直连白名单，跳过';
    }

    async doGreenTask(taskId) {
        return postForm(`${BASE_M}/market/doGreenTask.action`, this.commonParams({ taskId }));
    }

    async collectGreenTaskStats() {
        const stats = { total: 0, completed: 0, pending: 0, failedTypes: [] };
        for (const taskType of TASK_TYPES) {
            const res = await this.getTaskList(taskType).catch(e => ({ error: e.message }));
            if (res.error) { stats.failedTypes.push(`${taskTypeLabel(taskType)}：${res.error}`); continue; }
            if (!ok(res)) { stats.failedTypes.push(`${taskTypeLabel(taskType)}：${compactJson(res, 120)}`); continue; }
            const tasks = Array.isArray(res.data) ? res.data : [];
            for (const task of tasks) {
                stats.total++;
                const doneTimes = Number(task.doneTimes || 0);
                const taskTimes = Number(task.taskTimes || 1);
                if (task.status === true || doneTimes >= taskTimes) stats.completed++;
                else stats.pending++;
            }
        }
        return stats;
    }

    async runGreenTasks() {
        this.section('绿色任务');
        let doneCount = 0;
        let failedCount = 0;
        let totalTasks = 0;
        let completedBefore = 0;
        let pendingTasks = 0;
        const typeLines = [];
        const executedLines = [];
        const failedFetchLines = [];
        const skipReasons = {};

        for (const taskType of TASK_TYPES) {
            const res = await this.getTaskList(taskType).catch(e => ({ error: e.message }));
            if (res.error) { failedFetchLines.push(`${taskTypeLabel(taskType)} 获取失败：${res.error}`); continue; }
            if (!ok(res)) { failedFetchLines.push(`${taskTypeLabel(taskType)} 获取异常：${compactJson(res)}`); continue; }
            const tasks = Array.isArray(res.data) ? res.data : [];
            totalTasks += tasks.length;
            let typeCompleted = 0;
            for (const task of tasks) {
                if (task.status === true) {
                    typeCompleted++;
                    completedBefore++;
                    continue;
                }
                pendingTasks++;
                const reason = this.skipReason(task);
                if (reason) {
                    if (!skipReasons[reason]) skipReasons[reason] = [];
                    skipReasons[reason].push(task.taskName || task.taskId);
                    continue;
                }
                const remainRaw = Math.max(0, Number(task.taskTimes || 1) - Number(task.doneTimes || 0));
                const remain = Math.max(1, Math.min(taskMaxDo(task), remainRaw || 1));
                const taskName = task.taskName || task.taskId;
                let taskSuccessCount = 0;
                let taskFailCount = 0;
                for (let i = 0; i < remain; i++) {
                    const r = await this.doGreenTask(task.taskId).catch(e => ({ error: e.message }));
                    if (r.error) {
                        this.log(`第${i + 1}次失败：${r.error}`);
                        failedCount++;
                        taskFailCount++;
                        break;
                    }
                    if (ok(r) && r.data === true) {
                        doneCount++;
                        taskSuccessCount++;
                    } else {
                        this.log(`第${i + 1}次返回：${compactJson(r)}`);
                        if (!ok(r)) break;
                    }
                    await $.wait(800 + randInt(0, 500));
                }
                executedLines.push(`${taskName}：成功${taskSuccessCount}/${remain}次${taskFailCount ? `，失败${taskFailCount}次` : ''}`);
            }
            typeLines.push(`📊 ${taskTypeLabel(taskType)}：总 ${tasks.length}｜已完成 ${typeCompleted}｜待处理 ${tasks.length - typeCompleted}`);
        }
        for (const line of typeLines) this.log(line);
        for (const line of failedFetchLines) this.log(`⚠️ ${line}`);
        if (executedLines.length) this.log(`✅ 本次执行：${executedLines.join('；')}`);
        const skipSummary = Object.entries(skipReasons).map(([reason, items]) => `${reason}：${items.length}个`).join('；');
        if (skipSummary) this.log(`⏭️ 跳过摘要：${skipSummary}`);
        this.log(`🧾 执行前汇总：总 ${totalTasks} 个，已完成 ${completedBefore} 个，未完成 ${pendingTasks} 个，本次成功 ${doneCount} 次${failedCount ? `，失败 ${failedCount} 次` : ''}`);

        const finalStats = await this.collectGreenTaskStats().catch(e => ({ error: e.message }));
        if (finalStats.error) {
            this.log(`最终复核失败：${finalStats.error}`);
            this.addSummary(`绿色任务：本次成功 ${doneCount} 次，最终复核失败：${finalStats.error}`);
        } else {
            const finalSummary = `已完成 ${finalStats.completed}/${finalStats.total}，未完成 ${finalStats.pending}`;
            this.log(`🎯 最终复核：${finalSummary}`);
            if (finalStats.failedTypes.length) this.log(`⚠️ 复核异常：${finalStats.failedTypes.join('；')}`);
            this.addSummary(`绿色任务：${finalSummary}，本次成功 ${doneCount} 次${failedCount ? `，失败 ${failedCount} 次` : ''}`);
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
            this.log(`等级信息获取失败：${res.error}`);
            this.addSummary(`等级信息获取失败：${res.error}`);
            return;
        }
        if (!ok(res)) {
            this.log(`等级信息异常：${JSON.stringify(res)}`);
            this.addSummary(`等级信息异常：${JSON.stringify(res).slice(0, 80)}`);
            return;
        }

        const data = res.data || {};
        const score = Number(data.userScore || 0);
        const levels = Array.isArray(data.greenLevelList) ? data.greenLevelList : [];
        this.log(`当前绿色分：${score}`);
        let claimed = 0;
        const levelLines = [];
        const claimedNames = [];

        for (const lv of levels) {
            const levelScore = Number(lv.levelScore || 0);
            const levelNo = lv.levelNo;
            if (!levelNo || score < levelScore) continue;

            const rightsRes = await this.getGreenLevelRight(levelNo).catch(e => ({ error: e.message }));
            if (rightsRes.error) { this.log(`${levelNo} ${lv.levelName || ''}：权益列表失败：${rightsRes.error}`); continue; }
            if (!ok(rightsRes)) { this.log(`${levelNo} ${lv.levelName || ''}：权益列表异常：${JSON.stringify(rightsRes)}`); continue; }
            const rights = Array.isArray(rightsRes.data) ? rightsRes.data : [];
            let already = 0;
            let noRemain = 0;
            let levelClaimed = 0;
            for (const right of rights) {
                const prizeId = right.prizeId;
                const rightName = String(right.rightName || prizeId || '').replace(/\$/g, ' ').replace(/\s+/g, ' ').trim();
                if (!prizeId) continue;
                if (right.drawState === true) { already++; continue; }
                if (right.canDraws !== undefined && Number(right.canDraws) <= 0) { noRemain++; continue; }
                const r = await this.drawGreenRight(prizeId, levelNo).catch(e => ({ error: e.message }));
                if (r.error) this.log(`领取失败：${rightName}，${r.error}`);
                else if (ok(r) && r.data) {
                    claimedNames.push(rightName);
                    claimed++;
                    levelClaimed++;
                } else this.log(`领取返回：${rightName}，${JSON.stringify(r)}`);
                await $.wait(800 + randInt(0, 500));
            }
            levelLines.push(`${levelNo} ${lv.levelName || ''}：权益 ${rights.length} 个｜已领 ${already} 个｜本次新领 ${levelClaimed} 个${noRemain ? `｜无剩余 ${noRemain} 个` : ''}`);
        }
        for (const line of levelLines) this.log(line);
        if (claimedNames.length) this.log(`本次新领：${claimedNames.join('；')}`);
        else this.log('本次无新权益可领取');
        this.addSummary(`当前绿色分 ${score}，新领取权益 ${claimed} 个`);
    }

    async run() {
        this.log('开始执行');
        await this.ensureSession();
        await this.signIn();
        await $.wait(500);
        await this.storageSignIn();
        await $.wait(500);
        await this.runGreenTasks();
        await $.wait(500);
        await this.claimPrivileges();
        await this.showCapacity();
        this.log('执行结束');
    }

    async showCapacity() {
        this.section('云盘容量');
        try {
            const cacheEntry = this.loginManager.entry(this.username);
            const sid = cacheEntry.sessionKey || this.sessionKey;
            const jar = await this.loginManager.ensureStorageCookieJar({ username: this.username, password: this.password, name: this.name }).catch(() => null);
            const cookies = jar ? jar.export() : (cacheEntry.storageCookies || {});
            const cookieStr = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
            const resp = await httpRequest('GET', `${BASE_CLOUD}/api/portal/getUserSizeInfo.action`, {
                params: { sessionKey: sid },
                headers: this.storageHeaders({ Cookie: cookieStr, Accept: 'application/xml' })
            }).catch(() => null);
            const xml = resp ? resp.text : '';
            if (!xml || !xml.includes('capacityInfoVO')) { this.log('查询容量失败'); return; }

            const parseXml = (x, tag) => { const m = new RegExp(`<${tag}>([^<]*)</${tag}>`, 'i').exec(x); return m ? m[1] : null; };
            const fmtB = (b) => {
                if (b >= 1099511627776) return `${(b / 1099511627776).toFixed(2)} TB`;
                if (b >= 1073741824) return `${(b / 1073741824).toFixed(2)} GB`;
                if (b >= 1048576) return `${(b / 1048576).toFixed(2)} MB`;
                if (b >= 1024) return `${(b / 1024).toFixed(1)} KB`;
                return `${b} B`;
            };
            const totalSize = Number(parseXml(xml, 'totalSize') || 0);
            const cloudUsed = Number((/<usedSize>([^<]*)<\/usedSize>/.exec(xml) || [])[1] || 0);
            const famMatch = xml.match(/<familyCapacityInfo>([\s\S]*?)<\/familyCapacityInfo>/);
            const famTotal = famMatch ? Number(parseXml(famMatch[1], 'totalSize') || 0) : 0;
            const famUsed = famMatch ? Number(parseXml(famMatch[1], 'usedSize') || 0) : 0;
            const cloudTotal = totalSize - famTotal;
            const cloudPct = cloudTotal > 0 ? (cloudUsed / cloudTotal * 100).toFixed(1) : '0';
            this.log(`云盘：${fmtB(cloudTotal)}｜已用 ${fmtB(cloudUsed)} (${cloudPct}%)｜剩余 ${fmtB(cloudTotal - cloudUsed)}`);
            if (famTotal > 0) this.log(`家庭：${fmtB(famTotal)}｜已用 ${fmtB(famUsed)}｜剩余 ${fmtB(famTotal - famUsed)}`);
            this.log(`合计：${fmtB(totalSize)}`);
            this.addSummary(`云盘容量：合计 ${fmtB(totalSize)}`);
        } catch (e) {
            this.log(`容量查询异常：${e.message}`);
        }
    }
}

// ---------- HTTP / 工具 ----------
class CookieJar {
    constructor(cookies = {}) { this.cookies = { ...cookies }; }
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
    export() { return { ...this.cookies }; }
}

function formEncode(obj) {
    return Object.entries(obj || {}).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v === undefined || v === null ? '' : String(v))}`).join('&');
}

function headerValue(headers, name) {
    if (!headers) return '';
    const lower = name.toLowerCase();
    for (const key of Object.keys(headers)) {
        if (key.toLowerCase() === lower) {
            const value = headers[key];
            return Array.isArray(value) ? value.join(', ') : String(value || '');
        }
    }
    return '';
}

function joinUrl(base, href) {
    if (/^https?:\/\//i.test(href)) return href;
    if (/^\/\//.test(href)) return `https:${href}`;
    const origin = (/^(https?:\/\/[^/?#]+)/i.exec(base) || [])[1] || '';
    if (/^\//.test(href)) return origin + href;
    return `${base.split('?')[0].replace(/\/[^/]*$/, '/')}${href}`;
}

function httpRequest(method, url, { params = {}, body = null, headers = {}, timeout = 20000, jar = null, follow = 0 } = {}) {
    return new Promise((resolve, reject) => {
        let finalUrl = url;
        const qs = Object.entries(params || {})
            .filter(([, v]) => v !== undefined && v !== null)
            .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
            .join('&');
        if (qs) finalUrl += `${finalUrl.includes('?') ? '&' : '?'}${qs}`;

        const finalHeaders = { ...headers };
        if (jar) {
            const cookieText = jar.header(finalHeaders.Cookie || finalHeaders.cookie || '');
            if (cookieText) finalHeaders.Cookie = cookieText;
            delete finalHeaders.cookie;
        }
        let data = null;
        if (body !== null && body !== undefined) {
            data = typeof body === 'string' ? body : formEncode(body);
            if (!finalHeaders['Content-Type'] && !finalHeaders['content-type']) finalHeaders['Content-Type'] = 'application/x-www-form-urlencoded';
        }

        const options = { url: finalUrl, headers: finalHeaders, timeout, followRedirect: false };
        if (data !== null) options.body = data;
        const fn = method === 'POST' ? $.post : $.get;
        let settled = false;
        const timer = setTimeout(() => {
            if (!settled) { settled = true; reject(new Error('请求超时')); }
        }, timeout + 2000);

        fn.call($, options, async (error, response, respData) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (error) { reject(new Error(String((error && error.message) || error))); return; }
            try {
                const statusCode = Number((response && (response.statusCode || response.status)) || 0);
                const respHeaders = (response && response.headers) || {};
                if (jar) jar.setFromHeaders(respHeaders['set-cookie'] || respHeaders['Set-Cookie']);
                const text = typeof respData === 'string' ? respData : (response && typeof response.body === 'string' ? response.body : '');
                const location = headerValue(respHeaders, 'location');
                if (location && statusCode >= 300 && statusCode < 400 && follow > 0) {
                    const r = await httpRequest('GET', joinUrl(finalUrl, location), { headers, timeout, jar, follow: follow - 1 });
                    resolve(r);
                    return;
                }
                let json = null;
                try { json = JSON.parse(text); } catch (_) { json = null; }
                resolve({ statusCode, headers: respHeaders, text, json, url: finalUrl });
            } catch (e) {
                reject(e);
            }
        });
    });
}

async function requestJson(method, url, opts = {}) {
    const r = await httpRequest(method, url, opts);
    if (r.statusCode < 200 || r.statusCode >= 300) throw new Error(`HTTP ${r.statusCode}: ${r.text.slice(0, 300)}`);
    return r.json || { raw: r.text };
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

function get(url, params = {}, headers = {}) {
    return requestJson('GET', url, { params, headers: greenHeaders(headers) });
}

function postForm(url, body = {}, headers = {}) {
    return requestJson('POST', url, { body, headers: greenHeaders(headers) });
}

// ---- 加解密/哈希（纯 JS，兼容多端） ----
function utf8Bytes(str) {
    const out = [];
    const s = String(str);
    for (let i = 0; i < s.length; i++) {
        let c = s.charCodeAt(i);
        if (c < 128) out.push(c);
        else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63));
        else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
            const c2 = s.charCodeAt(++i);
            const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff);
            out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63));
        } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63));
    }
    return out;
}

function sha1Bytes(bytes) {
    const msg = bytes.slice();
    const bitLen = bytes.length * 8;
    msg.push(0x80);
    while (msg.length % 64 !== 56) msg.push(0);
    const hi = Math.floor(bitLen / 0x100000000);
    const lo = bitLen >>> 0;
    msg.push((hi >>> 24) & 255, (hi >>> 16) & 255, (hi >>> 8) & 255, hi & 255, (lo >>> 24) & 255, (lo >>> 16) & 255, (lo >>> 8) & 255, lo & 255);
    let h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
    const rol = (n, s) => ((n << s) | (n >>> (32 - s))) >>> 0;
    for (let off = 0; off < msg.length; off += 64) {
        const w = new Array(80);
        for (let i = 0; i < 16; i++) {
            w[i] = ((msg[off + i * 4] << 24) | (msg[off + i * 4 + 1] << 16) | (msg[off + i * 4 + 2] << 8) | msg[off + i * 4 + 3]) >>> 0;
        }
        for (let i = 16; i < 80; i++) w[i] = rol((w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]) >>> 0, 1);
        let a = h0, b = h1, c = h2, d = h3, e = h4;
        for (let i = 0; i < 80; i++) {
            let f, k;
            if (i < 20) { f = (b & c) | ((~b) & d); k = 0x5A827999; }
            else if (i < 40) { f = b ^ c ^ d; k = 0x6ED9EBA1; }
            else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
            else { f = b ^ c ^ d; k = 0xCA62C1D6; }
            const t = (rol(a, 5) + f + e + k + w[i]) >>> 0;
            e = d; d = c; c = rol(b, 30); b = a; a = t;
        }
        h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
    }
    const out = [];
    [h0, h1, h2, h3, h4].forEach(h => out.push((h >>> 24) & 255, (h >>> 16) & 255, (h >>> 8) & 255, h & 255));
    return out;
}

function sha1Hex(str) {
    return sha1Bytes(utf8Bytes(str)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function hmacSha1Hex(secret, msg) {
    let key = utf8Bytes(secret);
    if (key.length > 64) key = sha1Bytes(key);
    while (key.length < 64) key.push(0);
    const inner = sha1Bytes(key.map(b => b ^ 0x36).concat(utf8Bytes(msg)));
    return sha1Bytes(key.map(b => b ^ 0x5c).concat(inner)).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function calculateHmacSign(secretKey, sessionKey, operate, url, date) {
    const requestUri = url.replace(/^https?:\/\/[^/]+/i, '').split('?')[0] || '/';
    const plain = `SessionKey=${sessionKey}&Operate=${operate}&RequestURI=${requestUri}&Date=${date}`;
    return hmacSha1Hex(secretKey, plain);
}

function getGmtTime() {
    return new Date().toUTCString();
}

function randomId(len = 32) {
    const chars = '0123456789abcdef';
    let out = '';
    for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * 16)];
    return out;
}

function b64tohex(b64str) {
    const b64map = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const biRm = '0123456789abcdefghijklmnopqrstuvwxyz';
    let hexstr = '';
    let e = 0;
    let c = 0;
    for (let i = 0; i < b64str.length; i++) {
        const ch = b64str[i];
        if (ch === '=') continue;
        const v = b64map.indexOf(ch);
        if (v < 0) continue;
        if (e === 0) { e = 1; hexstr += biRm[v >> 2]; c = 3 & v; }
        else if (e === 1) { e = 2; hexstr += biRm[(c << 2) | (v >> 4)]; c = 15 & v; }
        else if (e === 2) { e = 3; hexstr += biRm[c]; hexstr += biRm[v >> 2]; c = 3 & v; }
        else { e = 0; hexstr += biRm[(c << 2) | (v >> 4)]; hexstr += biRm[15 & v]; }
    }
    if (e === 1) hexstr += biRm[c << 2];
    return hexstr;
}

function rsaEncode(publicKeyBody, text) {
    const encrypted = Crypt('rsa-enc-pkcs1', publicKeyBody, String(text));
    if (!encrypted) throw new Error('RSA 加密失败');
    return b64tohex(encrypted);
}

// ---- 通用小工具 ----
function getEnv(...keys) {
    for (let key of keys) {
        var value = $.isNode() ? process.env[key] || process.env[key.toUpperCase()] || process.env[key.toLowerCase()] || $.getdata(key) : $.getdata(key);
        if (value) return value;
    }
}

function mask(s) {
    const str = String(s || '');
    if (!str) return '';
    if (/^1[3-9]\d{9}$/.test(str)) return PHONE_MASK;
    return str.length > 7 ? `${str.slice(0, 3)}****${str.slice(-4)}` : `${str.slice(0, 1)}****`;
}

function randInt(min, max) {
    const lo = Math.ceil(Number(min) || 0);
    const hi = Math.floor(Number(max) || 0);
    if (hi <= lo) return lo;
    return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

function sanitizeLogText(text) {
    return String(text || '')
        .replace(/\b1[3-9]\d{9}\b/g, PHONE_MASK)
        .replace(/(sessionKey=)[0-9a-fA-F-]{16,}/g, '$1***');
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
    return text.length > maxLen ? `${text.slice(0, maxLen)}...` : text;
}

function formatBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n <= 0) return '';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    let value = n;
    let idx = 0;
    while (value >= 1024 && idx < units.length - 1) { value /= 1024; idx++; }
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
        if (Array.isArray(node)) { node.slice(0, 8).forEach((item, idx) => walk(item, pathParts.concat(String(idx)), depth + 1)); return; }
        if (typeof node !== 'object') return;
        for (const [key, value] of Object.entries(node)) {
            const pathText = pathParts.concat(key).join('.');
            if (value && typeof value === 'object') { walk(value, pathParts.concat(key), depth + 1); continue; }
            if (!rewardKeys.test(key) && !rewardKeys.test(pathText)) continue;
            const normalized = normalizeRewardValue(value, key);
            if (!normalized || normalized === 'true' || normalized === 'false') continue;
            const label = spaceKeys.test(key) ? '空间' : key;
            const text = `${label}=${normalized}`;
            if (!seen.has(text)) { seen.add(text); results.push(text); }
        }
    };
    walk(resp);
    return results;
}

function unescapeHtml(s) {
    return String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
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
    return extractRewardTexts(resp).join('，');
}

function taskTypeLabel(taskType) {
    const labels = { 1: '每日/常规', 2: '周期', 3: '成长', 4: '专项' };
    return labels[taskType] ? `taskType=${taskType}(${labels[taskType]})` : `taskType=${taskType}`;
}

function isForceTask(task) {
    const taskName = String(task.taskName || '');
    return FORCE_TASK_NAME_PATTERNS.some(pattern => taskName.includes(pattern));
}

function taskMaxDo(task) {
    const override = Number(TASK_MAX_DO_OVERRIDES[String(task.taskId || '')]);
    return Number.isFinite(override) && override > 0 ? override : MAX_DO_PER_TASK;
}

function pickRegex(text, patterns, name, required = true) {
    for (const re of patterns) {
        const m = re.exec(text);
        if (m && m[1]) return unescapeHtml(m[1]);
    }
    if (required) throw new Error(`登录页缺少字段：${name}`);
    return '';
}

function sanitizeHeaderValue(v) {
    return String(v || '').replace(/[\r\n]+/g, '').trim();
}

function validHeaderValue(v) {
    return !!v && /^[\x20-\x7e]+$/.test(v);
}

// 发送消息
async function sendMsg(message) {
    if (!message) return;
    try {
        if ($.isNode()) {
            let notify = null;
            try { notify = require('./sendNotify'); } catch (e) {}
            if (!notify) { try { notify = require('./utils/sendNotify'); } catch (e) {} }
            if (notify && typeof notify.sendNotify === 'function') await notify.sendNotify($.name, message);
            else $.log(`\n----- ${$.name} -----\n${message}`);
        } else {
            $.msg($.name, '', message);
        }
    } catch (e) {
        $.log(`\n----- ${$.name} -----\n${message}`);
    }
}

// 脚本执行入口
!(async () => {
    await main();
})()
    .catch((e) => $.Messages.push(e.message || e) && $.logErr(e))
    .finally(async () => {
        await sendMsg($.Messages.join('\n').trimStart().trimEnd());
        $.isNode() || $.done();
    });


function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; return "POST" === e && (s = this.post), new Promise(((e, r) => { s.call(this, t, ((t, s, a) => { t ? r(t) : e(s) })) })) } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null) { try { return JSON.stringify(t) } catch { return e } } getjson(t, e) { let s = e; if (this.getdata(t)) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise((e => { this.get({ url: t }, ((t, s, r) => e(r))) })) } runScript(t, e) { return new Promise((s => { let r = this.getdata("@chavy_boxjs_userCfgs.httpapi"); r = r ? r.replace(/\n/g, "").trim() : r; let a = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); a = a ? 1 * a : 20, a = e && e.timeout ? e.timeout : a; const [i, o] = r.split("@"), n = { url: `http://${o}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: a }, headers: { "X-Key": i, Accept: "*/*" }, timeout: a }; this.post(n, ((t, e, r) => s(r))) })).catch((t => this.logErr(t))) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e); if (!s && !r) return {}; { const r = s ? t : e; try { return JSON.parse(this.fs.readFileSync(r)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e), a = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, a) : r ? this.fs.writeFileSync(e, a) : this.fs.writeFileSync(t, a) } } lodash_get(t, e, s = void 0) { const r = e.replace(/\[(\d+)\]/g, ".$1").split("."); let a = t; for (const t of r) if (a = Object(a)[t], void 0 === a) return s; return a } lodash_set(t, e, s) { return Object(t) !== t || (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce(((t, s, r) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[r + 1]) >> 0 == +e[r + 1] ? [] : {}), t)[e[e.length - 1]] = s), t } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, r] = /^@(.*?)\.(.*?)$/.exec(t), a = s ? this.getval(s) : ""; if (a) try { const t = JSON.parse(a); e = t ? this.lodash_get(t, r, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, r, a] = /^@(.*?)\.(.*?)$/.exec(e), i = this.getval(r), o = r ? "null" === i ? null : i || "{}" : "{}"; try { const e = JSON.parse(o); this.lodash_set(e, a, t), s = this.setval(JSON.stringify(e), r) } catch (e) { const i = {}; this.lodash_set(i, a, t), s = this.setval(JSON.stringify(i), r) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar)) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", ((t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } })).then((t => { const { statusCode: r, statusCode: a, headers: i, rawBody: o } = t, n = s.decode(o, this.encoding); e(null, { status: r, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: r, response: a } = t; e(r, a, a && s.decode(a.rawBody, this.encoding)) })) } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let r = require("iconv-lite"); this.initGotEnv(t); const { url: a, ...i } = t; this.got[s](a, i).then((t => { const { statusCode: s, statusCode: a, headers: i, rawBody: o } = t, n = r.decode(o, this.encoding); e(null, { status: s, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: s, response: a } = t; e(s, a, a && r.decode(a.rawBody, this.encoding)) })) } } time(t, e = null) { const s = e ? new Date(e) : new Date; let r = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in r) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? r[e] : ("00" + r[e]).substr(("" + r[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let r = t[s]; null != r && "" !== r && ("object" == typeof r && (r = JSON.stringify(r)), e += `${s}=${r}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", r = "", a) { const i = t => { switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: return { url: t.url || t.openUrl || t["open-url"] }; case "Loon": return { openUrl: t.openUrl || t.url || t["open-url"], mediaUrl: t.mediaUrl || t["media-url"] }; case "Quantumult X": return { "open-url": t["open-url"] || t.url || t.openUrl, "media-url": t["media-url"] || t.mediaUrl, "update-pasteboard": t["update-pasteboard"] || t.updatePasteboard }; case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, r, i(a)); break; case "Quantumult X": $notify(e, s, r, i(a)); case "Node.js": }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), r && t.push(r), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, t.stack) } } wait(t) { return new Promise((e => setTimeout(e, t))) } done(t = {}) { const e = ((new Date).getTime() - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${e} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }

// ---------- Crypt: rsa-enc-pkcs1 (登录账密加密, 公钥由登录页下发) ----------

function Crypt(type, a, b, c) { function MD5(string) { function RotateLeft(lValue, iShiftBits) { return (lValue << iShiftBits) | (lValue >>> (32 - iShiftBits)); } function AddUnsigned(lX, lY) { var lX4, lY4, lX8, lY8, lResult; lX8 = (lX & 0x80000000); lY8 = (lY & 0x80000000); lX4 = (lX & 0x40000000); lY4 = (lY & 0x40000000); lResult = (lX & 0x3FFFFFFF) + (lY & 0x3FFFFFFF); if (lX4 & lY4) { return (lResult ^ 0x80000000 ^ lX8 ^ lY8); } if (lX4 | lY4) { if (lResult & 0x40000000) { return (lResult ^ 0xC0000000 ^ lX8 ^ lY8); } else { return (lResult ^ 0x40000000 ^ lX8 ^ lY8); } } else { return (lResult ^ lX8 ^ lY8); } } function F(x, y, z) { return (x & y) | ((~x) & z); } function G(x, y, z) { return (x & z) | (y & (~z)); } function H(x, y, z) { return (x ^ y ^ z); } function I(x, y, z) { return (y ^ (x | (~z))); } function FF(a, b, c, d, x, s, ac) { a = AddUnsigned(a, AddUnsigned(AddUnsigned(F(b, c, d), x), ac)); return AddUnsigned(RotateLeft(a, s), b); }; function GG(a, b, c, d, x, s, ac) { a = AddUnsigned(a, AddUnsigned(AddUnsigned(G(b, c, d), x), ac)); return AddUnsigned(RotateLeft(a, s), b); }; function HH(a, b, c, d, x, s, ac) { a = AddUnsigned(a, AddUnsigned(AddUnsigned(H(b, c, d), x), ac)); return AddUnsigned(RotateLeft(a, s), b); }; function II(a, b, c, d, x, s, ac) { a = AddUnsigned(a, AddUnsigned(AddUnsigned(I(b, c, d), x), ac)); return AddUnsigned(RotateLeft(a, s), b); }; function ConvertToWordArray(string) { var lWordCount; var lMessageLength = string.length; var lNumberOfWords_temp1 = lMessageLength + 8; var lNumberOfWords_temp2 = (lNumberOfWords_temp1 - (lNumberOfWords_temp1 % 64)) / 64; var lNumberOfWords = (lNumberOfWords_temp2 + 1) * 16; var lWordArray = Array(lNumberOfWords - 1); var lBytePosition = 0; var lByteCount = 0; while (lByteCount < lMessageLength) { lWordCount = (lByteCount - (lByteCount % 4)) / 4; lBytePosition = (lByteCount % 4) * 8; lWordArray[lWordCount] = (lWordArray[lWordCount] | (string.charCodeAt(lByteCount) << lBytePosition)); lByteCount++; } lWordCount = (lByteCount - (lByteCount % 4)) / 4; lBytePosition = (lByteCount % 4) * 8; lWordArray[lWordCount] = lWordArray[lWordCount] | (0x80 << lBytePosition); lWordArray[lNumberOfWords - 2] = lMessageLength << 3; lWordArray[lNumberOfWords - 1] = lMessageLength >>> 29; return lWordArray; }; function WordToHex(lValue) { var WordToHexValue = "", WordToHexValue_temp = "", lByte, lCount; for (lCount = 0; lCount <= 3; lCount++) { lByte = (lValue >>> (lCount * 8)) & 255; WordToHexValue_temp = "0" + lByte.toString(16); WordToHexValue = WordToHexValue + WordToHexValue_temp.substr(WordToHexValue_temp.length - 2, 2); } return WordToHexValue; }; function Utf8Encode(string) { string = string.replace(/\r\n/g, "\n"); var utftext = ""; for (var n = 0; n < string.length; n++) { var c = string.charCodeAt(n); if (c < 128) { utftext += String.fromCharCode(c); } else if ((c > 127) && (c < 2048)) { utftext += String.fromCharCode((c >> 6) | 192); utftext += String.fromCharCode((c & 63) | 128); } else { utftext += String.fromCharCode((c >> 12) | 224); utftext += String.fromCharCode(((c >> 6) & 63) | 128); utftext += String.fromCharCode((c & 63) | 128); } } return utftext; }; var x = Array(); var k, AA, BB, CC, DD, a, b, c, d; var S11 = 7, S12 = 12, S13 = 17, S14 = 22; var S21 = 5, S22 = 9, S23 = 14, S24 = 20; var S31 = 4, S32 = 11, S33 = 16, S34 = 23; var S41 = 6, S42 = 10, S43 = 15, S44 = 21; string = Utf8Encode(string); x = ConvertToWordArray(string); a = 0x67452301; b = 0xEFCDAB89; c = 0x98BADCFE; d = 0x10325476; for (k = 0; k < x.length; k += 16) { AA = a; BB = b; CC = c; DD = d; a = FF(a, b, c, d, x[k + 0], S11, 0xD76AA478); d = FF(d, a, b, c, x[k + 1], S12, 0xE8C7B756); c = FF(c, d, a, b, x[k + 2], S13, 0x242070DB); b = FF(b, c, d, a, x[k + 3], S14, 0xC1BDCEEE); a = FF(a, b, c, d, x[k + 4], S11, 0xF57C0FAF); d = FF(d, a, b, c, x[k + 5], S12, 0x4787C62A); c = FF(c, d, a, b, x[k + 6], S13, 0xA8304613); b = FF(b, c, d, a, x[k + 7], S14, 0xFD469501); a = FF(a, b, c, d, x[k + 8], S11, 0x698098D8); d = FF(d, a, b, c, x[k + 9], S12, 0x8B44F7AF); c = FF(c, d, a, b, x[k + 10], S13, 0xFFFF5BB1); b = FF(b, c, d, a, x[k + 11], S14, 0x895CD7BE); a = FF(a, b, c, d, x[k + 12], S11, 0x6B901122); d = FF(d, a, b, c, x[k + 13], S12, 0xFD987193); c = FF(c, d, a, b, x[k + 14], S13, 0xA679438E); b = FF(b, c, d, a, x[k + 15], S14, 0x49B40821); a = GG(a, b, c, d, x[k + 1], S21, 0xF61E2562); d = GG(d, a, b, c, x[k + 6], S22, 0xC040B340); c = GG(c, d, a, b, x[k + 11], S23, 0x265E5A51); b = GG(b, c, d, a, x[k + 0], S24, 0xE9B6C7AA); a = GG(a, b, c, d, x[k + 5], S21, 0xD62F105D); d = GG(d, a, b, c, x[k + 10], S22, 0x2441453); c = GG(c, d, a, b, x[k + 15], S23, 0xD8A1E681); b = GG(b, c, d, a, x[k + 4], S24, 0xE7D3FBC8); a = GG(a, b, c, d, x[k + 9], S21, 0x21E1CDE6); d = GG(d, a, b, c, x[k + 14], S22, 0xC33707D6); c = GG(c, d, a, b, x[k + 3], S23, 0xF4D50D87); b = GG(b, c, d, a, x[k + 8], S24, 0x455A14ED); a = GG(a, b, c, d, x[k + 13], S21, 0xA9E3E905); d = GG(d, a, b, c, x[k + 2], S22, 0xFCEFA3F8); c = GG(c, d, a, b, x[k + 7], S23, 0x676F02D9); b = GG(b, c, d, a, x[k + 12], S24, 0x8D2A4C8A); a = HH(a, b, c, d, x[k + 5], S31, 0xFFFA3942); d = HH(d, a, b, c, x[k + 8], S32, 0x8771F681); c = HH(c, d, a, b, x[k + 11], S33, 0x6D9D6122); b = HH(b, c, d, a, x[k + 14], S34, 0xFDE5380C); a = HH(a, b, c, d, x[k + 1], S31, 0xA4BEEA44); d = HH(d, a, b, c, x[k + 4], S32, 0x4BDECFA9); c = HH(c, d, a, b, x[k + 7], S33, 0xF6BB4B60); b = HH(b, c, d, a, x[k + 10], S34, 0xBEBFBC70); a = HH(a, b, c, d, x[k + 13], S31, 0x289B7EC6); d = HH(d, a, b, c, x[k + 0], S32, 0xEAA127FA); c = HH(c, d, a, b, x[k + 3], S33, 0xD4EF3085); b = HH(b, c, d, a, x[k + 6], S34, 0x4881D05); a = HH(a, b, c, d, x[k + 9], S31, 0xD9D4D039); d = HH(d, a, b, c, x[k + 12], S32, 0xE6DB99E5); c = HH(c, d, a, b, x[k + 15], S33, 0x1FA27CF8); b = HH(b, c, d, a, x[k + 2], S34, 0xC4AC5665); a = II(a, b, c, d, x[k + 0], S41, 0xF4292244); d = II(d, a, b, c, x[k + 7], S42, 0x432AFF97); c = II(c, d, a, b, x[k + 14], S43, 0xAB9423A7); b = II(b, c, d, a, x[k + 5], S44, 0xFC93A039); a = II(a, b, c, d, x[k + 12], S41, 0x655B59C3); d = II(d, a, b, c, x[k + 3], S42, 0x8F0CCC92); c = II(c, d, a, b, x[k + 10], S43, 0xFFEFF47D); b = II(b, c, d, a, x[k + 1], S44, 0x85845DD1); a = II(a, b, c, d, x[k + 8], S41, 0x6FA87E4F); d = II(d, a, b, c, x[k + 15], S42, 0xFE2CE6E0); c = II(c, d, a, b, x[k + 6], S43, 0xA3014314); b = II(b, c, d, a, x[k + 13], S44, 0x4E0811A1); a = II(a, b, c, d, x[k + 4], S41, 0xF7537E82); d = II(d, a, b, c, x[k + 11], S42, 0xBD3AF235); c = II(c, d, a, b, x[k + 2], S43, 0x2AD7D2BB); b = II(b, c, d, a, x[k + 9], S44, 0xEB86D391); a = AddUnsigned(a, AA); b = AddUnsigned(b, BB); c = AddUnsigned(c, CC); d = AddUnsigned(d, DD); } var temp = WordToHex(a) + WordToHex(b) + WordToHex(c) + WordToHex(d); return temp.toLowerCase(); } function _rsa(pem, string) { function Utf8Encode(str) { const out = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } return out; } function SHA256(msg) { const K = [ 0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2 ]; let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]; const rr = (x, n) => (x >>> n) | (x << (32 - n)); const data = msg.slice(); const bitLenHi = Math.floor(data.length / 536870912), bitLenLo = (data.length * 8) >>> 0; data.push(0x80); while (data.length % 64 !== 56) data.push(0); data.push((bitLenHi >>> 24) & 255, (bitLenHi >>> 16) & 255, (bitLenHi >>> 8) & 255, bitLenHi & 255); data.push((bitLenLo >>> 24) & 255, (bitLenLo >>> 16) & 255, (bitLenLo >>> 8) & 255, bitLenLo & 255); const w = new Array(64); for (let i = 0; i < data.length; i += 64) { for (let j = 0; j < 16; j++) { w[j] = ((data[i + j * 4] << 24) | (data[i + j * 4 + 1] << 16) | (data[i + j * 4 + 2] << 8) | data[i + j * 4 + 3]) >>> 0; } for (let j = 16; j < 64; j++) { const s0 = rr(w[j - 15], 7) ^ rr(w[j - 15], 18) ^ (w[j - 15] >>> 3); const s1 = rr(w[j - 2], 17) ^ rr(w[j - 2], 19) ^ (w[j - 2] >>> 10); w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0; } let [a, b, c, d, e, f, g, h] = H; for (let j = 0; j < 64; j++) { const S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25); const ch = (e & f) ^ (~e & g); const t1 = (h + S1 + ch + K[j] + w[j]) >>> 0; const S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22); const mj = (a & b) ^ (a & c) ^ (b & c); const t2 = (S0 + mj) >>> 0; h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0; } H = H.map((v, idx) => (v + [a, b, c, d, e, f, g, h][idx]) >>> 0); } const out = []; for (const v of H) out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); return out; } function BytesToBase64(bytes) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; let s = ''; for (let i = 0; i < bytes.length; i += 3) { const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2]; s += CHARS[b0 >> 2]; s += b1 === undefined ? CHARS[(b0 & 3) << 4] + '==' : b2 === undefined ? CHARS[((b0 & 3) << 4) | (b1 >> 4)] + CHARS[(b1 & 15) << 2] + '=' : CHARS[((b0 & 3) << 4) | (b1 >> 4)] + CHARS[((b1 & 15) << 2) | (b2 >> 6)] + CHARS[b2 & 63]; } return s; } function Base64ToBytes(b64) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const map = {}; for (let i = 0; i < 64; i++) map[CHARS[i]] = i; const bytes = []; let acc = 0, bits = 0; for (const c of b64.replace(/[^A-Za-z0-9+/]/g, '')) { acc = (acc << 6) | map[c]; bits += 6; if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); } } return bytes; } function BytesToBigInt(bytes) { let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b); return n; } function BigIntToBytes(n, len) { const out = new Array(len).fill(0); for (let i = len - 1; i >= 0 && n > 0n; i--) { out[i] = Number(n & 0xffn); n >>= 8n; } return out; } function ModPow(base, exp, mod) { let r = 1n; base %= mod; while (exp > 0n) { if (exp & 1n) r = (r * base) % mod; base = (base * base) % mod; exp >>= 1n; } return r; } function DerRead(buf, off) { const tag = buf[off++]; let len = buf[off++]; if (len & 0x80) { const n = len & 0x7f; len = 0; for (let i = 0; i < n; i++) len = len * 256 + buf[off + i]; off += n; } return { tag, start: off, len }; } function DerChildren(buf, start, end) { const list = []; let off = start; while (off < end) { const t = DerRead(buf, off); list.push(t); off = t.start + t.len; } return list; } if (!_rsa._k || _rsa._kp !== pem) { try { const der = Base64ToBytes(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')); let seqs = DerChildren(der, DerRead(der, 0).start, der.length); const inner = seqs.find(s => s.tag === 0x04); if (inner) { const seq2 = DerRead(der, inner.start); seqs = DerChildren(der, seq2.start, seq2.start + seq2.len); } const ints = seqs.filter(s => s.tag === 0x02); const n = BytesToBigInt(der.slice(ints[1].start, ints[1].start + ints[1].len)); const d = BytesToBigInt(der.slice(ints[3].start, ints[3].start + ints[3].len)); _rsa._k = { n, d, k: (n.toString(16).length + 1) >> 1 }; _rsa._kp = pem; } catch (e) { $.logErr('❌ [签名] 私钥解析失败: ' + (e.message || e)); return null; } } const key = _rsa._k; try { const digestInfo = [0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00, 0x04, 0x20, ...SHA256(Utf8Encode(string))]; const padded = [0x00, 0x01, ...new Array(key.k - digestInfo.length - 3).fill(0xff), 0x00, ...digestInfo]; const sig = ModPow(BytesToBigInt(padded), key.d, key.n); return BytesToBase64(BigIntToBytes(sig, key.k)).replace(/\//g, '_').replace(/\+/g, '-'); } catch (e) { $.logErr('❌ [签名] 签名异常: ' + (e.message || e)); return null; } } function _rsaenc(b64Pub, string) { function Utf8Encode(str) { const out = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } return out; } function BytesToBase64(bytes) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; let s = ''; for (let i = 0; i < bytes.length; i += 3) { const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2]; s += CHARS[b0 >> 2]; s += b1 === undefined ? CHARS[(b0 & 3) << 4] + '==' : b2 === undefined ? CHARS[((b0 & 3) << 4) | (b1 >> 4)] + CHARS[(b1 & 15) << 2] + '=' : CHARS[((b0 & 3) << 4) | (b1 >> 4)] + CHARS[((b1 & 15) << 2) | (b2 >> 6)] + CHARS[b2 & 63]; } return s; } function Base64ToBytes(b64) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const map = {}; for (let i = 0; i < 64; i++) map[CHARS[i]] = i; const bytes = []; let acc = 0, bits = 0; for (const c of String(b64).replace(/[^A-Za-z0-9+/]/g, '')) { acc = (acc << 6) | map[c]; bits += 6; if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); } } return bytes; } function BytesToBigInt(bytes) { let n = 0n; for (const b of bytes) n = (n << 8n) | BigInt(b); return n; } function BigIntToBytes(n, len) { const out = new Array(len).fill(0); for (let i = len - 1; i >= 0 && n > 0n; i--) { out[i] = Number(n & 0xffn); n >>= 8n; } return out; } function ModPow(base, exp, mod) { let r = 1n; base %= mod; while (exp > 0n) { if (exp & 1n) r = (r * base) % mod; base = (base * base) % mod; exp >>= 1n; } return r; } function DerRead(buf, off) { const tag = buf[off++]; let len = buf[off++]; if (len & 0x80) { const n = len & 0x7f; len = 0; for (let i = 0; i < n; i++) len = len * 256 + buf[off + i]; off += n; } return { tag, start: off, len }; } function DerChildren(buf, start, end) { const list = []; let off = start; while (off < end) { const t = DerRead(buf, off); list.push(t); off = t.start + t.len; } return list; } if (!_rsaenc._k || _rsaenc._kp !== b64Pub) { try { let der = Base64ToBytes(String(b64Pub).replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')); if (der.length > 5 && der.slice(0, 5).map(b => String.fromCharCode(b)).join('') === '-----') { der = Base64ToBytes(der.map(b => String.fromCharCode(b)).join('').replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')); } const outer = DerRead(der, 0); const bitStr = DerChildren(der, outer.start, outer.start + outer.len).find(s => s.tag === 0x03); let ints; if (bitStr) { const seq = DerRead(der, bitStr.start + 1); ints = DerChildren(der, seq.start, seq.start + seq.len).filter(s => s.tag === 0x02); } else { ints = DerChildren(der, outer.start, outer.start + outer.len).filter(s => s.tag === 0x02); if (ints.length < 2) throw new Error('公钥解析失败(支持 SPKI/PKCS#1)'); } const n = BytesToBigInt(der.slice(ints[0].start, ints[0].start + ints[0].len)); const e = BytesToBigInt(der.slice(ints[1].start, ints[1].start + ints[1].len)); _rsaenc._k = { n, e, k: (n.toString(16).length + 1) >> 1 }; _rsaenc._kp = b64Pub; } catch (err) { $.logErr('❌ [加密] 公钥解析失败: ' + (err.message || err)); return null; } } const key = _rsaenc._k; try { const msg = Utf8Encode(string); const psLen = key.k - msg.length - 3; if (psLen < 8) { $.logErr('❌ [加密] 明文超出 RSA 长度上限'); return null; } const ps = new Array(psLen); for (let i = 0; i < psLen; i++) ps[i] = 1 + Math.floor(Math.random() * 255); const padded = [0x00, 0x02, ...ps, 0x00, ...msg]; return BytesToBase64(BigIntToBytes(ModPow(BytesToBigInt(padded), key.e, key.n), key.k)); } catch (err) { $.logErr('❌ [加密] RSA 加密异常: ' + (err.message || err)); return null; } } function _hmac(b64Key, msg) { function Utf8Encode(str) { const out = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } return out; } function SHA256(msg) { const K = [ 0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2 ]; let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]; const rr = (x, n) => (x >>> n) | (x << (32 - n)); const data = msg.slice(); const bitLenHi = Math.floor(data.length / 536870912), bitLenLo = (data.length * 8) >>> 0; data.push(0x80); while (data.length % 64 !== 56) data.push(0); data.push((bitLenHi >>> 24) & 255, (bitLenHi >>> 16) & 255, (bitLenHi >>> 8) & 255, bitLenHi & 255); data.push((bitLenLo >>> 24) & 255, (bitLenLo >>> 16) & 255, (bitLenLo >>> 8) & 255, bitLenLo & 255); const w = new Array(64); for (let i = 0; i < data.length; i += 64) { for (let j = 0; j < 16; j++) { w[j] = ((data[i + j * 4] << 24) | (data[i + j * 4 + 1] << 16) | (data[i + j * 4 + 2] << 8) | data[i + j * 4 + 3]) >>> 0; } for (let j = 16; j < 64; j++) { const s0 = rr(w[j - 15], 7) ^ rr(w[j - 15], 18) ^ (w[j - 15] >>> 3); const s1 = rr(w[j - 2], 17) ^ rr(w[j - 2], 19) ^ (w[j - 2] >>> 10); w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0; } let [a, b, c, d, e, f, g, h] = H; for (let j = 0; j < 64; j++) { const S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25); const ch = (e & f) ^ (~e & g); const t1 = (h + S1 + ch + K[j] + w[j]) >>> 0; const S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22); const mj = (a & b) ^ (a & c) ^ (b & c); const t2 = (S0 + mj) >>> 0; h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0; } H = H.map((v, idx) => (v + [a, b, c, d, e, f, g, h][idx]) >>> 0); } const out = []; for (const v of H) out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); return out; } function Base64ToBytes(b64) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const map = {}; for (let i = 0; i < 64; i++) map[CHARS[i]] = i; const bytes = []; let acc = 0, bits = 0; for (const c of b64.replace(/[^A-Za-z0-9+/]/g, '')) { acc = (acc << 6) | map[c]; bits += 6; if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); } } return bytes; } let key = Utf8Encode(b64Key); if (key.length > 64) key = SHA256(key); while (key.length < 64) key.push(0); const inner = SHA256(key.map(b => b ^ 0x36).concat(Utf8Encode(msg))); const outer = SHA256(key.map(b => b ^ 0x5c).concat(inner)); return outer.map(b => b.toString(16).padStart(2, '0')).join(''); } function _aes(plain, keyStr, ivStr, ecb, ivp) { function Utf8Encode(str) { const out = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } return out; } function BytesToBase64(bytes) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; let s = ''; for (let i = 0; i < bytes.length; i += 3) { const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2]; s += CHARS[b0 >> 2]; s += b1 === undefined ? CHARS[(b0 & 3) << 4] + '==' : b2 === undefined ? CHARS[((b0 & 3) << 4) | (b1 >> 4)] + CHARS[(b1 & 15) << 2] + '=' : CHARS[((b0 & 3) << 4) | (b1 >> 4)] + CHARS[((b1 & 15) << 2) | (b2 >> 6)] + CHARS[b2 & 63]; } return s; } const SBOX = (function () { function gmul(a, b) { let p = 0; for (let i = 0; i < 8; i++) { if ((b >> i) & 1) p ^= a; a = ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff; } return p; } const sbox = new Array(256); for (let x = 0; x < 256; x++) { let inv = 0; if (x !== 0) { inv = 1; while (gmul(inv, x) !== 1) inv++; } const r = (v, n) => ((v << n) | (v >> (8 - n))) & 0xff; sbox[x] = (inv ^ r(inv, 1) ^ r(inv, 2) ^ r(inv, 3) ^ r(inv, 4) ^ 0x63) & 0xff; } return sbox; })(); function expandKey(key) { const RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36]; const Nk = key.length >> 2, Nr = Nk + 6, tw = 4 * (Nr + 1); const w = []; for (let i = 0; i < Nk; i++) w.push([key[4 * i], key[4 * i + 1], key[4 * i + 2], key[4 * i + 3]]); for (let i = Nk; i < tw; i++) { let t = w[i - 1].slice(); if (i % Nk === 0) { t = [t[1], t[2], t[3], t[0]].map(b => SBOX[b]); t[0] ^= RCON[i / Nk - 1]; } else if (Nk > 6 && i % Nk === 4) t = t.map(b => SBOX[b]); w.push([w[i - Nk][0] ^ t[0], w[i - Nk][1] ^ t[1], w[i - Nk][2] ^ t[2], w[i - Nk][3] ^ t[3]]); } const rk = []; for (let round = 0; round <= Nr; round++) { const blk = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) blk[4 * c + r] = w[4 * round + c][r]; rk.push(blk); } return { rk: rk, Nr: Nr }; } function encryptBlock(input, rk, Nr) { let s = input.slice(); const addRK = (round) => { for (let i = 0; i < 16; i++) s[i] ^= rk[round][i]; }; const xtime = (a) => ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff; addRK(0); for (let round = 1; round <= Nr; round++) { for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]]; const t = s.slice(); for (let r = 1; r < 4; r++) for (let c = 0; c < 4; c++) t[4 * c + r] = s[4 * ((c + r) % 4) + r]; s = t; if (round < Nr) { for (let c = 0; c < 4; c++) { const a0 = s[4 * c], a1 = s[4 * c + 1], a2 = s[4 * c + 2], a3 = s[4 * c + 3]; s[4 * c] = xtime(a0) ^ (xtime(a1) ^ a1) ^ a2 ^ a3; s[4 * c + 1] = a0 ^ xtime(a1) ^ (xtime(a2) ^ a2) ^ a3; s[4 * c + 2] = a0 ^ a1 ^ xtime(a2) ^ (xtime(a3) ^ a3); s[4 * c + 3] = (xtime(a0) ^ a0) ^ a1 ^ a2 ^ xtime(a3); } } addRK(round); } return s; } const data = Utf8Encode(plain); const padLen = 16 - (data.length % 16); for (let i = 0; i < padLen; i++) data.push(padLen); const ks = expandKey(Utf8Encode(keyStr)); let prev = ecb ? null : Utf8Encode(ivStr).slice(0, 16); const out = ivp ? prev.slice() : []; for (let off = 0; off < data.length; off += 16) { const blk = new Array(16); for (let i = 0; i < 16; i++) blk[i] = data[off + i] ^ (ecb ? 0 : prev[i]); prev = encryptBlock(blk, ks.rk, ks.Nr); out.push(...prev); } return BytesToBase64(out); } function _aesdec(cipher, keyStr, ecb, hexIn) { function Base64ToBytes(b64) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const map = {}; for (let i = 0; i < 64; i++) map[CHARS[i]] = i; const bytes = []; let acc = 0, bits = 0; for (const c of String(b64).replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '')) { acc = (acc << 6) | map[c]; bits += 6; if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); } } return bytes; } function HexToBytes(h) { const s = String(h).replace(/[^0-9a-fA-F]/g, ''); const bytes = []; for (let i = 0; i + 1 < s.length; i += 2) bytes.push(parseInt(s.substr(i, 2), 16)); if (s.length % 2) bytes.push(parseInt(s.slice(-1), 16)); return bytes; } function BytesToUtf8(bytes) { let s = ''; for (let i = 0; i < bytes.length;) { const b = bytes[i]; if (b < 128) { s += String.fromCharCode(b); i += 1; } else if (b >= 240 && i + 3 < bytes.length) { const cp = ((b & 7) << 18) | ((bytes[i + 1] & 63) << 12) | ((bytes[i + 2] & 63) << 6) | (bytes[i + 3] & 63); const v = cp - 0x10000; s += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff)); i += 4; } else if (b >= 224 && i + 2 < bytes.length) { s += String.fromCharCode(((b & 15) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63)); i += 3; } else if (b >= 192 && i + 1 < bytes.length) { s += String.fromCharCode(((b & 31) << 6) | (bytes[i + 1] & 63)); i += 2; } else { s += String.fromCharCode(b); i += 1; } } return s; } const SBOX = (function () { function gmul(a, b) { let p = 0; for (let i = 0; i < 8; i++) { if ((b >> i) & 1) p ^= a; a = ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff; } return p; } const sbox = new Array(256); for (let x = 0; x < 256; x++) { let inv = 0; if (x !== 0) { inv = 1; while (gmul(inv, x) !== 1) inv++; } const r = (v, n) => ((v << n) | (v >> (8 - n))) & 0xff; sbox[x] = (inv ^ r(inv, 1) ^ r(inv, 2) ^ r(inv, 3) ^ r(inv, 4) ^ 0x63) & 0xff; } return sbox; })(); const INV_SBOX = (function () { const inv = new Array(256); for (let i = 0; i < 256; i++) inv[SBOX[i]] = i; return inv; })(); function expandKey(key) { const RCON = [0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80, 0x1b, 0x36]; const Nk = key.length >> 2, Nr = Nk + 6, tw = 4 * (Nr + 1); const w = []; for (let i = 0; i < Nk; i++) w.push([key[4 * i], key[4 * i + 1], key[4 * i + 2], key[4 * i + 3]]); for (let i = Nk; i < tw; i++) { let t = w[i - 1].slice(); if (i % Nk === 0) { t = [t[1], t[2], t[3], t[0]].map(b => SBOX[b]); t[0] ^= RCON[i / Nk - 1]; } else if (Nk > 6 && i % Nk === 4) t = t.map(b => SBOX[b]); w.push([w[i - Nk][0] ^ t[0], w[i - Nk][1] ^ t[1], w[i - Nk][2] ^ t[2], w[i - Nk][3] ^ t[3]]); } const rk = []; for (let round = 0; round <= Nr; round++) { const blk = new Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) blk[4 * c + r] = w[4 * round + c][r]; rk.push(blk); } return { rk: rk, Nr: Nr }; } function decryptBlock(input, rk, Nr) { let s = input.slice(); const addRK = (round) => { for (let i = 0; i < 16; i++) s[i] ^= rk[round][i]; }; const xtime = (a) => ((a << 1) ^ ((a & 0x80) ? 0x1b : 0)) & 0xff; const mul = (a, b) => { let p = 0; for (let i = 0; i < 8; i++) { if ((b >> i) & 1) p ^= a; a = xtime(a); } return p; }; const irows = () => { const t = s.slice(); for (let r = 1; r < 4; r++) for (let c = 0; c < 4; c++) t[4 * c + r] = s[4 * (((c - r) % 4 + 4) % 4) + r]; s = t; }; addRK(Nr); for (let round = Nr - 1; round >= 1; round--) { irows(); for (let i = 0; i < 16; i++) s[i] = INV_SBOX[s[i]]; addRK(round); for (let c = 0; c < 4; c++) { const a0 = s[4 * c], a1 = s[4 * c + 1], a2 = s[4 * c + 2], a3 = s[4 * c + 3]; s[4 * c] = mul(a0, 14) ^ mul(a1, 11) ^ mul(a2, 13) ^ mul(a3, 9); s[4 * c + 1] = mul(a0, 9) ^ mul(a1, 14) ^ mul(a2, 11) ^ mul(a3, 13); s[4 * c + 2] = mul(a0, 13) ^ mul(a1, 9) ^ mul(a2, 14) ^ mul(a3, 11); s[4 * c + 3] = mul(a0, 11) ^ mul(a1, 13) ^ mul(a2, 9) ^ mul(a3, 14); } } irows(); for (let i = 0; i < 16; i++) s[i] = INV_SBOX[s[i]]; addRK(0); return s; } const raw = hexIn ? HexToBytes(cipher) : Base64ToBytes(cipher); if (!raw.length || raw.length % 16) return ''; const ks = expandKey(function Utf8Encode(str) { const out = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } return out; }(keyStr)); let prev = null, start = 0; if (!ecb) { prev = raw.slice(0, 16); start = 16; } const out = []; for (let off = start; off < raw.length; off += 16) { const blk = raw.slice(off, off + 16); const dec = decryptBlock(blk, ks.rk, ks.Nr); const plainBlk = ecb ? dec : dec.map((b, i) => b ^ prev[i]); out.push(...plainBlk); if (!ecb) prev = blk; } const padLen = out[out.length - 1]; if (padLen >= 1 && padLen <= 16 && out.length >= padLen) { let ok = true; for (let i = 0; i < padLen; i++) if (out[out.length - 1 - i] !== padLen) ok = false; if (ok) out.length -= padLen; } return BytesToUtf8(out); } function _sha256hex(string) { function Utf8Encode(str) { const out = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } return out; } function SHA256(msg) { const K = [ 0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2 ]; let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]; const rr = (x, n) => (x >>> n) | (x << (32 - n)); const data = msg.slice(); const bitLenHi = Math.floor(data.length / 536870912), bitLenLo = (data.length * 8) >>> 0; data.push(0x80); while (data.length % 64 !== 56) data.push(0); data.push((bitLenHi >>> 24) & 255, (bitLenHi >>> 16) & 255, (bitLenHi >>> 8) & 255, bitLenHi & 255); data.push((bitLenLo >>> 24) & 255, (bitLenLo >>> 16) & 255, (bitLenLo >>> 8) & 255, bitLenLo & 255); const w = new Array(64); for (let i = 0; i < data.length; i += 64) { for (let j = 0; j < 16; j++) { w[j] = ((data[i + j * 4] << 24) | (data[i + j * 4 + 1] << 16) | (data[i + j * 4 + 2] << 8) | data[i + j * 4 + 3]) >>> 0; } for (let j = 16; j < 64; j++) { const s0 = rr(w[j - 15], 7) ^ rr(w[j - 15], 18) ^ (w[j - 15] >>> 3); const s1 = rr(w[j - 2], 17) ^ rr(w[j - 2], 19) ^ (w[j - 2] >>> 10); w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0; } let [a, b, c, d, e, f, g, h] = H; for (let j = 0; j < 64; j++) { const S1 = rr(e, 6) ^ rr(e, 11) ^ rr(e, 25); const ch = (e & f) ^ (~e & g); const t1 = (h + S1 + ch + K[j] + w[j]) >>> 0; const S0 = rr(a, 2) ^ rr(a, 13) ^ rr(a, 22); const mj = (a & b) ^ (a & c) ^ (b & c); const t2 = (S0 + mj) >>> 0; h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0; } H = H.map((v, idx) => (v + [a, b, c, d, e, f, g, h][idx]) >>> 0); } const out = []; for (const v of H) out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); return out; } function Base64ToBytes(b64) { const CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const map = {}; for (let i = 0; i < 64; i++) map[CHARS[i]] = i; const bytes = []; let acc = 0, bits = 0; for (const c of b64.replace(/[^A-Za-z0-9+/]/g, '')) { acc = (acc << 6) | map[c]; bits += 6; if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); } } return bytes; } return SHA256(Utf8Encode(string)).map(b => b.toString(16).padStart(2, '0')).join(''); } function _b64(str) { const B = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const u = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) u.push(c); else if (c < 2048) u.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); u.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else u.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } let out = ''; for (let i = 0; i < u.length; i += 3) { const b0 = u[i], b1 = u[i + 1], b2 = u[i + 2]; out += B[b0 >> 2]; out += b1 === undefined ? B[(b0 & 3) << 4] + '==' : b2 === undefined ? B[((b0 & 3) << 4) | (b1 >> 4)] + B[(b1 & 15) << 2] + '=' : B[((b0 & 3) << 4) | (b1 >> 4)] + B[((b1 & 15) << 2) | (b2 >> 6)] + B[b2 & 63]; } return out; } function _b64d(b64) { const CH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; const map = {}; for (let i = 0; i < 64; i++) map[CH[i]] = i; const bytes = []; let acc = 0, bits = 0; for (const c of String(b64).replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '')) { acc = (acc << 6) | map[c]; bits += 6; if (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 255); } } let s = ''; for (let i = 0; i < bytes.length;) { const b = bytes[i]; if (b < 128) { s += String.fromCharCode(b); i += 1; } else if (b >= 240 && i + 3 < bytes.length) { const cp = ((b & 7) << 18) | ((bytes[i + 1] & 63) << 12) | ((bytes[i + 2] & 63) << 6) | (bytes[i + 3] & 63); const v = cp - 0x10000; s += String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff)); i += 4; } else if (b >= 224 && i + 2 < bytes.length) { s += String.fromCharCode(((b & 15) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63)); i += 3; } else if (b >= 192 && i + 1 < bytes.length) { s += String.fromCharCode(((b & 31) << 6) | (bytes[i + 1] & 63)); i += 2; } else { s += String.fromCharCode(b); i += 1; } } return s; }function _des(data, keyStr) { const IP = [58,50,42,34,26,18,10,2,60,52,44,36,28,20,12,4,62,54,46,38,30,22,14,6,64,56,48,40,32,24,16,8,57,49,41,33,25,17,9,1,59,51,43,35,27,19,11,3,61,53,45,37,29,21,13,5,63,55,47,39,31,23,15,7]; const FP = [40,8,48,16,56,24,64,32,39,7,47,15,55,23,63,31,38,6,46,14,54,22,62,30,37,5,45,13,53,21,61,29,36,4,44,12,52,20,60,28,35,3,43,11,51,19,59,27,34,2,42,10,50,18,58,26,33,1,41,9,49,17,57,25]; const PC1 = [57,49,41,33,25,17,9,1,58,50,42,34,26,18,10,2,59,51,43,35,27,19,11,3,60,52,44,36,63,55,47,39,31,23,15,7,62,54,46,38,30,22,14,6,61,53,45,37,29,21,13,5,28,20,12,4]; const PC2 = [14,17,11,24,1,5,3,28,15,6,21,10,23,19,12,4,26,8,16,7,27,20,13,2,41,52,31,37,47,55,30,40,51,45,33,48,44,49,39,56,34,53,46,42,50,36,29,32]; const EX = [32,1,2,3,4,5,4,5,6,7,8,9,8,9,10,11,12,13,12,13,14,15,16,17,16,17,18,19,20,21,20,21,22,23,24,25,24,25,26,27,28,29,28,29,30,31,32,1]; const PP = [16,7,20,21,29,12,28,17,1,15,23,26,5,18,31,10,2,8,24,14,32,27,3,9,19,13,30,6,22,11,4,25]; const SB = [14,4,13,1,2,15,11,8,3,10,6,12,5,9,0,7,0,15,7,4,14,2,13,1,10,6,12,11,9,5,3,8,4,1,14,8,13,6,2,11,15,12,9,7,3,10,5,0,15,12,8,2,4,9,1,7,5,11,3,14,10,0,6,13,15,1,8,14,6,11,3,4,9,7,2,13,12,0,5,10,3,13,4,7,15,2,8,14,12,0,1,10,6,9,11,5,0,14,7,11,10,4,13,1,5,8,12,6,9,3,2,15,13,8,10,1,3,15,4,2,11,6,7,12,0,5,14,9,10,0,9,14,6,3,15,5,1,13,12,7,11,4,2,8,13,7,0,9,3,4,6,10,2,8,5,14,12,11,15,1,13,6,4,9,8,15,3,0,11,1,2,12,5,10,14,7,1,10,13,0,6,9,8,7,4,15,14,3,11,5,2,12,7,13,14,3,0,6,9,10,1,2,8,5,11,12,4,15,13,8,11,5,6,15,0,3,4,7,2,12,1,10,14,9,10,6,9,0,12,11,7,13,15,1,3,14,5,2,8,4,3,15,0,6,10,1,13,8,9,4,5,11,12,7,2,14,2,12,4,1,7,10,11,6,8,5,3,15,13,0,14,9,14,11,2,12,4,7,13,1,5,0,15,10,3,9,8,6,4,2,1,11,10,13,7,8,15,9,12,5,6,3,0,14,11,8,12,7,1,14,2,13,6,15,0,9,10,4,5,3,12,1,10,15,9,2,6,8,0,13,3,4,14,7,5,11,10,15,4,2,7,12,9,5,6,1,13,14,0,11,3,8,9,14,15,5,2,8,12,3,7,0,4,10,1,13,11,6,4,3,2,12,9,5,15,10,11,14,1,7,6,0,8,13,4,11,2,14,15,0,8,13,3,12,9,7,5,10,6,1,13,0,11,7,4,9,1,10,14,3,5,12,2,15,8,6,1,4,11,13,12,3,7,14,10,15,6,8,0,5,9,2,6,11,13,8,1,4,10,7,9,5,0,15,14,2,3,12,13,2,8,4,6,15,11,1,10,9,3,14,5,0,12,7,1,15,13,8,10,3,7,4,12,5,6,11,0,14,9,2,7,11,4,1,9,12,14,2,0,6,10,13,15,3,5,8,2,1,14,7,4,10,8,13,15,12,9,0,3,5,6,11]; const SH = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1]; function permute(bits, table) { const out = []; for (let i = 0; i < table.length; i++) out.push(bits[table[i] - 1]); return out; } function toBits(bytes) { const bits = []; for (let i = 0; i < bytes.length; i++) { for (let j = 7; j >= 0; j--) bits.push((bytes[i] >> j) & 1); } return bits; } function fromBits(bits) { const out = []; for (let i = 0; i < bits.length; i += 8) { let v = 0; for (let b = 0; b < 8; b++) v = (v << 1) | bits[i + b]; out.push(v); } return out; } function utf8(str) { const out = []; for (let i = 0; i < str.length; i++) { let c = str.charCodeAt(i); if (c < 128) out.push(c); else if (c < 2048) out.push(192 | (c >> 6), 128 | (c & 63)); else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) { const c2 = str.charCodeAt(++i); const cp = 0x10000 + ((c & 0x3ff) << 10) + (c2 & 0x3ff); out.push(240 | (cp >> 18), 128 | ((cp >> 12) & 63), 128 | ((cp >> 6) & 63), 128 | (cp & 63)); } else out.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63)); } return out; } function toBase64(bytes) { const CH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; let s = ''; for (let i = 0; i < bytes.length; i += 3) { const b0 = bytes[i], b1 = bytes[i + 1], b2 = bytes[i + 2]; s += CH[b0 >> 2]; s += b1 === undefined ? CH[(b0 & 3) << 4] + '==' : b2 === undefined ? CH[((b0 & 3) << 4) | (b1 >> 4)] + CH[(b1 & 15) << 2] + '=' : CH[((b0 & 3) << 4) | (b1 >> 4)] + CH[((b1 & 15) << 2) | (b2 >> 6)] + CH[b2 & 63]; } return s; } function subkeys(keyBytes) { const pc = permute(toBits(keyBytes), PC1); const C = pc.slice(0, 28); const D = pc.slice(28, 56); const keys = []; for (let r = 0; r < 16; r++) { for (let s = 0; s < SH[r]; s++) { C.push(C.shift()); D.push(D.shift()); } keys.push(permute(C.concat(D), PC2)); } return keys; } function encryptBlock(bytes8, keys) { const bits = permute(toBits(bytes8), IP); let L = bits.slice(0, 32); let R = bits.slice(32, 64); for (let r = 0; r < 16; r++) { const x = permute(R, EX).map((b, i) => b ^ keys[r][i]); const sres = []; for (let i = 0; i < 8; i++) { const e6 = x.slice(i * 6, i * 6 + 6); const row = (e6[0] << 1) | e6[5]; const col = (e6[1] << 3) | (e6[2] << 2) | (e6[3] << 1) | e6[4]; const v = SB[i * 64 + row * 16 + col]; for (let b = 3; b >= 0; b--) sres.push((v >> b) & 1); } const f = permute(sres, PP); const next = L.map((b, i) => b ^ f[i]); L = R; R = next; } return fromBits(permute(R.concat(L), FP)); } const keys = subkeys(utf8(String(keyStr)).slice(0, 8)); const bytes = utf8(String(data)); const pad = 8 - (bytes.length % 8); for (let i = 0; i < pad; i++) bytes.push(pad); const ct = []; for (let i = 0; i < bytes.length; i += 8) ct.push.apply(ct, encryptBlock(bytes.slice(i, i + 8), keys)); return toBase64(ct); } switch (type) { case 'sha256': return _sha256hex(a); case 'md5': return MD5(a); case 'rsa-sha256': return _rsa(a, b); case 'rsa-enc-pkcs1': return _rsaenc(a, b); case 'hmac-sha256': return _hmac(a, b); case 'aes-cbc': return _aes(a, b, c); case 'aes-ecb': return _aes(a, b, null, true); case 'aes-cbc-ivp': return _aes(a, b, c, false, 2); case 'aes-cbc-dec': return _aesdec(a, b, false); case 'aes-ecb-dec': return _aesdec(a, b, true); case 'aes-ecb-dec-hex': return _aesdec(a, b, true, true); case 'base64-encode': return _b64(String(a)); case 'base64-decode': return _b64d(a); case 'des-ecb': return _des(a, b); default: return null; } }
