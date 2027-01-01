/**
 * 脚本名称：泉水签到 - 签到
 * 活动规则：每日签到获得积分奖励
 * 脚本说明：支持多账号，支持 NE / Node.js 环境。签到前先取 sign-pre 滑块图并本地识别缺口，再提交 do-sign2
 * 环境变量：QUANSHUI_TOKEN、quanshui_debug
 * 更新时间：2027-01-01 适配 do-sign2 滑块验证签到

------------------ Surge 配置 ------------------

[MITM]
hostname = java-uapi.quanzhan888.com

[Script]
泉水签到获取Token = type=http-request,pattern=^https?:\/\/java-uapi\.quanzhan888\.com\/u\/user-center\/index,requires-body=1,max-size=0,binary-body-mode=0,timeout=30,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/quanshui_sign.js,script-update-interval=0

泉水签到 = type=cron,cronexp="0 8 * * *",timeout=60,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/quanshui_sign.js,script-update-interval=0

------------------- Loon 配置 -------------------

[MITM]
hostname = java-uapi.quanzhan888.com

[Script]
http-request ^https?:\/\/java-uapi\.quanzhan888\.com\/u\/user-center\/index tag=泉水签到获取Token,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/quanshui_sign.js,requires-body=1

cron "0 8 * * *" script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/quanshui_sign.js,tag=泉水签到,enable=true

--------------- Quantumult X 配置 ---------------

[MITM]
hostname = java-uapi.quanzhan888.com

[rewrite_local]
^https?:\/\/java-uapi\.quanzhan888\.com\/u\/user-center\/index url script-request-header https://raw.githubusercontent.com/jy0703/scripts/main/scripts/quanshui_sign.js

[task_local]
0 8 * * * https://raw.githubusercontent.com/jy0703/scripts/main/scripts/quanshui_sign.js, tag=泉水签到, img-url=https://raw.githubusercontent.com/jy0703/scripts/main/icons/quanshui.png, enabled=true

------------------ Stash 配置 ------------------

cron:
  script:
    - name: 泉水签到
      cron: '0 8 * * *'
      timeout: 10

http:
  mitm:
    - "java-uapi.quanzhan888.com"
  script:
    - match: ^https?:\/\/java-uapi\.quanzhan888\.com\/u\/user-center\/index
      name: 泉水签到获取Token
      type: request
      require-body: true

script-providers:
  泉水签到:
    url: https://raw.githubusercontent.com/jy0703/scripts/main/scripts/quanshui_sign.js
    interval: 86400

 */

const $ = new Env('泉水签到');
$.is_debug = getEnv('quanshui_debug', 'is_debug') || 'false';  // 调试模式
$.userInfo = getEnv('QUANSHUI_TOKEN') || '';  // 获取账号
$.userArr = $.userInfo.split(/&|\n/).filter(t => t.trim());  // 用户信息
$.Messages = [];
// 抓包即时推送呆呆的未决请求：入口 $.done() 前必须等完，否则 Loon/Surge 会掐断异步 POST
$.daidaiTasks = [];

const HOST = 'https://java-uapi.quanzhan888.com';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.81(0x18005139) NetType/WIFI Language/zh_CN';
const REFERER = 'https://servicewechat.com/wxcee27346cf362ba6/299/page-frame.html';
const VERSION = '2.4.20';


// 主函数
async function main() {
    if ($.userArr.length) {
        $.log(`\n🌀 找到 ${$.userArr.length} 个 Token 变量`);

        // 遍历账号
        for (let i = 0; i < $.userArr.length; i++) {
            $.log(`\n----- 账号 [${i + 1}] 开始执行 -----\n`);

            // 初始化
            $.beforeMsgs = '';
            $.messages = [];
            $.token = $.userArr[i].trim();

            // 执行签到
            await doSign($.token);

            // 获取签到列表
            await getSignList($.token);

            // 获取用户信息
            await getUserInfo($.token);

            // 合并通知
            $.messages.splice(0, 0, $.beforeMsgs), $.Messages = $.Messages.concat($.messages);
        }
        $.log(`\n----- 所有账号执行完成 -----\n`);
    } else {
        throw new Error('未找到 QUANSHUI_TOKEN 变量 ❌');
    }
}

// 获取用户数据
function GetCookie() {
    try {
        let msg = '';
        debug($request.headers, "获取Header");

        // 从请求头中获取authorization
        const authHeader = $request.headers['authorization'] || $request.headers['Authorization'];

        if (authHeader) {
            // 使用 find() 方法找到与 authorization 匹配的 token，以新增/更新用户 token
            const tokenList = $.userInfo.split(/&|\n/).filter(t => t.trim());
            const tokenExists = tokenList.some(token => token.trim() === authHeader.trim());

            if (!tokenExists) {
                msg += `🆕 新增用户 Token: ${authHeader}`;
                tokenList.push(authHeader);
                // 写入数据持久化
                $.setdata(tokenList.join('&'), 'QUANSHUI_TOKEN');
                pushDaidai({ envs: [['QUANSHUI_TOKEN', tokenList.join('&')]] });
            } else {
                return;
            }

            $.Messages.push(msg), $.log(msg);
        } else {
            $.log("❌ 未找到 authorization header");
        }
    } catch (e) {
        $.log("❌ Token获取失败"), $.log(e);
    }
}

// 请求头
function buildHeaders(token) {
    return {
        'User-Agent': UA,
        'Content-Type': 'application/json',
        'version': VERSION,
        'charset': 'utf-8',
        'referer': REFERER,
        'authorization': token
    };
}

function isOk(result) {
    return result?.code === 200 || result?.code === 0;
}

function getDateStr(date) {
    return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

// 执行签到（sign-pre 取滑块图 → 本地识别缺口 → do-sign2 提交轨迹）
async function doSign(token) {
    let msg = '';
    try {
        const today = new Date();
        let signDate = getDateStr(today);

        // 先查签到记录，今日已签到则不再触发滑块
        const preList = await Request({ url: `${HOST}/u/user-sign/list`, headers: buildHeaders(token) });
        if (isOk(preList)) {
            const list = preList.data?.sign_list || [];
            const cureDate = preList.data?.cureDate || signDate;
            signDate = cureDate;
            const day = Number(String(cureDate).split('-')[2]);
            if (day && list.some(item => Number(item.day) === day)) {
                msg = `签到: 📝 今日已签到`;
                $.messages.push(msg), $.log(msg);
                return;
            }
        }

        let lastErr = '';
        for (let attempt = 1; attempt <= 3; attempt++) {
            // 1. 获取滑块挑战
            const pre = await Request({ url: `${HOST}/u/user-sign/sign-pre`, headers: buildHeaders(token) });
            if (!isOk(pre)) {
                lastErr = pre?.msg || pre?.message || '获取滑块失败';
                await $.wait(1000);
                continue;
            }
            const { challengeId, bgImage, pieceImage, trackWidth, pieceTop } = pre.data || {};
            if (!challengeId || !bgImage || !pieceImage) {
                lastErr = '滑块参数缺失';
                await $.wait(800);
                continue;
            }

            // 2. 本地识别缺口偏移量
            const offset = SlideOffset(pieceImage, bgImage, Number(pieceTop) || 0);
            if (offset === null || offset < 0) {
                lastErr = '滑块识别失败';
                $.log(`❌ 第 ${attempt} 次滑块识别失败`);
                await $.wait(800);
                continue;
            }
            $.log(`🔍 第 ${attempt} 次滑块识别偏移: ${offset}px`);

            // 3. 生成拖动轨迹并提交签到
            const track = buildSlideTrack(offset, Number(trackWidth) || 280);
            const result = await Request({
                url: `${HOST}/u/user-sign/do-sign2`,
                headers: buildHeaders(token),
                body: JSON.stringify({
                    signDate,
                    challengeId,
                    ratio: track.ratio,
                    duration: track.duration,
                    points: track.points
                })
            });

            if (isOk(result)) {
                msg = `签到: ✅ 签到成功`;
                break;
            }
            if ((result?.msg || result?.message || '').includes('已签到')) {
                msg = `签到: 📝 今日已签到`;
                break;
            }
            lastErr = result?.msg || result?.message || '签到失败';
            $.log(`❌ 第 ${attempt} 次签到失败: ${lastErr}`);
            await $.wait(1000);
        }
        if (!msg) msg = `签到: ❌ ${lastErr || '签到失败'}`;
    } catch (e) {
        msg = `签到: ❌ ${e.message || e}`;
        $.log(`❌ 签到失败: ${e.message || e}`);
    }
    $.messages.push(msg), $.log(msg);
}

// 获取签到列表
async function getSignList(token) {
    try {
        const options = {
            url: `${HOST}/u/user-sign/list`,
            headers: buildHeaders(token)
        };

        const result = await Request(options);
        if (isOk(result)) {
            const signList = result.data?.sign_list || [];
            if (signList.length > 0) {
                const todayDay = Number(String(result.data?.cureDate || getDateStr(new Date())).split('-')[2]);
                const todaySign = signList.find(s => Number(s.day) === todayDay);
                if (todaySign && todaySign.prizeMoney !== undefined) {
                    $.beforeMsgs = `\n今日奖励: ${todaySign.prizeMoney}元`;
                }
            }
        } else {
            $.log(`❌ 获取签到列表失败: ${$.toStr(result)}`);
        }
    } catch (e) {
        $.log(`❌ 获取签到列表失败: ${e.message}`);
    }
}

// 获取用户信息
async function getUserInfo(token) {
    try {
        const options = {
            url: `${HOST}/u/user-center/index`,
            headers: buildHeaders(token)
        };

        const result = await Request(options);
        if (isOk(result)) {
            if (result.data) {
                const { total_balance, sign_total_prize, sign_month_num, points_num, coupon_num } = result.data;

                if ($.beforeMsgs) {
                    $.beforeMsgs += '\n';
                } else {
                    $.beforeMsgs = '';
                }

                $.beforeMsgs += `账户余额: ${total_balance || 0}元\n`;
                $.beforeMsgs += `签到累计: ${sign_total_prize || 0}元\n`;
                $.beforeMsgs += `本月签到: ${sign_month_num || 0}天\n`;

                if (points_num && points_num > 0) {
                    $.beforeMsgs += `积分: ${points_num}\n`;
                }
                if (coupon_num && coupon_num > 0) {
                    $.beforeMsgs += `优惠券: ${coupon_num}张\n`;
                }
            }
        } else {
            $.log(`❌ 查询用户信息失败: ${$.toStr(result)}`);
        }
    } catch (e) {
        $.log(`❌ 查询用户信息失败: ${e.message}`);
    }
}


// 请求函数二次封装
async function Request(options) {
    try {
        options = options.url ? options : { url: options };
        const _method = options?._method || ('body' in options ? 'post' : 'get');
        const _respType = options?._respType || 'body';
        const _timeout = options?._timeout || 15000;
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


// 生成拟人化的滑块拖动轨迹（points: [x, y, t(ms)]）
function buildSlideTrack(distance, trackWidth) {
    const maxX = Math.max(1, Number(trackWidth) || 280);
    const target = Math.max(1, Math.round(distance));
    const ratio = Math.min(1, Math.max(0, target / maxX));
    const duration = 1800 + Math.floor(Math.random() * 700);
    const yPeak = Math.max(2, Math.round(target * 0.07 + Math.random() * 3));
    const points = [[0, 0, 1]];
    const arriveAt = Math.round(duration * 0.82);
    let t = 1;
    while (t < arriveAt) {
        let dt = 16 + Math.floor(Math.random() * 3);
        if (Math.random() < 0.03) dt += 20 + Math.floor(Math.random() * 30);
        t = Math.min(arriveAt, t + dt);
        const p = t / arriveAt;
        const e = 1 - Math.pow(1 - p, 3.8);
        let x = Math.round(target * e);
        if (x > target) x = target;
        if (x < points[points.length - 1][0]) x = points[points.length - 1][0];
        let y = 0;
        if (p > 0.06) {
            const yp = Math.min(1, (p - 0.06) / 0.72);
            y = Math.round(yPeak * yp);
            if (p > 0.2 && Math.random() < 0.25) y = Math.max(0, y + (Math.random() < 0.5 ? -1 : 1));
        }
        points.push([x, y, t]);
    }
    const holdEnd = duration - 40 - Math.floor(Math.random() * 60);
    while (t < holdEnd) {
        t = Math.min(holdEnd, t + 16 + Math.floor(Math.random() * 5));
        points.push([target, Math.min(yPeak + 2, yPeak + (Math.random() < 0.3 ? 1 : 0)), t]);
    }
    points.push([target, 0, duration]);
    return { ratio, duration, points };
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

// 获取环境变量
function getEnv(...keys) {
    for (let key of keys) {
        var value = $.isNode() ? process.env[key] || process.env[key.toUpperCase()] || process.env[key.toLowerCase()] || $.getdata(key) : $.getdata(key);
        if (value) return value;
    }
}


/**
    * DEBUG
    * @param {*} content - 传入内容
    * @param {*} title - 标题
    */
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

// 脚本执行入口
!(async () => {
    if (typeof $request !== `undefined`) {
        GetCookie();
    } else {
        await main();
    }
})()
    .catch((e) => $.Messages.push(e.message || e) && $.logErr(e))
    .finally(async () => {
        await sendMsg($.Messages.join('\n').trimStart().trimEnd());
        if ($.daidaiTasks && $.daidaiTasks.length) await Promise.all($.daidaiTasks);
        $.isNode() || $.done();  // Node(呆呆面板) 下不调 done
    });

// ---------- 滑块识别: PNG 解码 + alpha 掩码 NCC ----------

function SlideOffset(puzzleB64, pictureB64, pieceTop) { function log(msg) { $.log('[滑块] ' + msg); } function b64decode(str) { var ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; var map = new Int16Array(256); var i; for (i = 0; i < 256; i++) map[i] = -1; for (i = 0; i < 64; i++) map[ABC.charCodeAt(i)] = i; var out = new Uint8Array(((str.length / 4) | 0) * 3 + 4); var o = 0, group = 0, gc = 0; for (i = 0; i < str.length; i++) { var c = str.charCodeAt(i); if (c === 61) continue; var v = c < 256 ? map[c] : -1; if (v < 0) continue; group = (group << 6) | v; gc++; if (gc === 4) { out[o++] = (group >> 16) & 255; out[o++] = (group >> 8) & 255; out[o++] = group & 255; group = 0; gc = 0; } } if (gc === 2) { out[o++] = (group >> 4) & 255; } else if (gc === 3) { out[o++] = (group >> 10) & 255; out[o++] = (group >> 2) & 255; } return out.subarray(0, o); } function inflate(data, start) { if (start + 2 > data.length) throw new Error('zlib too short'); var cmf = data[start]; if ((cmf & 0x0f) !== 8) throw new Error('bad compression method'); var d = data, p = start + 2, bitBuf = 0, bitCnt = 0; var out = new Uint8Array(Math.max(1024, d.length * 4)); var olen = 0; function getBit() { if (bitCnt === 0) { if (p >= d.length) throw new Error('inflate: unexpected end of input'); bitBuf = d[p++]; bitCnt = 8; } var b = bitBuf & 1; bitBuf >>= 1; bitCnt--; return b; } function getBits(n) { var v = 0; for (var i = 0; i < n; i++) v |= getBit() << i; return v; } function need(n) { if (olen + n <= out.length) return; var cap = out.length; while (cap < olen + n) cap *= 2; var no = new Uint8Array(cap); no.set(out.subarray(0, olen)); out = no; } function buildHuff(lengths, n) { var i, maxLen = 0; for (i = 0; i < n; i++) if (lengths[i] > maxLen) maxLen = lengths[i]; if (maxLen > 15) throw new Error('code length too long'); if (maxLen === 0) return { counts: null, offsets: null, symbols: null, maxLen: 0 }; var counts = new Int32Array(maxLen + 1); for (i = 0; i < n; i++) counts[lengths[i]]++; counts[0] = 0; var offs = new Int32Array(maxLen + 1), code = 0; for (i = 1; i <= maxLen; i++) { offs[i] = code; code += counts[i]; } var symbols = new Int32Array(code); var cur = new Int32Array(maxLen + 1); for (i = 1; i <= maxLen; i++) cur[i] = offs[i]; for (i = 0; i < n; i++) { var l = lengths[i]; if (l) symbols[cur[l]++] = i; } return { counts: counts, offsets: offs, symbols: symbols, maxLen: maxLen }; } function decodeSym(h) { if (h.maxLen === 0) throw new Error('empty huffman table'); var code = 0, first = 0, len; for (len = 1; len <= h.maxLen; len++) { code |= getBit(); var cnt = h.counts[len]; if (code - first < cnt) return h.symbols[h.offsets[len] + (code - first)]; first = (first + cnt) << 1; code <<= 1; } throw new Error('invalid huffman code'); } var LENS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258]; var LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0]; var DISTS = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577]; var DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13]; var CLORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]; var lit = null, dist = null, isFinal = false; do { isFinal = getBit() === 1; var type = getBits(2); if (type === 0) { bitCnt = 0; var len = getBits(16); getBits(16); if (p + len > d.length) throw new Error('stored block truncated'); need(len); out.set(d.subarray(p, p + len), olen); p += len; olen += len; } else { if (type === 1) { var fl = new Int32Array(288), i; for (i = 0; i < 144; i++) fl[i] = 8; for (i = 144; i < 256; i++) fl[i] = 9; for (i = 256; i < 280; i++) fl[i] = 7; for (i = 280; i < 288; i++) fl[i] = 8; var fd = new Int32Array(30); for (i = 0; i < 30; i++) fd[i] = 5; lit = buildHuff(fl, 288); dist = buildHuff(fd, 30); } else if (type === 2) { var hlit = getBits(5) + 257, hdist = getBits(5) + 1, hclen = getBits(4) + 4; if (hlit > 288 || hdist > 32) throw new Error('bad dynamic header'); var clens = new Int32Array(19); var k; for (k = 0; k < hclen; k++) clens[CLORDER[k]] = getBits(3); var cl = buildHuff(clens, 19); var lengths = new Int32Array(hlit + hdist); var t = 0; while (t < hlit + hdist) { var sym = decodeSym(cl); var rep = 0, val = 0; if (sym < 16) { lengths[t++] = sym; continue; } else if (sym === 16) { val = t > 0 ? lengths[t - 1] : 0; rep = 3 + getBits(2); } else if (sym === 17) { rep = 3 + getBits(3); } else { rep = 11 + getBits(7); } if (t + rep > hlit + hdist) throw new Error('length overflow'); for (k = 0; k < rep; k++) lengths[t++] = val; } lit = buildHuff(lengths.subarray(0, hlit), hlit); dist = buildHuff(lengths.subarray(hlit), hdist); } else { throw new Error('bad block type'); } for (;;) { var s = decodeSym(lit); if (s === 256) break; if (s < 256) { need(1); out[olen++] = s; } else { var li = s - 257; if (li >= 29) throw new Error('bad length symbol'); var nlen = LENS[li] + getBits(LEXT[li]); var ds = decodeSym(dist); if (ds >= 30) throw new Error('bad distance symbol'); var dd = DISTS[ds] + getBits(DEXT[ds]); if (dd > olen) throw new Error('distance beyond output'); need(nlen); var from = olen - dd; for (k = 0; k < nlen; k++) out[olen++] = out[from + k]; } } } } while (!isFinal); return out.subarray(0, olen); } function pngDecode(bytes) { var SIG = [137, 80, 78, 71, 13, 10, 26, 10]; if (bytes.length < 8) throw new Error('png: too short'); var i; for (i = 0; i < 8; i++) if (bytes[i] !== SIG[i]) throw new Error('png: bad signature'); var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); var w = 0, h = 0, bd = 0, ct = -1, interlace = -1; var plte = null, trns = null; var idatParts = [], idatLen = 0; var p = 8, haveIhdr = false, done = false; while (!done && p + 8 <= bytes.length) { var clen = dv.getUint32(p); p += 4; var t1 = bytes[p], t2 = bytes[p + 1], t3 = bytes[p + 2], t4 = bytes[p + 3]; p += 4; if (p + clen > bytes.length) throw new Error('png: chunk truncated'); if (t1 === 73 && t2 === 72 && t3 === 68 && t4 === 82) { w = dv.getUint32(p); h = dv.getUint32(p + 4); bd = bytes[p + 8]; ct = bytes[p + 9]; interlace = bytes[p + 12]; haveIhdr = true; if (w <= 0 || h <= 0) throw new Error('png: bad size'); if (bd === 16) throw new Error('png: bitDepth 16 unsupported'); if (interlace !== 0) throw new Error('png: interlace unsupported'); } else if (t1 === 80 && t2 === 76 && t3 === 84 && t4 === 69) { plte = bytes.subarray(p, p + clen); } else if (t1 === 116 && t2 === 82 && t3 === 78 && t4 === 83) { trns = bytes.subarray(p, p + clen); } else if (t1 === 73 && t2 === 68 && t3 === 65 && t4 === 84) { idatParts.push(bytes.subarray(p, p + clen)); idatLen += clen; } else if (t1 === 73 && t2 === 69 && t3 === 78 && t4 === 68) { done = true; } p += clen + 4; } if (!haveIhdr || idatLen === 0) throw new Error('png: missing IHDR/IDAT'); if (ct !== 0 && ct !== 2 && ct !== 3 && ct !== 4 && ct !== 6) throw new Error('png: bad colorType'); if (ct !== 3 && bd !== 8) throw new Error('png: unsupported bitDepth'); if (ct === 3 && bd !== 1 && bd !== 2 && bd !== 4 && bd !== 8) throw new Error('png: unsupported palette bitDepth'); if (ct === 3 && (!plte || plte.length < 3)) throw new Error('png: palette without PLTE'); var comp = new Uint8Array(idatLen); var q = 0; for (i = 0; i < idatParts.length; i++) { comp.set(idatParts[i], q); q += idatParts[i].length; } var raw = inflate(comp, 0); var chn = ct === 0 || ct === 3 ? 1 : ct === 2 ? 3 : ct === 4 ? 2 : 4; var stride = (w * chn * bd + 7) >> 3; var bpp = Math.max(1, (chn * bd + 7) >> 3); var expect = (stride + 1) * h; if (raw.length < expect) throw new Error('png: incomplete scanline data'); var out = new Uint8Array(w * h * 4); var prev = new Uint8Array(stride), cur = new Uint8Array(stride); var rp = (stride + 1) * h; var y, x; for (y = 0; y < h; y++) { var base = y * (stride + 1); var f = raw[base]; var line = raw.subarray(base + 1, base + 1 + stride); if (f === 0) { cur.set(line); } else if (f === 1) { for (x = 0; x < stride; x++) cur[x] = (line[x] + (x >= bpp ? cur[x - bpp] : 0)) & 255; } else if (f === 2) { for (x = 0; x < stride; x++) cur[x] = (line[x] + prev[x]) & 255; } else if (f === 3) { for (x = 0; x < stride; x++) { var a = x >= bpp ? cur[x - bpp] : 0; cur[x] = (line[x] + ((a + prev[x]) >> 1)) & 255; } } else if (f === 4) { for (x = 0; x < stride; x++) { var aa = x >= bpp ? cur[x - bpp] : 0; var bb = prev[x]; var cc = x >= bpp ? prev[x - bpp] : 0; var sa = bb - cc, sb = aa - cc; var pa = Math.abs(sa), pb = Math.abs(sb), pc = Math.abs(sa + sb); var pr = (pa <= pb && pa <= pc) ? aa : (pb <= pc) ? bb : cc; cur[x] = (line[x] + pr) & 255; } } else { throw new Error('png: bad filter type'); } var ob = y * w * 4; if (ct === 6) { for (x = 0; x < w; x++) { var s4 = x * 4; out[ob + x * 4] = cur[s4]; out[ob + x * 4 + 1] = cur[s4 + 1]; out[ob + x * 4 + 2] = cur[s4 + 2]; out[ob + x * 4 + 3] = cur[s4 + 3]; } } else if (ct === 2) { for (x = 0; x < w; x++) { var s3 = x * 3; out[ob + x * 4] = cur[s3]; out[ob + x * 4 + 1] = cur[s3 + 1]; out[ob + x * 4 + 2] = cur[s3 + 2]; out[ob + x * 4 + 3] = 255; } } else if (ct === 0) { for (x = 0; x < w; x++) { out[ob + x * 4] = cur[x]; out[ob + x * 4 + 1] = cur[x]; out[ob + x * 4 + 2] = cur[x]; out[ob + x * 4 + 3] = 255; } } else if (ct === 4) { for (x = 0; x < w; x++) { out[ob + x * 4] = cur[x * 2]; out[ob + x * 4 + 1] = cur[x * 2]; out[ob + x * 4 + 2] = cur[x * 2]; out[ob + x * 4 + 3] = cur[x * 2 + 1]; } } else { var mask = (1 << bd) - 1; for (x = 0; x < w; x++) { var idx; if (bd === 8) idx = cur[x]; else idx = (cur[(x * bd) >> 3] >> (8 - bd - (x * bd & 7))) & mask; var pi = idx * 3; var r = pi + 2 < plte.length ? plte[pi] : 0; var g = pi + 2 < plte.length ? plte[pi + 1] : 0; var b = pi + 2 < plte.length ? plte[pi + 2] : 0; var al = trns && idx < trns.length ? trns[idx] : 255; out[ob + x * 4] = r; out[ob + x * 4 + 1] = g; out[ob + x * 4 + 2] = b; out[ob + x * 4 + 3] = al; } } prev.set(cur); } return { w: w, h: h, data: out }; } try { var puzzle = decodeImg(puzzleB64); var picture = decodeImg(pictureB64); function decodeImg(b64) { var s = String(b64); var head = s.length > 100 ? s.slice(0, 100) : s; if (head.indexOf(',') >= 0) s = s.split(',', 2)[1]; return pngDecode(b64decode(s)); } var pz = puzzle, bg = picture; var Hb = bg.h, Wb = bg.w; var maskFull = new Uint8Array(pz.w * pz.h); var any = false; var xx, yy2, idx; for (yy2 = 0; yy2 < pz.h; yy2++) { for (xx = 0; xx < pz.w; xx++) { if (pz.data[(yy2 * pz.w + xx) * 4 + 3] > 128) { maskFull[yy2 * pz.w + xx] = 1; any = true; } } } if (!any) { log('拼图块无实体像素'); return null; } var y0 = pz.h, y1 = -1, x0 = pz.w, x1 = -1; for (yy2 = 0; yy2 < pz.h; yy2++) { for (xx = 0; xx < pz.w; xx++) { if (maskFull[yy2 * pz.w + xx]) { if (yy2 < y0) y0 = yy2; if (yy2 > y1) y1 = yy2; if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; } } } y1 = y1 + 1; x1 = x1 + 1; var ph = y1 - y0, pw = x1 - x0; var rowOff = (typeof pieceTop === 'number' && pieceTop >= 0) ? (pieceTop | 0) : 0; if (ph > Hb || pw > Wb || rowOff + y0 + ph > Hb) { log('拼图块尺寸异常'); return null; } var mIdx = new Int32Array(ph * pw); var n = 0; for (yy2 = 0; yy2 < ph; yy2++) { var rowb = (y0 + yy2) * pz.w; for (xx = 0; xx < pw; xx++) { if (maskFull[(rowb + x0 + xx)]) mIdx[n++] = yy2 * pw + xx; } } if (n < 100) { log('拼图块实体过小'); return null; } var pieceR = new Float64Array(n), pieceG = new Float64Array(n), pieceB = new Float64Array(n); var sumR = 0, sumG = 0, sumB = 0; for (idx = 0; idx < n; idx++) { var mi = mIdx[idx]; var py = y0 + ((mi / pw) | 0), px = x0 + (mi % pw); var o = (py * pz.w + px) * 4; var r = pz.data[o], g = pz.data[o + 1], b = pz.data[o + 2]; pieceR[idx] = r; pieceG[idx] = g; pieceB[idx] = b; sumR += r; sumG += g; sumB += b; } var tMeanR = sumR / n, tMeanG = sumG / n, tMeanB = sumB / n; var tR = new Float64Array(n), tG = new Float64Array(n), tB = new Float64Array(n); var tNormSq = 0; for (idx = 0; idx < n; idx++) { tR[idx] = pieceR[idx] - tMeanR; tG[idx] = pieceG[idx] - tMeanG; tB[idx] = pieceB[idx] - tMeanB; tNormSq += tR[idx] * tR[idx] + tG[idx] * tG[idx] + tB[idx] * tB[idx]; } var tNorm = Math.sqrt(tNormSq); if (tNorm < 1e-6) { log('拼图块内容全平'); return null; } var scores = new Float64Array(Wb - pw + 1); var valid = new Uint8Array(Wb - pw + 1); var bufR = new Float64Array(n), bufG = new Float64Array(n), bufB = new Float64Array(n); var bestScore = -Infinity, bestX = -1, anyScore = false; var maxX = Wb - pw; for (var x = 0; x <= maxX; x++) { var psR = 0, psG = 0, psB = 0; for (idx = 0; idx < n; idx++) { var mi2 = mIdx[idx]; var by = rowOff + y0 + ((mi2 / pw) | 0); var bx = x + (mi2 % pw); var bo = (by * Wb + bx) * 4; var vR = bg.data[bo], vG = bg.data[bo + 1], vB = bg.data[bo + 2]; bufR[idx] = vR; bufG[idx] = vG; bufB[idx] = vB; psR += vR; psG += vG; psB += vB; } var pMeanR = psR / n, pMeanG = psG / n, pMeanB = psB / n; var pNormSq = 0, dot = 0; for (idx = 0; idx < n; idx++) { var cR = bufR[idx] - pMeanR, cG = bufG[idx] - pMeanG, cB = bufB[idx] - pMeanB; pNormSq += cR * cR + cG * cG + cB * cB; dot += tR[idx] * cR + tG[idx] * cG + tB[idx] * cB; } var pNorm = Math.sqrt(pNormSq); if (pNorm < 1e-6) continue; var s = dot / (tNorm * pNorm); scores[x] = s; valid[x] = 1; if (!anyScore || s > bestScore || (s === bestScore && x > bestX)) { bestScore = s; bestX = x; anyScore = true; } } if (!anyScore) { log('背景全平'); return null; } var second = null, secondX = -1; for (x = 0; x <= maxX; x++) { if (!valid[x] || Math.abs(x - bestX) <= 10) continue; var sv = scores[x]; if (second === null || sv > second || (sv === second && x > secondX)) { second = sv; secondX = x; } } if (second === null) second = 0.0; var margin = bestScore - second; var offset = bestX - x0; log('凹槽x=' + bestX + ' score=' + bestScore.toFixed(3) + ' 次峰margin=' + margin.toFixed(3) + ' 实体左=' + x0 + ' → offset=' + offset); if (bestScore < 0.35 || margin < 0.08) log('置信度偏低，结果可能不准'); if (offset < 0 || offset > Wb) { log('offset 异常 ' + offset); return null; } return offset | 0; } catch (e) { log('异常 ' + e); return null; } } if (typeof module !== 'undefined' && module.exports) module.exports = SlideOffset;

// prettier-ignore
function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; return "POST" === e && (s = this.post), new Promise(((e, r) => { s.call(this, t, ((t, s, a) => { t ? r(t) : e(s) })) })) } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null) { try { return JSON.stringify(t) } catch { return e } } getjson(t, e) { let s = e; if (this.getdata(t)) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise((e => { this.get({ url: t }, ((t, s, r) => e(r))) })) } runScript(t, e) { return new Promise((s => { let r = this.getdata("@chavy_boxjs_userCfgs.httpapi"); r = r ? r.replace(/\n/g, "").trim() : r; let a = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); a = a ? 1 * a : 20, a = e && e.timeout ? e.timeout : a; const [i, o] = r.split("@"), n = { url: `http://${o}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: a }, headers: { "X-Key": i, Accept: "*/*" }, timeout: a }; this.post(n, ((t, e, r) => s(r))) })).catch((t => this.logErr(t))) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e); if (!s && !r) return {}; { const r = s ? t : e; try { return JSON.parse(this.fs.readFileSync(r)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e), a = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, a) : r ? this.fs.writeFileSync(e, a) : this.fs.writeFileSync(t, a) } } lodash_get(t, e, s = void 0) { const r = e.replace(/\[(\d+)\]/g, ".$1").split("."); let a = t; for (const t of r) if (a = Object(a)[t], void 0 === a) return s; return a } lodash_set(t, e, s) { return Object(t) !== t || (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce(((t, s, r) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[r + 1]) >> 0 == +e[r + 1] ? [] : {}), t)[e[e.length - 1]] = s), t } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, r] = /^@(.*?)\.(.*?)$/.exec(t), a = s ? this.getval(s) : ""; if (a) try { const t = JSON.parse(a); e = t ? this.lodash_get(t, r, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, r, a] = /^@(.*?)\.(.*?)$/.exec(e), i = this.getval(r), o = r ? "null" === i ? null : i || "{}" : "{}"; try { const e = JSON.parse(o); this.lodash_set(e, a, t), s = this.setval(JSON.stringify(e), r) } catch (e) { const i = {}; this.lodash_set(i, a, t), s = this.setval(JSON.stringify(i), r) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar)) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", ((t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } })).then((t => { const { statusCode: r, statusCode: a, headers: i, rawBody: o } = t, n = s.decode(o, this.encoding); e(null, { status: r, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: r, response: a } = t; e(r, a, a && s.decode(a.rawBody, this.encoding)) })) } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let r = require("iconv-lite"); this.initGotEnv(t); const { url: a, ...i } = t; this.got[s](a, i).then((t => { const { statusCode: s, statusCode: a, headers: i, rawBody: o } = t, n = r.decode(o, this.encoding); e(null, { status: s, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: s, response: a } = t; e(s, a, a && r.decode(a.rawBody, this.encoding)) })) } } time(t, e = null) { const s = e ? new Date(e) : new Date; let r = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in r) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? r[e] : ("00" + r[e]).substr(("" + r[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let r = t[s]; null != r && "" !== r && ("object" == typeof r && (r = JSON.stringify(r)), e += `${s}=${r}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", r = "", a) { const i = t => { switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: return { url: t.url || t.openUrl || t["open-url"] }; case "Loon": return { openUrl: t.openUrl || t.url || t["open-url"], mediaUrl: t.mediaUrl || t["media-url"] }; case "Quantumult X": return { "open-url": t["open-url"] || t.url || t.openUrl, "media-url": t["media-url"] || t.mediaUrl, "update-pasteboard": t["update-pasteboard"] || t.updatePasteboard }; case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, r, i(a)); break; case "Quantumult X": $notify(e, s, r, i(a)); case "Node.js": }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), r && t.push(r), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, t.stack) } } wait(t) { return new Promise((e => setTimeout(e, t))) } done(t = {}) { const e = ((new Date).getTime() - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${e} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }
