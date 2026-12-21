/**
 * 脚本名称：中国移动签到
 * 活动：签到(mark31) 每日一次；可选 AI豆任务(mark/task)、签到页秒杀(markSeckill)、追剧领福利(1126082530)、
 *      周六游戏中心(1126086939)、AI豆苗养成记、幸运三日签(coc3 累签)、AI豆兑换话费券、周三充值日(wedrecharge，含场次秒杀)，开关见环境变量
 * 环境：NE / Node.js，多账号；账号参数(App 票据/省市)由本脚本 GetCookie 抓取后存入 cmcc_data
 * 环境变量：cmcc_data / cmcc_claim(默认开) / cmcc_task / cmcc_seckill / cmcc_sk_min(默认 11:00) / cmcc_video /
 *          cmcc_saturday / cmcc_seed / cmcc_seed_channel / cmcc_lucky3 / cmcc_lucky3_draw(默认开) / cmcc_lucky3_task / cmcc_lucky3_pools / cmcc_lucky3_page /
 *          TOOLS_API + TOOLS_API_TOKEN(取凭证网关，代抽 wasmparams 时用) /
 *          cmcc_lucky3_risk_p3(抽奖口的 ZWRisk 设备令牌，抓取或手填；带上也被拒过，只当补齐形态) / cmcc_lucky3_zw(同一条接口收的 _zw_kvani5r，抓到存档、抽奖头按抓包只用 gdp_user_id) /
 *          cmcc_lucky3_jar(权益市场整套设备 cookie，抓到存档备查；抽奖请求只带 gdp_user_id，不注入整套 jar) / cmcc_lucky3_channel(抽奖口 channelId/wtAc，默认 P00000050508) /
 *          cmcc_gold(默认关，会真扣 AI 豆) / cmcc_gold_at(默认 08:00 放量时刻) /
 *          cmcc_wed / cmcc_wed_sk / cmcc_wed_sk_at(留空=听服务端场次) / cmcc_task_skip_days / cmcc_debug；cmcc_task_fail 自动维护
 * 执行次序（定时 `58 0,7,11 * * *`）：00:58 那轮做签到+领奖+AI豆任务+追剧+周六游戏中心+豆苗+幸运三日签+周三拼图；
 *          07:58 那轮先打周三场次秒杀（仅周三），再按「放量窗口(08:00 前 5 分钟~后 5 分钟)」抢 AI豆兑换；
 *          11:58 那轮只抢签到页日常秒杀（cmcc_sk_min 默认 11:00 之后），周六再等到 12:00 奖池拓展后补抽游戏币。
 *          活动绑签到轮、兑换绑放量窗口，所以窗口外的定时一次兑换请求都不发；
 *          幸运三日签首轮签到成功落本地记录(cmcc_lucky3_state)后，当天后续轮次整步跳过；清记录可全盘重跑
 * 更新时间：2026-11-11（脚本精炼重构）


------------------ Surge 配置 ------------------

[Script]
中国移动获取Cookie = type=http-request,pattern=^https?:\/\/wx\.10086\.cn\/qwhdsso\/appTokenLogin,requires-body=1,max-size=0,timeout=600,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js,script-update-interval=0
中国移动抓autoLogin传参 = type=http-request,pattern=^https?:\/\/client\.app\.coc\.10086\.cn\/.*uamrandcodelogin\/autoLogin,requires-body=1,max-size=0,timeout=600,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js,script-update-interval=0
中国移动抓风控令牌 = type=http-response,pattern=^https?:\/\/yxfk\.market\.chinamobile\.com:8081\/mgt\/decision-engine\/udid\/c1,requires-body=1,max-size=0,timeout=60,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js,script-update-interval=0
中国移动抓c1参数 = type=http-request,pattern=^https?:\/\/yxfk\.market\.chinamobile\.com:8081\/mgt\/decision-engine\/udid\/c1,requires-body=0,max-size=0,timeout=60,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js,script-update-interval=0
中国移动抓权益市场Cookie = type=http-request,pattern=^https?:\/\/dev\.coc\.10086\.cn\/coc3\/(gr|coc3-market[^/]*|gateway-route)\/,requires-body=0,max-size=0,timeout=60,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js,script-update-interval=0

中国移动签到 = type=cron,cronexp="58 0,7,11 * * *",wake-system=1,timeout=600,script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js,script-update-interval=0

[MITM]
hostname = wx.10086.cn, client.app.coc.10086.cn, yxfk.market.chinamobile.com, dev.coc.10086.cn

------------------- Loon 配置 -------------------

[Script]
http-request ^https?:\/\/wx\.10086\.cn\/qwhdsso\/appTokenLogin script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js,requires-body=true,timeout=600,tag=中国移动获取Cookie
http-request ^https?:\/\/client\.app\.coc\.10086\.cn\/.*uamrandcodelogin\/autoLogin script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js,requires-body=true,timeout=600,tag=中国移动抓autoLogin传参
http-response ^https?:\/\/yxfk\.market\.chinamobile\.com:8081\/mgt\/decision-engine\/udid\/c1 script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js,requires-body=true,timeout=60,tag=中国移动抓风控令牌
http-request ^https?:\/\/yxfk\.market\.chinamobile\.com:8081\/mgt\/decision-engine\/udid\/c1 script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js,requires-body=false,timeout=60,tag=中国移动抓c1参数
http-request ^https?:\/\/dev\.coc\.10086\.cn\/coc3\/(gr|coc3-market[^/]*|gateway-route)\/ script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js,requires-body=false,timeout=60,tag=中国移动抓权益市场Cookie

cron "58 0,7,11 * * *" script-path=https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js, timeout=600, tag=中国移动签到

[MITM]
hostname = wx.10086.cn, client.app.coc.10086.cn, yxfk.market.chinamobile.com, dev.coc.10086.cn

--------------- Quantumult X 配置 ---------------

[rewrite_local]
^https?:\/\/wx\.10086\.cn\/qwhdsso\/appTokenLogin url script-request-body https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js
^https?:\/\/client\.app\.coc\.10086\.cn\/.*uamrandcodelogin\/autoLogin url script-request-body https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js
^https?:\/\/yxfk\.market\.chinamobile\.com:8081\/mgt\/decision-engine\/udid\/c1 url script-request-header https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js
^https?:\/\/yxfk\.market\.chinamobile\.com:8081\/mgt\/decision-engine\/udid\/c1 url script-response-body https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js
^https?:\/\/dev\.coc\.10086\.cn\/coc3\/(gr|coc3-market[^/]*|gateway-route)\/ url script-request-header https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js

[task_local]
58 0,7,11 * * * https://raw.githubusercontent.com/jy0703/scripts/main/scripts/cmcc_sign.js, tag=中国移动签到, img-url=https://raw.githubusercontent.com/jy0703/scripts/main/icons/cmcc.png, enabled=true

[MITM]
hostname = wx.10086.cn, client.app.coc.10086.cn, yxfk.market.chinamobile.com, dev.coc.10086.cn

 */

const $ = new Env('中国移动');

// Node 运行时（呆呆面板任务 / 本机 node）先把 box.dat 钉死再读缓存：
// 面板用 `task <相对路径>` 拉起脚本，只要 cwd 和脚本目录不是同一处，loaddata 就会落到另一份 box.dat，
// 上一轮写的 signDay 自然读不回来（Loon 只有 $persistentStore 一条读写通路，不存在这种分叉）
bindBoxData();

$.is_debug = isOn(getEnv('cmcc_debug', 'is_debug'));  // 调试模式(打印每次请求/响应含头，boxjs 开关 cmcc_debug)
// 账号列表：呆呆先读 box.dat（每轮 saveUsers 落盘，signDay/sessionUid 都是最新的），
// 面板按名注入的 cmcc_data 只是抓包/daidai_sync 时的快照，拿它判「今日是否已运行」会永远判成未运行
$.userInfo = ($.isNode() ? ($.getdata('cmcc_data') || getEnv('cmcc_data')) : getEnv('cmcc_data')) || '';
$.userArr = parseAccountList($.userInfo);  // 用户信息
$.Messages = [];
// 抓包即时推送呆呆的未决请求：入口 $.done() 前必须等完，否则 Loon/Surge 会掐断异步 POST
$.daidaiTasks = [];

// 业务常量
const BASE = 'https://wx.10086.cn';
const SSO_LOGIN = BASE + '/qwhdsso/login';
const API_MARK = BASE + '/qwhdhub/api/mark';
const ACTIVITY_ID = getEnv('cmcc_activity_id') || '1021122301';
const CHANNEL_ID = getEnv('cmcc_channel_id') || 'P00000109876';
// 可选：把"取大网票据(App ck)"外包给 tools 服务（/api/cmcc/refresh 做 autoLogin 重放）。
// 地址与 token 都取公共分区 @tools.address / @tools.token；留空=纯用本地抓包票据，服务对所有 /api/* 都查 token。
const TOOLS_API = (getEnv('TOOLS_API', '@tools.address') || '').replace(/\/+$/, '');
const TOOLS_API_TOKEN = getEnv('TOOLS_API_TOKEN', '@tools.token') || '';
const CLAIM_AWARD = !isOff(getEnv('cmcc_claim'));  // 累计/连签奖励代领：默认开（达标后服务端不自动发放，一直挂着），显式填 false 才不领
const RUN_TASKS = isOn(getEnv('cmcc_task'));   // 签到页 AI豆任务(小程序端 mark/task 体系)
const SECKILL = isOn(getEnv('cmcc_seckill'));  // 签到有礼秒杀抢券(同活动 1021122301)
const TASK_API = API_MARK + '/task';
// 周三充值日的活动页，同时是开放任务握手入口（落 HLWHD_SESSION_TOKEN）
const WED_ENTRY = BASE + '/hlwyxhdhub/act-wedrecharge/1024101716?pageId=1849008675699650560&channelId=P00000093619';
// taskInfo 下发 taskToken 的任务、以及 finishTask 提示"特殊处理"时，到该 hub 换会话做 openFinish 握手
const OPEN_TASK_ENTRY = WED_ENTRY;
const OPEN_TASK_API = BASE + '/hlwyxhdhub/api/open/_pub/task';
// 追剧领福利(diy-client 活动页)：打卡 + 代币任务 + 抽奖，与签到页同一 SSO 通道但要按自己的活动页换票
const RUN_VIDEO = isOn(getEnv('cmcc_video'));
const VIDEO_ENTRY = BASE + '/qwhdhub/diy-client/1126082530?A_C_CODE=10hep1ZhkL&channelId=P00000119581';
const VIDEO_SIGN_API = BASE + '/qwhdhub/api/diyVideoDayRedesign/sign';
// 周六游戏中心(diy-client 1126086939)：每日打卡 + 代币任务(挣游戏币) + 游戏币抽奖
const RUN_SATURDAY = isOn(getEnv('cmcc_saturday'));
const SAT_ENTRY = BASE + '/qwhdhub/diy-client/1126086939?A_C_CODE=pXMkQhEmZ7&channelId=P00000119581';
const SAT_API = BASE + '/qwhdhub/api/diySaturdayGame';
const SAT_COMPONENT = '50HQAg0-9YaSW4St7MDT';
const SAT_COIN_COST = 10;          // 一次抽奖扣 10 游戏币
const SAT_DRAW_WEEKDAY = 6;        // 周六 12:00 起奖池拓展；其余日子只攒不抽（币按 31 天周期清零，攒够要在窗口内抽光）
const SAT_DRAW_HOUR = 12;
// 定时只有 0/7/11 点，11:58 这轮要等 12:00 开窗再抽；等太久就本轮放弃（Loon 单轮 timeout 600s）
const SAT_DRAW_WAIT_MAX_MS = 5 * 60 * 1000;
const SAT_DRAW_BUDGET_MS = 480 * 1000;   // 本轮「等待开窗 + 抽奖」总预算，超出就收尾出摘要，别被 600s 硬掐断
const SAT_DRAW_GAP = [2500, 5000];   // 中奖后的下一次间隔
const SAT_MISS_GAP = [4000, 8000];   // 未中奖后的下一次间隔（拉长，别连发）
const DIY_TASK_API = BASE + '/qwhdhub/diyTask';
const DIY_LOTTERY_API = BASE + '/qwhdhub/diyLottery';
// 该活动的任务与抽奖共用同一个 componentId：任务 earnOpportunity 加的就是抽奖次数
const VIDEO_COMPONENT = '4EC96l0-9btuobajC9Yu';
const VIDEO_DRAW_WEEKDAY = 0;  // 抽奖只在北京时间周日开放（非周日回 FAILED，次数会过期作废）
// 视频站 cmlive 与 qwhdhub 是两套会话：QWHD → getYDRZToken → cmpassLoginByCmToken 换视频站 JWT；sourceId 必须 017027
const VIDEO_TASK_API = BASE + '/qwhdhub/api/diyVideoDayRedesign/task';
const CMLIVE_BASE = 'https://v.cmcc-cs.cn/cmlive/api';
const CMLIVE_SOURCE_ID = '017027';
const CMLIVE_REFERER = 'https://v.cmcc-cs.cn/cmlive/live/feed?id=102518&cmliveChannelId=203&belongChannelId=203&secondChannel=spr&openSelfResearch=1&tagId=157&jtCode=1';
// AI豆苗养成记（activityId 17692，dev.coc.10086.cn 独立域）：凭证= cmcc_data 的 token，每次现签短效 phone 头
const RUN_SEED = isOn(getEnv('cmcc_seed'));
const SEED_BASE = 'https://dev.coc.10086.cn/coc3/coc3-market-activity';
const SEED_LOGIN_API = 'https://dev.coc.10086.cn/coc3/gr/login/ssoRights';
const SEED_PAGE_URL = 'https://dev.coc.10086.cn/coc3/canvas/rightsmarket-h5-canvas/online/2026dmycj?pageRecorded=true';
const SEED_PAGE_KEY = '2026dmycj';
const SEED_ACTIVITY_ID = 17692;
const SEED_TASK_LIST_ID = 55;
const SEED_SIGN_TASK_ID = 3115;
const SEED_CHANNEL = getEnv('cmcc_seed_channel') || 'P00000011939';
const SEED_WTAC = 'P00000008211_';
// 任务类型：1 浏览/直播；2 分享；3 订购；4/5 领取/关注；6 邀请 —— 3/6 需要真实操作，直接跳过
const SEED_SKIP_TYPES = { 3: '需真实办理/订购', 6: '需真实好友助力' };
const SEED_STATE_KEY = 'cmcc_seed_state';
// 幸运三日签（coc3 权益市场的「累计签到」组件）：与豆苗同域、同网关、同一份 phone 凭证，页面码 26xysrqtybld
const RUN_LUCKY3 = isOn(getEnv('cmcc_lucky3'));
const L3_PAGE_URL = `https://dev.coc.10086.cn/coc3/canvas/rightsmarket-h5-canvas/online/${getEnv('cmcc_lucky3_page') || '26xysrqtybld'}`;
const L3_TASK_ID = Number(getEnv('cmcc_lucky3_task') || 3157);
const L3_WTAC = 'P00000138744_';       // 页面累签组件的埋点位，随包原样上送
const L3_POOLS = parsePools(String(getEnv('cmcc_lucky3_pools') || '17788:累签第2日,17789:累签第3日,17790:每满3签'));
const L3_STATE_KEY = 'cmcc_lucky3_state';
// 三日签的"当天已签"以本地确认记录(confirmedDate)为准：首轮签到成功落记录，后续轮次整步跳过；
// 记录里存的 key/scope 见 runLucky3，清掉该存储键即当天全盘重跑
const RUN_LUCKY3_DRAW = !isOff(getEnv('cmcc_lucky3_draw'));   // 默认代抽；显式填 false 只查次数不抽
const L3_DRAW_MAX = 8;                                        // 单次运行的代抽上限（服务端本来就按次数扣，纯兜底）
const L3_DRAW_CHANNEL = getEnv('cmcc_lucky3_channel') || 'P00000050508';  // 抽奖口 channelId/wtAc 同源，随活动页换期改这里
const L3_DRAW_WTAC_MAP = { 17788: 'P00000008211_', 17789: 'P00000001090_', 17790: L3_DRAW_CHANNEL + '_' };
const L3_DRAW_WTAC = L3_DRAW_CHANNEL + '_';                   // 兜底：奖池不在 map 里时用这条
const L3_DRAW_REFER = '264xysrqtybld';                        // body.referer 是 layout 的页面键，带"4"，与 URL 里那段页面码不同
// 真机请求头 referer = 页面 URL + channelId + pageRecorded（2026-11-28 抓包实证，缺 channelId 与真机不同）
const L3_DRAW_REFERER = L3_PAGE_URL + `?channelId=${L3_DRAW_CHANNEL}&pageRecorded=true`;
const gioencStr = s => 'gioenc-' + String(s).split('').map(c => 'AaZz@{'.includes(c) ? c : String.fromCharCode(c.charCodeAt(0) ^ 1)).join('').replace(/,/g, '%2C');
function gioUserUuid(seed) {
    let h0 = 0x811c9dc5, h1 = 0x01000193;
    for (const ch of String(seed)) { h0 = ((h0 ^ ch.charCodeAt(0)) >>> 0); h0 = (Math.imul(h0, 0x01000193) >>> 0); h1 = ((h1 ^ (ch.charCodeAt(0) << 5)) >>> 0); h1 = (Math.imul(h1, 0x85ebca6b) >>> 0); }
    let s0 = h0 || 1, s1 = h1 || 2;
    const b = [];
    for (let i = 0; i < 16; i++) { s0 = (Math.imul(s0, 0x9e3779b1) >>> 0); s1 = (Math.imul(s1 ^ (s1 >>> 15), 0x85ebca6b) >>> 0); b.push((s0 ^ s1) & 0xff); }
    b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
    const h = b.map(x => x.toString(16).padStart(2, '0')).join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}
const L3_GDP_COOKIE_ENV = getEnv('cmcc_lucky3_gdp') || '';
function l3GdpCookie(phone) { return L3_GDP_COOKIE_ENV || `gdp_user_id=${gioencStr(gioUserUuid(phone || 'l3-anon'))}`; }
const L3_RISK_P3_ENV = String(getEnv('cmcc_lucky3_risk_p3') || '').trim();
// 真机 HAR（2026-12-05 #20）实测：lottery 请求头只有 phone + wasmparams，没有 gr-risk-p3。
// 多带一个真机没有的头等于自曝形态差异，默认不发；要发须显式开 cmcc_lucky3_risk_p3_send。
const L3_RISK_P3_SEND = isOn(getEnv('cmcc_lucky3_risk_p3_send'));
const L3_ZW_ENV = String(getEnv('cmcc_lucky3_zw') || '').trim();
// ---- 2026-11-28 风控令牌健康检查（只读复验，不生成设备身份；仅三日签抽奖分支使用）----
// 依据抓包实证：c1 的 param 是设备常量（204 字符，本包三次调用逐字节一致、跨天稳定）；
// 带 If-None-Match=旧token + 短param(204) → status:1 复验返回同一 token（token 本身可长期复用）。
// 复验失败/缺参只记日志，不触发新的设备身份生成，也不做任何主动探测。
const L3_C1_PARAM = String(getEnv('cmcc_lucky3_c1_param', 'L3_C1_PARAM') || '').trim();
const L3_C1_APPID = '50c71040541846d2e70e393e73271c7f';   // 与页面 bundle 里 _zw.ConstID 同款（原件照抄）
const L3_C1_URL = 'https://yxfk.market.chinamobile.com:8081/mgt/decision-engine/udid/c1';
const L3_JAR_ENV = String(getEnv('cmcc_lucky3_jar') || '').trim();
// 两个活动共用同一套「读状态→签到」，只有这几个常量不同；infoBody 保持与抓包完全一致的字段顺序
const SEED_SIGN_CFG = { taskId: SEED_SIGN_TASK_ID, channelCode: SEED_CHANNEL, wtAc: SEED_WTAC, tag: '豆苗', referer: SEED_PAGE_URL, countAsSigned: true, infoBody: { taskId: SEED_SIGN_TASK_ID, needQyCredits: 1, needLimit: 0 } };
const L3_SIGN_CFG = { taskId: L3_TASK_ID, channelCode: SEED_CHANNEL, wtAc: L3_WTAC, tag: '三日签', referer: L3_PAGE_URL, countAsSigned: false, infoBody: { taskId: L3_TASK_ID, needLimit: 0 } };
// 签到专属 AI豆兑换话费券（qwhdhub 同一会话）：兑换会真扣 AI 豆、每商品每期限兑一次，默认关
const RUN_GOLD = isOn(getEnv('cmcc_gold'));
const GOLD_API = BASE + '/qwhdhub/api/mark/task';
const GOLD_TIERS = ['5元话费券', '2元话费券', '1.5元话费券', '1元话费券'];
const GOLD_MIN_STOCK = 100;   // 前端同款判定：剩余 <=100 视为已抢光
const GOLD_MAX_ROUNDS = 8;    // 单商品每期限兑一次，轮次上限只作兜底
const GOLD_AT_RAW = getEnv('cmcc_gold_at') || '08:00';   // 话费券 8 点放量，卡点时刻（北京时间 HH:MM）
const GOLD_AT = hmToMinutes(GOLD_AT_RAW);
const GOLD_LEAD = 400;          // 提前开火(ms)，抵消网络延迟
const GOLD_INTERVAL = 350;      // 放量瞬间连查库存的间隔(ms)
const GOLD_MAX_WAIT = 300000;   // 距放量超过该时长就不干等，本次跳过(ms)
const GOLD_AFTER_WAIT = 300000; // 放量后还允许补打的时长(ms)——两个窗口合起来界定"哪一次定时该抢兑"
const GOLD_MAX_ATTEMPTS = 200;  // 单档连查库存的发数上限
const GOLD_RUSH_MS = 70000;     // 放量后仍继续连查的时长上限(ms)
// 周三充值日(hlwyxhdhub/wedrecharge)：拼图抽奖主流程 + 场次秒杀，同一 SSO 通道但要按该活动页换票
const RUN_WED = isOn(getEnv('cmcc_wed'));
const WED_SECKILL = isOn(getEnv('cmcc_wed_sk'));
const WED_API = BASE + '/hlwyxhdhub/api/wedrecharge';
const WED_TIERS = { dp1: '95折话费券', dp2: '9折话费券', dp3: '8折话费券' };
// 集齐后 receiveNew 的 round 与拼图序号不同源（取自前端映射表）
const WED_RECEIVE = { 1: 'r6', 2: 'r5', 3: 'r4' };
const WED_RECEIVE_LABEL = { r6: '95折话费券', r5: '9折话费券', r4: '8折话费券' };
// 需真人/真实消费的只报状态不代做；dlhd 进页即由服务端登记
const WED_SKIP = { yqyh: '需邀请真实用户助力', czhf: '需真实充值满10元', llym: '需在 App 内浏览签到页', dlhd: '进页自动完成' };
const WED_MAX_DRAWS = 30;     // 单次执行最多抽这么多发
const WED_DAY = 3;            // 场次秒杀只在北京时间周三打（任务/拼图每天都做）
// 场次秒杀参数；cmcc_wed_sk_at 留空=按 rec_login 下发的 seckillTime 自动选最近未开始场次
const WSK_AT_CFG = getEnv('cmcc_wed_sk_at') || '';
const WSK_LEAD = 400;
const WSK_INTERVAL = 350;     // 连发间隔(ms)
const WSK_MAX_ATTEMPTS = 200;
const WSK_MAX_WAIT = 300000;  // 距开场超过该时长就不干等，本次跳过(ms)
const WSK_STOP = { '160002': '无库存' };
// 秒杀抢券参数
const SK_API = API_MARK + '/markSeckill';
const SK_INTERVAL = 350;
const SK_LEAD = 400;
const SK_MAX_ATTEMPTS = 200;  // 单场最大尝试次数
const SK_MAX_WAIT = 300000;   // 距开抢超过该时长就不再干等(ms)，本次跳过
// 每天的秒杀下限（北京时间）：触发时刻早于它整块不执行；开抢时刻早于它的场次也不抢。cmcc_sk_min 可改，填 00:00 则不受限
const SK_MIN_OPEN_RAW = getEnv('cmcc_sk_min') || '11:00';
const SK_MIN_OPEN = hmToMinutes(SK_MIN_OPEN_RAW);
// 触达即终态的 redeem status：不再浪费请求
const SK_STOP = {
    PRIZE_NO_STOCK: '券已抢完',
    PRIZE_LIMIT_DAY: '当日中奖次数已用完',
    PRIZE_LIMIT_MONTH: '当月中奖次数已用完',
    PRIZE_RESTRIC_LIMIT: '活动期间中奖次数已达上限',
    WORK_ORDER_RESTRIC_LIMIT: '工单受限（多为"已领取过，限领一次"）',
};
// 与抓包完全一致的 App WebView UA（服务端校验 leadeon 标识）
const USER_AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.5.8/CMCCIT';


// 主函数
async function main() {
    if ($.userArr.length) {
        $.log(`\n🌀 找到 ${$.userArr.length} 个账号变量`);

        for (let i = 0; i < $.userArr.length; i++) {
            $.log(`\n----- 账号 [${i + 1}/${$.userArr.length}] 开始执行 -----\n`);

            // 初始化
            $.beforeMsgs = '';
            $.messages = [];
            $.user = $.userArr[i];

            await doSign($.user);

            // 账号信息作为该账号通知的开头
            if ($.beforeMsgs) $.beforeMsgs += '\n';
            $.beforeMsgs += `🔹 账号 中国移动${i + 1}: 尾号 ${phoneTail($.user)}`;
            $.messages.splice(0, 0, $.beforeMsgs), $.Messages = $.Messages.concat($.messages);
        }
        $.log(`\n----- 所有账号执行完成 -----\n`);
    } else {
        throw new Error('未找到 cmcc_data 变量 ❌');
    }
}

// 获取Cookie数据 (rewrite 抓取入口, 与头部 http-request 正则配套)
function GetCookie() {
    try {
        if ($request && $request.method === 'OPTIONS') return;

        const body = $.toObj($request.body) || {};
        // App 票据与 userCheckId 缺一不可，其余字段有默认值
        if (!body.token || !body.userCheckId) throw new Error('获取Cookie错误，值为空');

        const ua = ObjectKeys2LowerCase($request.headers)['user-agent'] || '';
        const old = $.userArr.find(e => e.userCheckId === body.userCheckId) || {};
        const newData = {
            'userName': `尾号 ${phoneTail({ userCheckId: body.userCheckId })}`,
            'token': body.token,
            'userCheckId': body.userCheckId,
            'userAgent': ua,
            'provinceCode': body.provinceCode || '',
            'cityCode': body.cityCode || '',
            'carrierOperator': body.carrierOperator || '',
            'appVersionCode': body.appVersionCode || '',
            // App 端 localStorage 里的 jwt 比旧缓存新，缺失时保留旧值
            'jwt': body.jwtToken || old.jwt || '',
            'jwt_first': old.jwt_first || Date.now(),
            // 重新抓包不该把当天"已签到"标记清掉，否则同日会再签一次；抢中记录同理，否则当天会重复打
            'signDay': old.signDay || '',
            // 大网 uid 由换票时写入（网关拿它签活动 uid），重抓不该把它清掉
            'sessionUid': old.sessionUid || '',
            'skWinDay': old.skWinDay || '',
            'skWinPrize': old.skWinPrize || '',
            'wedSkDay': old.wedSkDay || '',
        };

        const index = $.userArr.findIndex(e => e.userCheckId == newData.userCheckId);
        index !== -1 ? $.userArr[index] = newData : $.userArr.push(newData);
        const accountText = $.toStr($.userArr);
        $.setdata(accountText, 'cmcc_data');
        pushDaidai({ envs: [['cmcc_data', accountText]] });   // 账号凭证 → 面板环境变量（daidai_sync 同通道）
        $.Messages.push('🎉获取Cookie成功!');
        $.log('🎉获取Cookie成功!');
    } catch (e) {
        $.log('❌ Cookie获取失败'), $.log(e);
    }
}

// autoLogin 传参（密文 body + ua + x-qen）存进 cmcc_autologin_data，票据过期时交给 @tools.address 的 /api/cmcc/refresh 现换新票
function GetAutoLogin() {
    try {
        const req = $request || {};
        const body = req.body || '';
        if (!body) return;
        const h = ObjectKeys2LowerCase(req.headers || {});
        const autologin = { url: req.url, ua: h['user-agent'] || '', x_qen: h['x-qen'] || '14', body: String(body) };
        const old = $.getdata('cmcc_autologin_data');
        if (old && $.toObj(old, {}) && $.toObj(old, {}).body === autologin.body) {
            // 同值不重复写、不提醒；但加推送之前抓的老数据可能从没进过面板，这里仍补推一次（网关同值会自行跳过）
            pushDaidai({ envs: [['cmcc_autologin_data', old]] });
            $.log('[抓取] autoLogin 传参未变化，已同步呆呆（网关同值会跳过）');
            return;
        }
        autologin.capturedAt = new Date().toISOString();
        const loginText = $.toStr(autologin);
        $.setdata(loginText, 'cmcc_autologin_data');
        pushDaidai({ envs: [['cmcc_autologin_data', loginText]] });   // 换票凭证 → 面板环境变量（daidai_sync 同通道）
        $.Messages.push(`🎉已抓到 autoLogin 传参`);
        $.log('🎉已抓到 autoLogin 传参');
    } catch (e) {
        $.log('❌ autoLogin 传参获取失败'), $.log(e);
    }
}

// ZWRisk 决策引擎 (/mgt/decision-engine/udid/c1) 的回包按形状分流：
//   40 位左右的字母数字串 → 抽奖专用的 gr-risk-p3（页面存进 sessionStorage['risk-device-token']，只挂在 lottery/lottery 上）
//   72 位十六进制串       → 设备 cookie _zw_kvani5r（同一接口 status=-4 那次回的，真机每条 coc3 请求都带）
// 两者的 param 都由 App 原生 SDK 现算，脚本造不出 ⇒ 只能收割；同值不写、不重复提醒。
// c1 请求头里的 param(204 字符设备常量) 由 GetC1Param 的专用 http-request 挂钩收割（Qx 的 response hook 无请求头；
// Loon/Surge 的 response hook 里 $request 可用时会在此兜底，双保险）。
function GetRiskToken(res) {
    try {
        // 兜底：response 挂钩执行时若 $request 同级可用（Loon/Surge），顺手收一次 param（同值静默）
        const reqH = ObjectKeys2LowerCase((typeof $request !== 'undefined' && $request.headers) || {});
        const param = String(reqH['param'] || '').trim();
        if (param && $.getdata('cmcc_lucky3_c1_param') !== param) {
            $.setdata(param, 'cmcc_lucky3_c1_param');
            $.Messages.push(`🎉已抓到 c1 param（${param.length} 字符）→ cmcc_lucky3_c1_param（c1 复验用，设备常量）`);
            $.log(`🎉已抓到 c1 param（${param.length} 字符）`);
        }
        const j = $.toObj(String((res && res.body) || '')) || {};
        const data = String(j.data || '').trim();
        const isZw = /^[0-9a-f]{72}$/.test(data);
        const isP3 = !isZw && /^[0-9A-Za-z_-]{20,64}$/.test(data);
        const key = isZw ? 'cmcc_lucky3_zw' : isP3 ? 'cmcc_lucky3_risk_p3' : '';
        if (!key) return;
        if ($.getdata(key) === data) return;
        $.setdata(data, key);
        // 风控令牌是手机侧设备票，面板用不上，不同步呆呆（只在本地 boxjs 留着）
        const label = isZw ? '_zw_kvani5r' : 'gr-risk-p3';
        $.Messages.push(`🎉已抓到 ${label}（${data.length} 字符）→ ${key}`);
        $.log(`🎉已抓到 ${label}（${data.length} 字符）`);
    } catch (e) {
        $.log('❌ 风控令牌获取失败'), $.log(e);
    }
}

// 权益市场页（dev.coc.10086.cn/coc3/）请求头里那一整套 cookie：真机同一发抽奖请求带的就是这一串
//   _zw_kvani5r(72hex) / 9e4e5fa7244c6b6e_gdp_cs1·gio_id·user_key·user_id / User-Token        ← 设备身份 + 短命会话票
//   9e4e5fa7244c6b6e_gdp_sequence_ids·session_id·session_id_sent / JSESSIONID                ← 每个事件都在变
// 三层处理：整串一模一样→静默不写；只有易变项或 User-Token 变→写新值但不推送；设备身份变→写并推一条确认。
// JSESSIONID 收割时剔掉：抽奖链的 JSESSIONID 由 lottery 响应自己下发并逐发回带（真机就这形态），拿旧值反而串会话。
// User-Token 是 loginCheck 签的 30 分钟票（Max-Age=1800）：留着过期值不如实，所以发之前按抓取时刻判定，超期就当没有。

// —— c1 请求头 param 专用收割（独立 http-request 挂钩）——
// 2026-11-28 实证：c1 的 param 是设备常量（204 字符，跨包逐字节一致、跨天稳定），是 c1 复验(l3RefreshRiskP3)
//   的必需品。它只出现在 c1 的【请求头】，response 挂钩在 Quantumult X 拿不到请求头，所以单独加一条
//   http-request / script-request-header 挂钩到 yxfk 域；Loon/Surge 的 response 挂钩里 $request 可用时
//   GetRiskToken 也会顺带兜底收割（见下），双保险。
function GetC1Param(req) {
    try {
        const hs = ObjectKeys2LowerCase((req && req.headers) || {});
        const param = String(hs['param'] || '').trim();
        if (!param) return;
        const k = 'cmcc_lucky3_c1_param';
        if ($.getdata(k) === param) return;      // 同值静默
        $.setdata(param, k);
        $.Messages.push(`🎉已抓到 c1 param（${param.length} 字符）→ ${k}（设备常量，c1 复验用，跨天稳定）`);
        $.log(`🎉已抓到 c1 param（${param.length} 字符）`);
    } catch (e) {
        $.log('❌ c1 param 获取失败'), $.log(e);
    }
}

const L3_JAR_KEY = 'cmcc_lucky3_jar', L3_JAR_AT_KEY = 'cmcc_lucky3_jar_at', UT_TTL = 30 * 60 * 1000;
const splitJar = jar => String(jar || '').split(/;\s*/).filter(Boolean);
// "设备身份"那几项：换号/换机才会变；User-Token 与 GrowingIO 的计数/会话 id 都不算（不然每进一次页面都推一条）
const DEVICE_ITEM = /^(_zw_kvani5r|[\w]+_gdp_(cs1|gio_id|user_key)|gdp_user_id)=/;
const jarDevice = jar => splitJar(jar).filter(x => DEVICE_ITEM.test(x)).sort().join(';');
function GetCoc3Jar(req) {
    try {
        const hs = (req && req.headers) || {};
        // gr-risk-p3 是 ZWRisk 决策引擎给抽奖口现算的令牌，只挂在 lottery/lottery 请求头上（进页面抓不到，
        // 决策引擎进页面那次回的是 _zw_kvani5r）——App 真实抽奖请求路过这里时顺手收割，值是 App 自己抽成过的，必过风控
        const p3 = String(ObjectKeys2LowerCase(hs)['gr-risk-p3'] || '').trim();
        if (p3 && $.getdata('cmcc_lucky3_risk_p3') !== p3) {
            $.setdata(p3, 'cmcc_lucky3_risk_p3');
            $.Messages.push(`🎉已抓到 gr-risk-p3（${p3.length} 字符）→ cmcc_lucky3_risk_p3`);
            $.log(`🎉已抓到 gr-risk-p3（${p3.length} 字符）`);
        }
        const raw = String(hs.cookie || hs.Cookie || '');
        if (!raw || !/_zw_kvani5r=|User-Token=|gdp_user_id=/.test(raw)) return;
        const jar = splitJar(raw).filter(x => !/^JSESSIONID=/i.test(x)).join('; ');
        // ★ 单项提取：jar 里通常含 _zw_kvani5r，单独落 cmcc_lucky3_zw（boxjs 面板可见、无 jar 时可兜底拼 cookie）。
        //   放在整串去重(early return)之前——否则同样的 jar 第二次路过时 _zw 永远补不上。
        const zwKV = splitJar(raw).find(x => /^_zw_kvani5r=/.test(x));
        if (zwKV) {
            const zwVal = zwKV.slice('_zw_kvani5r='.length).trim();
            if (zwVal && /^[0-9a-f]{68,80}$/i.test(zwVal) && $.getdata('cmcc_lucky3_zw') !== zwVal) {
                $.setdata(zwVal, 'cmcc_lucky3_zw');
                $.Messages.push(`🎉已抓到 _zw_kvani5r（${zwVal.length} 字符）→ cmcc_lucky3_zw`);
                $.log(`🎉已抓到 _zw_kvani5r（${zwVal.length} 字符）`);
            }
        }
        const old = $.getdata(L3_JAR_KEY) || '';
        if (old === jar) return;                                  // 整串没变：静默
        const deviceChanged = jarDevice(old) !== jarDevice(jar);
        $.setdata(jar, L3_JAR_KEY);
        const ts = String(Date.now());
        $.setdata(ts, L3_JAR_AT_KEY);
        // 权益市场 cookie 是手机侧短命会话票，面板用不上，不同步呆呆
        if (deviceChanged) {
            $.Messages.push(`🎉已抓到权益市场 cookie（${splitJar(jar).length} 条 / ${jar.length} 字符）→ ${L3_JAR_KEY}`);
            $.log(`🎉已抓到权益市场 cookie（${splitJar(jar).length} 条，设备身份有变化）`);
        } else {
            $.log(`[抓取] 权益市场 cookie 已刷新（${splitJar(jar).length} 条，只变了会话票/事件计数，不另提醒）`);
        }
    } catch (e) {
        $.log('❌ 权益市场 cookie 获取失败'), $.log(e);
    }
}

// 任务: 建会话 → App 端签到 → (可选)连签奖励/AI豆任务/追剧领福利/周三充值日 → (可选)AI豆兑换 → (可选)抢券
// 三日签首轮签到成功即落本地确认记录，当天后续轮次整步跳过（清 cmcc_lucky3_state 可全盘重跑）；
// 当天主站签到完成后(user.signDay)的重跑仍跑抢券与放量窗口内的 AI豆兑换；
// 其它签到/领奖/任务/追剧/拼图不重复执行；本周已抢中的账号连抢券请求也不发
// 结果边产生边 $.log（say），通知内容仍攒在 lines 里最后一起推送
async function doSign(user) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    const today = $.time('yyyyMMdd');
    try {
        if (user.signDay === today) {
            // 三日签独立于主站签到：无本地确认记录时补签/核对/代抽，已有记录则 runLucky3 内部整步跳过
            if (RUN_LUCKY3) {
                try { lines.push(...await runLucky3(user)); }
                catch (e) { say(`[三日签] 失败: ${e.message || e}`); }
            }
            // 抢券前先过门控（本周已抢中 / 触发时刻未到）：不在窗口内连换票都不做，避免签到重跑白跑一条 SSO 链
            const alreadyWon = SECKILL && skWeekDone(user, Date.now());
            const dailySk = SECKILL && !alreadyWon && skWindowOpen();
            const wedSk = WED_SECKILL && beijingWeekday() === WED_DAY && user.wedSkDay !== today;
            const wedSkDone = WED_SECKILL && beijingWeekday() === WED_DAY && user.wedSkDay === today;
            // 周三场次先打（同一轮里它在前、兑换在后），打完再排兑换
            if (wedSk) {
                try {
                    lines.push(...await doWedSeckill(user));
                } catch (e) {
                    say(`[周三·秒杀] 失败: ${e.message || e}`);
                }
            }
            // 兑换按放量窗口自行取舍：只有落在窗口里的那一次定时会真打（07:58 那次）
            lines.push(...await runGoldAct(user, null));
            if (dailySk) {
                try {
                    lines.push(...await doSeckill(await exchangeSession(user), user));
                } catch (e) {
                    say(`[秒杀] 失败: ${e.message || e}`);
                }
            } else if (!wedSk) {
                say(`今日签到已完成，本次无抢券任务`);
                if (alreadyWon) $.log(`[秒杀] 本周已于 ${user.skWinDay.slice(4, 6)}-${user.skWinDay.slice(6, 8)} 抢到${user.skWinPrize ? `「${user.skWinPrize}」` : ''}，本周不再参与`);
                else if (SECKILL && !skWindowOpen()) $.log(`[秒杀] 触发时刻未到 ${SK_MIN_OPEN_RAW}，本次不执行`);
                if (wedSkDone) $.log('[周三·秒杀] 今天已执行过，本次不再打');
                else if (WED_SECKILL && beijingWeekday() !== WED_DAY) $.log('[周三·秒杀] 今天(北京时间)不是周三，本次跳过');
            }
            // 周六游戏中心 12 点才拓展奖池，而 00:58 那轮签到已完成、11:58 这轮走的就是本分支：
            // 这里只补抽奖（打卡/任务签到轮已做过），runSaturdayLottery 内部会在 11:5x 等到 12:00 开窗。
            // 门控到 11 点后：07:58 那轮距开窗还有 4 小时，连换票都不做，省一条 SSO 链
            if (RUN_SATURDAY && beijingWeekday() === SAT_DRAW_WEEKDAY && beijingHour() >= SAT_DRAW_HOUR - 1) {
                try {
                    lines.push(...await runSaturdayLottery(await exchangeSession(user, SAT_ENTRY)));
                } catch (e) {
                    say(`[周六·抽奖] 失败: ${e.message || e}`);
                }
            }
        } else {
            const opened = await openCtx(user);
            const ctx = opened.ctx;
            const statusData = opened.statusData;
            let acc = (statusData.userinfo || {}).accumulateTimes || '?';
            const signedToday = (statusData.markstatus || []).some(d => d.date === today && d.status === '1');
            $.log(`当前累计签到 ${acc} 天，App 端今日${signedToday ? '已签' : '未签'}`);

            if (signedToday) {
                say(markLine('App 端', false, `累计 ${acc} 天`));
            } else {
                const result = await doMark(ctx, today);
                const code = result && result.code, respMsg = (result && result.msg) || '', status = (result && result.status) || '';
                $.log(`domark 响应: code=${code} status=${status} msg=${respMsg}`);
                // HAVE_MARKED 是服务端幂等保护（重复签到返回该码），视为已签成功
                if (code === 'SUCCESS' || respMsg.includes('已签') || status === 'HAVE_MARKED') {
                    const prize = prizeText((result.data || {}).markPrize);
                    try {
                        acc = ((await queryMarkstatus(ctx)).userinfo || {}).accumulateTimes || acc;
                    } catch (e) { }
                    say(status === 'HAVE_MARKED'
                        ? markLine('App 端', false, `累计 ${acc} 天`, '', '服务端幂等')
                        : markLine('App 端', true, `累计 ${acc} 天`, prize,
                            !prize && status === 'PRIZE_NO_CONFIG' ? '今日无单日奖品(累计/连签奖励见下方领奖结果)' : ''));
                } else {
                    throw new Error(`App 端签到失败: ${code} / ${status} / ${respMsg}`);
                }
            }

            // 签到成功/已签即算当天闭环，抢券与任务失败下次执行仍会重试
            user.signDay = today;
            saveUsers();

            // 达标奖励不会随签到自动发放（App 是打开签到页弹窗时领），所以只要开了开关就查一遍：
            // 不能加 !signedToday 条件——当天已在 App 里签过、脚本没替它签的情形，正是奖励滞留不发放的那种
            if (CLAIM_AWARD) {
                try {
                    const latest = await queryMarkstatus(ctx);
                    if (!(latest.taskAwardChance || []).length) $.log('[领奖] 当前无可领取的累计/连签奖励');
                    lines.push(...await claimTaskAwards(ctx, latest));
                } catch (e) {
                    say(`[领奖] 尝试失败: ${e.message || e}`);
                }
            }

            lines.push(...await runExtraActs(user, ctx));

            // 周三场次先打，再排兑换（万一这天这次才是签到轮，顺序也一致）
            if (WED_SECKILL) {
                try {
                    lines.push(...await doWedSeckill(user));
                } catch (e) {
                    say(`[周三·秒杀] 失败: ${e.message || e}`);
                }
            }

            lines.push(...await runGoldAct(user, ctx));

            if (SECKILL) {
                try {
                    lines.push(...await doSeckill(ctx, user));
                } catch (e) {
                    say(`[秒杀] 失败: ${e.message || e}`);
                }
            }
        }
    } catch (e) {
        say(`❌ ${e.message || e}`);
    }
    $.messages = $.messages.concat(lines);
}

// 签到那一轮之后的独立活动：只在「本轮执行了签到」时跑（user.signDay 已是今天则整块跳过，
// 同一天补跑不会重复做任务）。AI豆兑换的 8 点卡点在 runGold 内部，所以抢兑要把定时
// 放在放量前 1~2 分钟，让同一轮先签到再等到开兑。
// ctx 由签到那轮传进来；传 null 时只在建会话才建（mark/task 体系与 AI豆兑换吃主站会话）。
async function runExtraActs(user, ctx) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    const useCtx = async () => ctx || (ctx = (await openCtx(user)).ctx);

    if (RUN_TASKS) {
        try {
            lines.push(...await doMarkTasks(await useCtx(), user));
        } catch (e) {
            say(`[任务] 失败: ${e.message || e}`);
        }
    }

    // 追剧领福利是独立活动页，自己换票；放在秒杀之前，免得被抢券的等待挤掉
    if (RUN_VIDEO) {
        try {
            lines.push(...await doVideoAct(user));
        } catch (e) {
            say(`[追剧] 失败: ${e.message || e}`);
        }
    }

    // 周六游戏中心同样是独立活动页，自己换票
    if (RUN_SATURDAY) {
        try {
            lines.push(...await doSaturdayAct(user));
        } catch (e) {
            say(`[周六] 失败: ${e.message || e}`);
        }
    }

    // AI豆苗养成记走 dev.coc.10086.cn 独立域+独立凭证(ticket 现签 phone 头)，与主站会话无关
    if (RUN_SEED) {
        try {
            lines.push(...await runSeed(user));
        } catch (e) {
            say(`[豆苗] 失败: ${e.message || e}`);
        }
    }

    // 幸运三日签与豆苗同网关同凭证，排在豆苗之后直接复用本次已现签好的 phone，不再多签一次；
    // 当天是否已签看本地确认记录：首轮落记录后，后续轮次 runLucky3 内部整步跳过
    if (RUN_LUCKY3) {
        try {
            lines.push(...await runLucky3(user));
        } catch (e) {
            say(`[三日签] 失败: ${e.message || e}`);
        }
    }

    // AI豆兑换不在这里：它绑放量窗口，由 runGoldAct 在两支各自调用

    // 周三充值日（hlwyxhdhub 的拼图抽奖）同样是独立活动页，自己换票
    if (RUN_WED) {
        try {
            lines.push(...await doWedAct(user));
        } catch (e) {
            say(`[周三] 失败: ${e.message || e}`);
        }
    }

    return lines;
}

// 建会话并查签到状态；首次若是会话问题，重建后再试一次
async function openCtx(user) {
    let ctx = await exchangeSession(user);
    for (let attempt = 1; ; attempt++) {
        try {
            return { ctx, statusData: await queryMarkstatus(ctx) };
        } catch (e) {
            if (attempt === 2) throw e;
            $.log(`会话异常(${e.message})，重建后重试`);
            ctx = await exchangeSession(user);
        }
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
            // 网关服务偶发抖动：和 code 服务一样最多试 3 次（1s/2s 退避）；214100/尾号不符这类终态直接收尾不浪费重试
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
            // 顺手把大网 uid 存进 cmcc_data：签到自身的请求不用它，它对应网关的 /api/cmcc/uid 与 /api/cmcc/usertoken
            const bigNetUid = String(r.sessionUid || ((/UID=([^;,\s]+)/.exec(String(r.token || '')) || [])[1] || ''));
            if (bigNetUid) user.sessionUid = bigNetUid;      // 旧版网关没回 sessionUid 字段时，仍从 token 串里抠
            if (r.provinceCode && !user.provinceCode) user.provinceCode = r.provinceCode;
            if (r.cityCode && !user.cityCode) user.cityCode = r.cityCode;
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
    const actUrl = entryUrl || `${BASE}/qwhdhub/qwhdmark/${ACTIVITY_ID}?channelId=${CHANNEL_ID}`;

    // ① 登录中转页，提取一次性 sid
    const page = await Request({ url: `${SSO_LOGIN}?dlwmh=true&actUrl=${encodeURIComponent(actUrl)}`, headers: baseHeaders(jar, ua), _respType: 'all', _timeout: 30000 });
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

    // ② 首选 jwt + App 票据同发（App 的真实形态）；没有票据时才退化成单发 jwt（多半会被拒，见上）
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
    // 不同 hub 落不同令牌名（qwhdhub → QWHD_SESSION_TOKEN，hlwyxhdhub → HLWHD_SESSION_TOKEN），同一 jwt 跨 hub 通用，故按后缀匹配
    if (!hasSessionToken(jar)) {
        // 部分环境不遵守"不跟随重定向"，302 上的 Set-Cookie 会被吞掉；此时交给 markstatus 判活
        const sc = (act && act.headers && (act.headers['set-cookie'] || act.headers['Set-Cookie'])) || '-';
        $.log(`未取得会话令牌: HTTP ${act && act.statusCode} cookies=[${Object.keys(jar).join(',')}] set-cookie=${$.toStr(sc, String(sc))}`.slice(0, 300));
    }

    return { jar, ua, referer: data.url };
}

async function queryMarkstatus(ctx) {
    const resp = await Request({ url: `${API_MARK}/mark31/markstatus`, method: 'post', headers: apiHeaders(ctx), body: {}, _timeout: 30000 });
    if (!resp || resp.code !== 'SUCCESS') {
        throw new Error(`markstatus 失败: ${resp && resp.code} ${resp && resp.msg}${hasSessionToken(ctx.jar) ? '' : '（环境未回传活动页 302 的 Set-Cookie，会话无法建立）'}`);
    }
    return resp.data || {};
}

async function doMark(ctx, date) {
    return await Request({ url: `${API_MARK}/mark31/domark`, method: 'post', headers: apiHeaders(ctx), body: { date }, _timeout: 30000 });
}

// 领取 taskAwardChance 里的累计/连签奖励（热门奖品可能回 PRIZE_NO_STOCK，属正常）
// 门槛达标后服务端不会自动发放，只把它放进 taskAwardChance；领成功后条目即从清单消失，天然幂等
async function claimTaskAwards(ctx, statusData) {
    // 任务ID -> 奖品名（可领清单条目自身 prize 为 null，只能去另外两个池子反查）
    const names = {};
    const pools = [statusData.taskAwardChance || [], statusData.accumulateTaskInfo || [], statusData.myTaskInfo || []];
    for (const pool of pools) {
        for (const t of pool) {
            const tid = t.id;
            if (!tid || names[tid]) continue;
            const name = (t.prize && t.prize.name) || t.lotteryText || t.prizeAlertText || '';
            if (name) names[tid] = name;
        }
    }

    const results = [];
    const say = t => { results.push(t); $.log(t); };
    for (const task of statusData.taskAwardChance || []) {
        const tid = task.id;
        if (!tid) continue;
        const bits = [];
        if (task.taskType === 'accumulate' && task.num) bits.push(`累计${task.num}签`);
        if (names[tid]) bits.push(names[tid]);
        const label = `任务${tid}` + (bits.length ? `（${bits.join('·')}）` : '');
        const resp = await Request({ url: `${API_MARK}/mark31/taskAward/${tid}`, method: 'post', headers: apiHeaders(ctx), body: {}, _timeout: 30000 });
        const d = (resp && resp.data) || {};
        // 成功时奖品名在响应 data 里（清单条目本身不带名字）；status 为空时回落到 code
        if (d.prizeName) {
            const unit = { FLOW: 'MB', FEE: '元' }[d.prizeCategory] || '';
            const amount = d.prizeValue ? `${d.prizeValue}${unit}` : '';
            say(`[领奖] ${label} 领到: ${d.prizeName}${amount ? `（${amount}）` : ''}`);
        } else {
            say(`[领奖] ${label}: ${(resp && (resp.status || resp.code)) || '?'} ${(resp && resp.msg) || ''}`);
        }
        await $.wait(randomInt(1000, 2000));
    }
    return results;
}

// AI豆任务失败黑名单：按账号记 taskId，连续 TASK_FAIL_MAX 次领不到奖就不再发请求，
// 记录满 TASK_FAIL_DAYS 天自动遗忘（任务条件可能已变）后重新尝试；一旦领奖成功立即清除。
const TASK_FAIL_KEY = 'cmcc_task_fail';
const TASK_FAIL_MAX = 2;
const TASK_FAIL_DAYS = Number(getEnv('cmcc_task_skip_days')) || 7;

function readTaskFails(user) {
    const store = $.toObj(getEnv(TASK_FAIL_KEY), {}) || {};
    const mine = store[user.userCheckId] || {};
    const expire = Number($.time('yyyyMMdd', Date.now() - TASK_FAIL_DAYS * 86400000));
    for (const tid of Object.keys(mine)) if (Number((mine[tid] || {}).d) < expire) delete mine[tid];
    return mine;
}

function writeTaskFails(user, fails) {
    const store = $.toObj(getEnv(TASK_FAIL_KEY), {}) || {};
    store[user.userCheckId] = fails;
    $.setdata($.toStr(store), TASK_FAIL_KEY);
}


async function doMarkTasks(ctx, user) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    const t0 = Date.now();
    const tl = await Request({ url: `${TASK_API}/taskList`, method: 'post', headers: apiHeaders(ctx), body: {}, _timeout: 30000 });
    if (!tl || tl.code !== 'SUCCESS') throw new Error(`taskList 失败: ${tl && tl.code} ${tl && tl.msg}`);
    const tasks = (tl.data || {}).tasks || [];
    const outside = t => t.taskClasifiName === '外部合作区';
    // 邀好友/助力类：要真实好友点开助力才算达标（whoCanAssist=1、totalTimes=3），补领也只会回
    // "分享任务发奖失败"，和外部合作区一样常驻跳过，不进黑名单也不发请求
    const invite = t => String(t.whoCanAssist) === '1' || /邀(请)?好友|助力/.test(t.taskName || '');
    const skip = t => outside(t) || invite(t);
    const todo = tasks.filter(t => t.status === 0 && t.taskId && !skip(t));
    const ext = tasks.filter(t => t.status === 0 && t.taskId && outside(t)).length;
    const inv = tasks.filter(t => t.taskId && invite(t) && !outside(t)).length;
    const fails = readTaskFails(user);
    const openCache = {};
    let done = 0, beans = 0, rejected = 0, errored = 0;

    // status=1 是"已完成待领奖"（上次握手中断或没来得及领），补领即可
    for (const t of tasks.filter(x => x.status === 1 && x.taskId && !skip(x))) {
        const label = t.taskName || t.taskId;
        const r = await taskAward(ctx, t.taskId);
        if (r.ok) {
            done++; beans += r.num;
            delete fails[t.taskId];
            $.log(`[任务] 补领 ${label}: ✅ ${r.num} AI豆`);
        } else {
            $.log(`[任务] 补领 ${label}: ⚠️ ${r.code} ${r.msg}`);
        }
        await $.wait(randomInt(200, 500));
    }

    const runnable = [], blocked = [];
    for (const t of todo) {
        (fails[t.taskId] && fails[t.taskId].c >= TASK_FAIL_MAX ? blocked : runnable).push(t);
    }
    $.log(`AI豆任务共 ${tasks.length} 个，待办 ${todo.length} 个(另有外部合作区 ${ext} 个、邀请助力 ${inv} 个不做)，黑名单跳过 ${blocked.length} 个，本次执行 ${runnable.length} 个`);
    if (!runnable.length) {
        if (blocked.length) $.log(`[任务] 待办全部在黑名单中，${TASK_FAIL_DAYS} 天内不再尝试`);
        if (done) say(`[任务] 补领 ${done} 个 +${beans} AI豆，耗时 ${elapsedSec(t0)}s`);
        writeTaskFails(user, fails);
        return lines;
    }

    for (const t of runnable) {
        const label = `${t.taskName || t.taskId}${t.awardNum ? `(+${t.awardNum}AI豆)` : ''}`;
        try {
            const r = await finishOneTask(ctx, t, user, openCache);
            if (r.ok) {
                done++; beans += r.num;
                delete fails[t.taskId];
                say(`[任务] ${label}: ✅ 已领 ${r.num} AI豆`);
            } else {
                rejected++;
                const f = fails[t.taskId] || { c: 0 };
                f.c += 1;
                f.d = $.time('yyyyMMdd');
                fails[t.taskId] = f;
                $.log(`[任务] ${label}: ⚠️ 未完成: ${r.code} ${r.msg}`);
            }
        } catch (e) {
            errored++;
            $.log(`[任务] ${label}: ❌ ${e.message || e}`);
        }
        await $.wait(randomInt(200, 600));
    }
    writeTaskFails(user, fails);

    const quiet = rejected ? `条件不足 ${rejected} 个` : '';
    if (quiet) $.log(`[任务] ${quiet}（逐条见上方日志，连续 ${TASK_FAIL_MAX} 次后不再尝试）`);
    say(`[任务] 完成 ${done} 个 +${beans} AI豆，耗时 ${elapsedSec(t0)}s${quiet ? `；条件不足 ${rejected} 个已折叠` : ''}${errored ? `；异常 ${errored} 个` : ''}${blocked.length ? `；黑名单已过滤 ${blocked.length} 个(${TASK_FAIL_DAYS} 天后重试)` : ''}`);
    return lines;
}

function elapsedSec(t0) {
    return ((Date.now() - t0) / 1000).toFixed(0);
}


async function finishOneTask(ctx, task, user, cache) {
    const tid = String(task.taskId);
    const info = await Request({ url: `${TASK_API}/taskInfo`, method: 'post', headers: apiHeaders(ctx), body: { taskId: tid }, _timeout: 30000 });
    const d = (info && info.data) || {};
    const taskType = String(d.taskType || '');
    const scan = Number(d.scanTime || 0);
    const ju = String(task.jumpUrl || '');
    const finish = ref => Request({
        url: `${TASK_API}/finishTask`, method: 'post',
        headers: ref ? Object.assign(apiHeaders(ctx), { referer: ref }) : apiHeaders(ctx),
        body: { taskId: tid, taskType }, _timeout: 30000,
    });

    // ① 开放平台任务：主站直接给 cToken 就在主站 openFinish；给 taskToken 就跨到 hlwyxhdhub 握手
    if (d.cToken) {
        const o = await Request({ url: `${API_MARK}/_pub/task/openFinish`, method: 'post', headers: apiHeaders(ctx), body: { cToken: d.cToken }, _timeout: 30000 });
        if (o && o.code === 'SUCCESS') return await taskAward(ctx, tid);
    } else if (d.taskToken) {
        if (await openHubHandshake(user, cache, String(d.taskToken), scan)) return await taskAward(ctx, tid);
    }

    // 浏览类(taskType=2)到访即完成，不上报（前置到访已在上一步省掉，交由领奖判定）
    if (taskType === '2') return await taskAward(ctx, tid);

    // ② finishTask 阶梯
    let fin = await finish();
    let code = (fin && fin.code) || 'NO_RESP', msg = (fin && fin.msg) || '';
    // 需真实关注公众号，代做不了，立即放弃不浪费重试
    if (code !== 'SUCCESS' && /公众号/.test(msg)) return { ok: false, code, msg: '需真实关注公众号' };
    if (code !== 'SUCCESS' && /^https:\/\//i.test(ju)) {
        await Request({ url: ju, headers: baseHeaders(ctx.jar, ctx.ua), _respType: 'all', _timeout: 20000 });
        if (scan) await $.wait((Math.min(scan, 15) + 1) * 1000);
        fin = await finish(ju);
        code = (fin && fin.code) || 'NO_RESP'; msg = (fin && fin.msg) || '';
    }
    // "特殊处理"兜底：jumpUrl 自带 taskToken 时先在 hlwyxhdhub 握手，成功再带目标页 Referer 重试
    if (code !== 'SUCCESS' && /特殊处理|openFinish/.test(msg) && /taskToken=/i.test(ju)) {
        const jt = (/taskToken=([^&]+)/i.exec(ju) || [])[1];
        if (await openHubHandshake(user, cache, jt, scan)) {
            fin = await finish(ju);
            code = (fin && fin.code) || 'NO_RESP'; msg = (fin && fin.msg) || '';
        }
    }
    if (code !== 'SUCCESS') return { ok: false, code, msg };
    return await taskAward(ctx, tid);
}

// 领奖：AI豆实际到手数以响应 awardNum 为准
async function taskAward(ctx, tid) {
    const aw = await Request({ url: `${TASK_API}/getTaskAward`, method: 'post', headers: apiHeaders(ctx), body: { taskId: String(tid) }, _timeout: 30000 });
    if (aw && aw.code === 'SUCCESS') return { ok: true, num: Number((aw.data || {}).awardNum) || 0 };
    return { ok: false, code: (aw && aw.code) || 'NO_RESP', msg: (aw && aw.msg) || '' };
}

// hlwyxhdhub 开放平台握手：
// getOneTaskInfo 取 cToken → 停留 scanTime → openFinish；成功后由调用方回主站领奖
async function openHubHandshake(user, cache, jt, scan) {
    if (!jt) return false;
    let octx = null;
    try {
        octx = await openHubSession(user, cache);
    } catch (e) {
        $.log(`[握手] 换票失败: ${e.message || e}`);
        return false;
    }
    const info = await Request({ url: `${OPEN_TASK_API}/getOneTaskInfo`, method: 'post', headers: apiHeaders(octx), body: { jtToken: jt }, _timeout: 30000 });
    const d = (info && info.data) || {};
    if (!d.cToken) {
        $.log(`[握手] getOneTaskInfo 未回 cToken: ${info && info.code} ${info && info.msg || ''}`);
        return false;
    }
    await $.wait((Number(d.scanTime || scan || 0) + 1) * 1000);
    const fin = await Request({ url: `${OPEN_TASK_API}/openFinish`, method: 'post', headers: apiHeaders(octx), body: { cToken: d.cToken }, _timeout: 30000 });
    $.log(`[握手] hlwyxhdhub openFinish: ${fin && fin.code} ${fin && fin.msg || ''}`);
    return !!(fin && fin.code === 'SUCCESS');
}

// 握手会话整轮复用（cache 传同一个对象）：换一次票要跑完整 SSO 链，逐任务换既慢又容易当日被限频；
// 换票失败退避重试一次。jwt 是账号级凭证，跨 hub 换票不消耗 App 票据
async function openHubSession(user, cache) {
    if (cache.ctx) return cache.ctx;
    let last = null;
    for (const w of [0, 3000]) {
        if (w) await $.wait(w);
        try {
            cache.ctx = await exchangeSession(user, OPEN_TASK_ENTRY);
            $.log('[握手] hlwyxhdhub 会话已建立，本轮复用');
            return cache.ctx;
        } catch (e) {
            last = e;
        }
    }
    throw last;
}

// ---------- 追剧领福利（diy-client 1126082530）----------

// 独立活动：换该活动页会话 → 每日打卡 → diyTask 任务(挣抽奖次数) → 视频日任务(挣抽奖次数) → 抽奖
// 返回结果行，由 main() 拼进本账号通知
async function doVideoAct(user) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    try {
        const ctx = await exchangeSession(user, VIDEO_ENTRY);
        say(`[追剧] ${await videoSign(ctx)}`);
        lines.push(...await runDiyTasks(ctx));
        lines.push(...await runVideoDay(ctx));
        lines.push(...await runDiyLottery(ctx));
    } catch (e) {
        say(`[追剧] 失败: ${e.message || e}`);
    }
    return lines;
}

// 每日打卡：querySignStatus 判今天，doSign 与状态查询同为 GET 无 body
async function videoSign(ctx) {
    const st = ((await Request({ url: `${VIDEO_SIGN_API}/querySignStatus`, headers: apiHeaders(ctx), _timeout: 30000 })) || {}).data || {};
    if (st.todaySignFlag === '1') return `今日已打卡（连签 ${st.signDays || 0} 天）`;
    const r = await Request({ url: `${VIDEO_SIGN_API}/doSign`, headers: apiHeaders(ctx), _timeout: 30000 });
    const msg = (r && r.msg) || '';
    if (!r || (r.code !== 'SUCCESS' && !msg.includes('已签'))) {
        throw new Error(`打卡失败: ${r && r.code} ${msg}${hasSessionToken(ctx.jar) ? '' : '（环境未回传活动页 302 的 Set-Cookie，会话无法建立）'}`);
    }
    const rd = r.data || {};
    $.log(`[追剧] doSign data=${$.toStr(rd, '{}').slice(0, 200)}`);
    // doSign 不回连签天数，重查状态取准确值
    let days = '';
    try {
        const after = ((await Request({ url: `${VIDEO_SIGN_API}/querySignStatus`, headers: apiHeaders(ctx), _timeout: 30000 })) || {}).data || {};
        if (after.signDays != null) days = `（连签 ${after.signDays} 天）`;
    } catch (e) { }
    const prize = prizeText(rd.lotteryPrize || rd.prize);
    return `打卡成功${days}${prize ? `，获得: ${prize}` : ''}`;
}

// diyTask 代币任务：UNDO 任务 POST finish 即发奖（服务端不校验真实到访，browse/share 等类型通吃）
// 逐条只进日志，通知留一行汇总
async function runDiyTasks(ctx, component = VIDEO_COMPONENT, tag = '追剧·任务') {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    const resp = await Request({ url: `${DIY_TASK_API}/list/${component}`, headers: apiHeaders(ctx), _timeout: 30000 });
    if (!resp || resp.code !== 'SUCCESS') throw new Error(`任务清单获取失败: ${resp && resp.code} ${resp && resp.msg}`);
    const tasks = resp.data || [];
    const todo = tasks.filter(t => t.taskStage === 'UNDO' && t.taskId);
    $.log(`[${tag}] 共 ${tasks.length} 个，待办 ${todo.length} 个`);
    if (!todo.length) return lines;

    let done = 0;
    for (const t of todo) {
        const fin = await Request({ url: `${DIY_TASK_API}/finish/${t.taskId}`, method: 'post', headers: apiHeaders(ctx), body: {}, _timeout: 30000 });
        // 复查清单：完成后任务可能直接移出列表，"消失"也算成功
        const chk = await Request({ url: `${DIY_TASK_API}/list/${component}`, headers: apiHeaders(ctx), _timeout: 30000 });
        const cur = ((chk && chk.data) || []).find(x => x.taskId === t.taskId);
        const ok = !cur || cur.taskStage === 'DONE';
        $.log(`[${tag}] ${t.name || t.taskId}: ${ok ? '✅ 完成' : `⚠️ finish=${fin && fin.code} ${(fin && fin.msg) || ''}`}`);
        if (ok) done++;
        await $.wait(randomInt(1000, 2500));
    }
    say(`[${tag}] 待办 ${todo.length} 个，完成 ${done} 个`);
    return lines;
}

// 该活动抽奖次数余额（任务与视频任务挣的都是它）；查不到返回 null，只用于前后对比
async function lotteryRemain(ctx) {
    const r = await Request({ url: `${DIY_LOTTERY_API}/period/remain/${VIDEO_COMPONENT}`, method: 'post', headers: apiHeaders(ctx), _timeout: 30000 });
    if (!r || r.code !== 'SUCCESS') return null;
    return Number((r.data || {}).remain) || 0;
}

// ---------- 周六游戏中心（diy-client 1126086939）----------

// 独立活动页：自己换票 → 每日打卡 → 代币任务(挣游戏币) → 游戏币抽奖（窗口内才消耗）
async function doSaturdayAct(user) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    try {
        const ctx = await exchangeSession(user, SAT_ENTRY);
        say(`[周六] ${await satSign(ctx)}`);
        lines.push(...await runDiyTasks(ctx, SAT_COMPONENT, '周六·任务'));
        lines.push(...await runSaturdayLottery(ctx));
    } catch (e) {
        say(`[周六] 失败: ${e.message || e}`);
    }
    return lines;
}

// 打卡：getClockInStatus 是 POST 且无 body；"已签"既看 data.signed 也看文案（服务端两处都回过）
async function satSign(ctx) {
    const q = (await Request({ url: `${SAT_API}/getClockInStatus`, method: 'post', headers: apiHeaders(ctx), body: {}, _timeout: 30000 })) || {};
    const d = q.data || {};
    if (d.signed || (d.message || '').includes('已签到') || (q.msg || '').includes('已签到')) return `今日已打卡${d.continuousDays != null ? `（连签 ${d.continuousDays} 天）` : ''}`;
    const r = (await Request({ url: `${SAT_API}/clockIn`, method: 'post', headers: apiHeaders(ctx), body: {}, _timeout: 30000 })) || {};
    const msg = r.msg || '';
    if (r.code !== 'SUCCESS' && !msg.includes('已签')) {
        throw new Error(`打卡失败: ${r.code} ${msg}${hasSessionToken(ctx.jar) ? '' : '（环境未回传活动页 302 的 Set-Cookie，会话无法建立）'}`);
    }
    $.log(`[周六] clockIn data=${$.toStr(r.data || {}, '{}').slice(0, 200)}`);
    return `打卡成功${msg && msg !== '成功' ? `（${msg}）` : ''}`;
}

// 游戏币抽奖：钱包余额 remainGameVal、每次 10 币，另受服务端下发的 remain 上限约束；
// 只有周六 12:00 起奖池才拓展，其余日子只报余额不消耗。
// 11:5x 这轮不再是"未到窗口直接跳过"，而是等到 12:00 开窗再抽（定时只有 0/7/11 点，12 点后没有单独一轮）；
// 未中奖也不再提前退出：把剩余次数按更长的间隔抽完，避免奖池被抽空后连发被风控
async function runSaturdayLottery(ctx) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    const budget = Date.now() + SAT_DRAW_BUDGET_MS;   // 本轮总预算：等开窗 + 抽奖都算在内
    const rem = await Request({ url: `${DIY_LOTTERY_API}/period/remain/${SAT_COMPONENT}`, method: 'post', headers: apiHeaders(ctx), _timeout: 30000 });
    if (!rem || rem.code !== 'SUCCESS') throw new Error(`抽奖余额查询失败: ${rem && rem.code} ${rem && rem.msg}`);
    const d = rem.data || {};
    const coins = Number(d.remainGameVal) || 0;
    const cap = d.remain == null ? null : Number(d.remain);
    let n = Math.floor(coins / SAT_COIN_COST);
    if (cap != null) n = Math.min(n, cap);
    const head = `游戏币 ${coins}${cap != null ? `（服务端上限 ${cap} 次）` : ''}，${SAT_COIN_COST} 币/次 → 可抽 ${n} 次`;
    if (!n) { $.log(`[周六·抽奖] ${head}`); return lines; }
    if (beijingWeekday() !== SAT_DRAW_WEEKDAY) {
        say(`[周六·抽奖] ${head}；今天(北京时间)不是周六，奖池未拓展，本次不消耗`);
        return lines;
    }
    // 周六但未到 12:00：能等就等到开窗，等太久（定时不在 11 点附近）就本轮放弃
    const waitMs = msToSatDrawOpen(Date.now());
    if (waitMs > 0) {
        if (waitMs > SAT_DRAW_WAIT_MAX_MS) {
            say(`[周六·抽奖] ${head}；未到窗口（周六 ${SAT_DRAW_HOUR}:00 起，还有 ${(waitMs / 60000).toFixed(0)} 分钟，超过等待上限 ${SAT_DRAW_WAIT_MAX_MS / 60000} 分钟），本次不消耗`);
            return lines;
        }
        say(`[周六·抽奖] ${head}；距 ${SAT_DRAW_HOUR}:00 奖池拓展还有 ${Math.ceil(waitMs / 1000)} 秒，等到开窗再抽`);
        const deadline = Math.min(Date.now() + waitMs, budget);
        while (deadline - Date.now() > 0) await $.wait(Math.min(8000, deadline - Date.now()));
        await $.wait(randomInt(800, 2000));   // 开窗后轻微抖动，别卡在 00 秒整
    }

    say(`[周六·抽奖] ${head}，窗口内开始消耗`);
    const prizes = [];
    let drawn = 0, missed = 0, aborted = '';
    for (let i = 0; i < n; i++) {
        // 预算用尽就收尾（结果已抽的照常生效），不硬撑到 Loon 的 600s 掐断，至少能推一条摘要
        if (Date.now() > budget) { aborted = '本轮时间预算用尽，余下次数下轮/手动再抽'; break; }
        const r = await Request({ url: `${DIY_LOTTERY_API}/lotterySafely/${SAT_COMPONENT}`, headers: apiHeaders(ctx), _timeout: 30000 });
        drawn++;
        const won = r && r.code === 'SUCCESS' && (Array.isArray(r.data) ? r.data[0] : null);
        if (won) prizes.push(won.prizeName || '?');
        else if (r && (r.code === 'SUCCESS' || r.code === 'NOT_WON')) {
            missed++;
            $.log(`[周六·抽奖] 第${drawn}次 未中奖，间隔后继续（还剩 ${n - drawn} 次）`);
        } else { aborted = `${r && r.code} ${(r && r.msg) || ''}`; break; }
        if (drawn < n) {
            const gap = won ? randomInt(...SAT_DRAW_GAP) : randomInt(...SAT_MISS_GAP);
            await $.wait(gap);
        }
    }
    say(`[周六·抽奖] 已抽 ${drawn}/${n} 次${prizes.length ? `，中奖: ${prizes.join(' / ')}` : ''}${missed ? `，其中 ${missed} 次未中` : ''}${aborted ? `，中断于 ${aborted}` : ''}`);
    return lines;
}

// 视频站头：cmlive 与 qwhdhub 是两套会话，这里绝不带主站 Cookie，只带视频站自己的 JWT
function cmliveHeaders(referer, jwt) {
    const h = {
        accept: 'application/json, text/plain, */*',
        origin: 'https://v.cmcc-cs.cn',
        referer: referer,
        'x-requested-with': 'XMLHttpRequest',
        'user-agent': USER_AGENT,
        'accept-language': 'zh-CN,zh-Hans;q=0.9',
    };
    if (jwt) h.authorization = jwt;
    return h;
}

// QWHD 会话 → getYDRZToken 票据 → cmpassLoginByCmToken 换视频站 JWT（全自动，无需抓包凭证）
async function openCmliveSession(ctx) {
    const r = await Request({ url: `${BASE}/qwhdhub/user/getYDRZToken?targetSourceId=${CMLIVE_SOURCE_ID}`, headers: apiHeaders(ctx), _timeout: 30000 });
    const ydrz = r && r.data;
    if (!ydrz || typeof ydrz !== 'string') { $.log(`[追剧·视频] YDRZ 取票为空(code=${r && r.code} ${(r && r.msg) || ''})，sourceId=${CMLIVE_SOURCE_ID}`); return ''; }
    const l = await Request({ url: `${CMLIVE_BASE}/user/auth/cmpassLoginByCmToken`, method: 'post', headers: cmliveHeaders(CMLIVE_REFERER, ''), body: { cmpassToken: ydrz }, _timeout: 30000 });
    const jwt = l && typeof l.object === 'string' ? l.object : '';
    if (!l || String(l.rtnCode) !== '0' || !jwt) { $.log(`[追剧·视频] 视频站登录被拒: ${l && l.rtnCode} ${(l && l.rtnMsg) || ''}`); return ''; }
    $.log('[追剧·视频] 视频站 JWT 已换取（cmpassLoginByCmToken）');
    return jwt;
}

async function cmliveGet(jwt, path, params, referer) {
    const q = Object.keys(params).map(k => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`).join('&');
    try {
        return (await Request({ url: `${CMLIVE_BASE}${path}?${q}`, headers: cmliveHeaders(referer, jwt), _timeout: 30000 })) || {};
    } catch (e) {
        return { rtnCode: 'NETWORK_ERROR', rtnMsg: String((e && e.message) || e) };
    }
}

// 从清单里筛今日可做的视频任务：周日会下发「视频周日1/2」两个独立任务(各 maxPerDay=1)，
// 其余时间 1 个；按 taskStage/todayRemain/earnOpportunity 自适应，不写死任务 ID
function videoTasks(data) {
    const todo = ((data || {}).undoTodayTaskList || []).filter(t => t.taskStage === 'UNDO'
        && Number(t.todayRemain || 0) > 0 && Number(t.earnOpportunity || 0) > 0);
    let video = todo.filter(t => /视频/.test(`${t.name || ''}${t.description || ''}`) || /cmlive/.test(String(t.url || '')));
    if (!video.length && todo.length === 1) video = todo;   // 服务端改名后只剩一个待办，按视频任务处理
    return video;
}

async function queryVideoTaskList(ctx) {
    return await Request({ url: `${VIDEO_TASK_API}/queryDiyVideoTask`, headers: apiHeaders(ctx), _timeout: 30000 });
}

// 单个视频任务：登记浏览入口 → getFiveMinuteTaskInfo 取 cToken → fiveMinuteTaskFinish 上报
// 拿到 cToken 即可上报，不必等前端 300s 倒计时
async function completeVideoTask(ctx, jwt, task) {
    const name = task.name || '看精彩视频';
    let jt = String(task.param || '');
    if (!/^QWHD_/.test(jt) && task.taskId) jt = 'QWHD_' + task.taskId;
    if (!jt) return { ok: false, msg: `${name} 缺少 jtToken` };

    const turl = String(task.url || '');
    if (turl) {
        const target = turl.startsWith('/') ? BASE + turl : turl;
        try {
            assertSafeUrl(target);
            await Request({ url: target, headers: apiHeaders(ctx), _respType: 'all', followRedirect: false, _timeout: 30000 });
        } catch (e) { $.log(`[追剧·视频] startBrowse 失败（不阻断）: ${(e && e.message) || e}`); }
    }

    const ref = CMLIVE_REFERER + '&jtToken=' + encodeURIComponent(jt);
    const info = await cmliveGet(jwt, '/advert/lottery/getFiveMinuteTaskInfo', { token: jt }, ref);
    const obj = info.object || {};
    const d = obj.data || {};
    if (String(info.rtnCode) !== '0' || obj.code !== 'SUCCESS' || !Object.keys(d).length)
        return { ok: false, msg: `${name} 领取失败: ${info.rtnCode} ${obj.msg || info.rtnMsg || ''}` };
    const status = String(d.status || '');
    // status=0 表示服务端已记完成（上次跑过或 App 里做过），不再重复上报
    if (status === '0') return { ok: true, already: true, msg: `${name} 已完成（${d.finishDesc || '奖励已发放'}）` };
    if (status !== '1') return { ok: false, msg: `${name} 状态异常（status=${status || '空'}）` };
    const ctoken = d.cToken || '';
    if (!ctoken) return { ok: false, msg: `${name} 未下发 cToken` };

    const fin = await cmliveGet(jwt, '/advert/lottery/fiveMinuteTaskFinish', { token: ctoken }, ref);
    const fobj = fin.object || {};
    if (String(fin.rtnCode) !== '0' || !fobj.data) return { ok: false, msg: `${name} 上报失败: ${fin.rtnCode} ${fobj.msg || fin.rtnMsg || ''}` };
    return { ok: true, msg: `${name} 完成` };
}

// 视频日任务：每完成一个 +1 抽奖机会（每周上限 8 次，周日可做 2 次）
// 每轮重新拉清单（完成一个才放出下一个），最多 5 轮防异常循环
async function runVideoDay(ctx) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    const first = await queryVideoTaskList(ctx);
    if (!first || first.code !== 'SUCCESS') { $.log(`[追剧·视频] 清单获取失败: ${first && first.code} ${first && first.msg || ''}`); return lines; }
    if (!videoTasks(first.data).length) { $.log('[追剧·视频] 今日已完成（或已到上限）'); return lines; }

    const jwt = await openCmliveSession(ctx);
    if (!jwt) { say('[追剧·视频] 失败：视频站登录未成功'); return lines; }

    const before = await lotteryRemain(ctx);
    const results = [];
    let done = 0;
    for (let round = 0; round < 5; round++) {
        const r = await queryVideoTaskList(ctx);
        if (!r || r.code !== 'SUCCESS') { results.push(`清单刷新失败: ${r && r.msg}`); break; }
        const list = videoTasks(r.data);
        if (!list.length) break;
        const one = await completeVideoTask(ctx, jwt, list[0]);
        results.push((one.ok ? '✓ ' : '✗ ') + one.msg);
        if (!one.ok || one.already) break;   // 已完成的直接收工，不白耗轮次
        done++;
        await $.wait(randomInt(900, 1600));
    }
    const after = await lotteryRemain(ctx);
    const add = (before != null && after != null && after > before) ? `（抽奖次数 ${before}→${after}）` : '';
    if (done) say(`[追剧·视频] 完成 ${done} 次${add}`);
    $.log(`[追剧·视频] 明细: ${results.join('；') || '今日已完成'}`);
    return lines;
}

// diyLottery 抽奖：remain 是可用次数（1 次/抽，由任务挣得）。服务端仅周日开放消耗，
// 且次数过期作废 → 周日抽满(未中奖也继续)，其余日子只记日志不消耗
async function runDiyLottery(ctx) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    const rem = await Request({ url: `${DIY_LOTTERY_API}/period/remain/${VIDEO_COMPONENT}`, method: 'post', headers: apiHeaders(ctx), _timeout: 30000 });
    if (!rem || rem.code !== 'SUCCESS') throw new Error(`抽奖余额查询失败: ${rem && rem.code} ${rem && rem.msg}`);
    const remain = Number((rem.data || {}).remain) || 0;
    if (!remain) { $.log('[追剧·抽奖] 可用次数 0，无需抽奖'); return lines; }
    if (beijingWeekday() !== VIDEO_DRAW_WEEKDAY) { $.log(`[追剧·抽奖] 有 ${remain} 次，未到开放日(周日)，本次不消耗`); return lines; }

    $.log(`[追剧·抽奖] 余额 ${remain} 次，开始消耗`);
    const prizes = [];
    let drawn = 0, aborted = '';
    for (let i = 0; i < remain; i++) {
        const r = await Request({ url: `${DIY_LOTTERY_API}/lotterySafely/${VIDEO_COMPONENT}`, headers: apiHeaders(ctx), _timeout: 30000 });
        drawn++;
        const won = r && r.code === 'SUCCESS' && (Array.isArray(r.data) ? r.data[0] : null);
        if (won) prizes.push(won.prizeName || '?');
        else if (r && (r.code === 'SUCCESS' || r.code === 'NOT_WON')) $.log(`[追剧·抽奖] 第${drawn}次 未中奖`);
        else { aborted = `${r && r.code} ${r && r.msg || ''}`; break; }
        await $.wait(randomInt(1200, 2800));
    }
    say(`[追剧·抽奖] 已抽 ${drawn}/${remain} 次${prizes.length ? `，中奖: ${prizes.join(' / ')}` : ''}${aborted ? `，中断于 ${aborted}` : ''}`);
    return lines;
}

// 北京时间星期（不依赖设备时区）：周日=0
function beijingWeekday() {
    return new Date(Date.now() + 8 * 3600000).getUTCDay();
}

// 北京时间小时（0-23），用于按整点开窗的活动（周六游戏中心 12 点拓展奖池）
function beijingHour() {
    return new Date(Date.now() + 8 * 3600000).getUTCHours();
}

// 距周六 12:00 奖池拓展的毫秒数：已开窗返回 0，未开窗返回剩余毫秒（当天不是周六时也不会调用）
function msToSatDrawOpen(ms) {
    const d = new Date(ms + 8 * 3600000);
    const nowMin = d.getUTCHours() * 60 + d.getUTCMinutes();
    const openMin = SAT_DRAW_HOUR * 60;
    if (nowMin >= openMin) return 0;
    return (openMin - nowMin) * 60000 - d.getUTCSeconds() * 1000 - d.getUTCMilliseconds();
}

// 北京时间「当天的第几分钟」，用于按时刻筛场次
function beijingMinuteOfDay(ms) {
    const d = new Date(ms + 8 * 3600000);
    return d.getUTCHours() * 60 + d.getUTCMinutes();
}

// 北京时间日期 yyyyMMdd，用于记抢中那期的日期
function beijingDate(ms) {
    const d = new Date(ms + 8 * 3600000), p = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`;
}

// yyyy-MM-dd 的前一天（纯日期加减，不受设备时区影响），用于「昨天记过数、今天多一天」的判据
function ymdPrevDay(ymd) {
    const d = new Date(Date.parse(`${ymd}T00:00:00Z`) - 86400000), p = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}

// 该时刻所在「周」的键(周一的 yyyyMMdd，北京时间)——秒杀的期是按周算的，一周内多场只算一期
function beijingWeekKey(ms) {
    const d = new Date(ms + 8 * 3600000);
    d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
    const p = n => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`;
}

function weekKeyOfYmd(ymd) {
    if (!/^\d{8}$/.test(String(ymd || ''))) return '';
    return beijingWeekKey(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(4, 6)) - 1, Number(ymd.slice(6, 8)), 4, 0, 0));
}

// 抢中的那一周还没过完 → 本周其余场次都不打
function skWeekDone(user, ms) {
    const w = weekKeyOfYmd(user.skWinDay);
    return !!w && w === beijingWeekKey(ms);
}

function hmToMinutes(s) {
    const p = String(s).split(':');
    return (Number(p[0]) || 0) * 60 + (Number(p[1]) || 0);
}

// 每天的秒杀是否该执行：触发时刻（北京时间）不早于 cmcc_sk_min
function skWindowOpen() {
    return beijingMinuteOfDay(Date.now()) >= SK_MIN_OPEN;
}

// ---------- coc3 权益市场（dev.coc.10086.cn，豆苗与幸运三日签共用）----------

// 该域只认请求头 phone，绝不带主站 Cookie；channelCode/wtAc 是活动侧固定标识
function coc3Headers(cred, referer = SEED_PAGE_URL) {
    return {
        'user-agent': USER_AGENT,
        accept: 'application/json, text/plain, */*',
        'content-type': 'application/json;charset=utf-8',
        origin: 'https://dev.coc.10086.cn',
        referer,
        phone: cred,
        'accept-language': 'zh-CN,zh-Hans;q=0.9',
    };
}

// 统一 POST；网关偶发非 JSON 或网络抖动按失败结构返回，不抛异常（网络错误重试一次）
async function coc3Post(cred, path, body, referer = SEED_PAGE_URL, extraHeaders = null, wantResp = false, httpTimeout = 0) {
    const mutating = /\/(?:accumulateSign|lottery)$/.test(path);
    for (const retry of mutating ? [1000] : [0, 1000]) {
        try {
            const r = await Request({ url: `${SEED_BASE}${path}`, method: 'post', headers: Object.assign(coc3Headers(cred, referer), extraHeaders || {}), body: body || {}, _respType: wantResp ? 'all' : 'body', _timeout: httpTimeout || 30000, _httpTimeout: httpTimeout || undefined });
            if (!r) return wantResp ? { json: { resultCode: 'NO_RESP', msg: '响应非 JSON' }, resp: null } : { resultCode: 'NO_RESP', msg: '响应非 JSON' };
            return wantResp ? { json: $.toObj(r.body, {}) || {}, resp: r } : r;
        } catch (e) {
            if (!retry) { await $.wait(1000); continue; }
            return wantResp ? { json: { resultCode: 'NETWORK_ERROR', msg: String((e && e.message) || e) }, resp: null } : { resultCode: 'NETWORK_ERROR', msg: String((e && e.message) || e) };
        }
    }
    return wantResp ? { json: { resultCode: 'NETWORK_ERROR', msg: 'unreachable' }, resp: null } : { resultCode: 'NETWORK_ERROR', msg: 'unreachable' };
}

// 从响应头里挑一条 cookie 的值：各端 set-cookie 形态不一（数组 / 逗号拼接串），且逗号串里还混着其它 cookie
function pickSetCookie(headers, name) {
    const raw = headers && (headers['set-cookie'] || headers['Set-Cookie']);
    if (!raw) return '';
    const items = [];
    for (const one of Array.isArray(raw) ? raw : String(raw).split(/,(?=\s*[A-Za-z0-9_.-]+=)/)) {
        for (const kv of String(one).split(';')) {
            const i = kv.indexOf('=');
            if (i > 0 && kv.slice(0, i).trim() === name) items.push(kv.slice(i + 1).trim());
        }
    }
    return items.length ? items[items.length - 1] : '';
}

// 凭证身份：只记长度与尾 4 位，不存明文，用于检测 coc3_phone 被更换
function seedCredSig(cred) { return `${String(cred).length}:${String(cred).slice(-4)}`; }

function coc3Uuid() {
    const h = n => Array.from({ length: n }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
    return `${h(8)}-${h(4)}-4${h(3)}-8${h(3)}-${h(12)}`;
}

// 任务跳转 URL 里的目标页短路径：.../online/yidongaini?x → yidongaini
function seedTargetKey(task) {
    return (/\/online\/([^/?#]+)/.exec(String(task.unfinishRedirectUrl || '')) || [])[1] || '';
}

function seedAge(sec) {
    sec = Math.max(0, Math.floor(sec));
    if (sec < 60) return '不到 1 分钟';
    const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
    if (d) return `${d} 天 ${h} 小时`;
    if (h) return `${h} 小时 ${m} 分钟`;
    return `${m} 分钟`;
}

// 「今天已签」的判据分两套（cfg.countAsSigned）：
//  · 豆苗沿用上游的保守判断：首次见到 count>0 就当今天签过（不打断连签，宁可少签一次）
//  · 幸运三日签是「当月累签」，count>0 只说明这个月签过、不代表今天签过 ⇒ 只认本地记录，
//    外加「昨天记过数、今天多了一天」这一条实证判据（隔多日没跑时不做保守跳过，照签，服务端会回已签）
// 返回 { line, count }：count 是本次判断后的当月累签天数，取不到状态时为 null
async function coc3Sign(cred, state, today, cfg) {
    if (!cfg.countAsSigned) return l3Sign(cred, state, today, cfg);
    const info = await coc3Post(cred, '/cmpp-manage/task/getTaskSignInfo', cfg.infoBody, cfg.referer);
    if (info.resultCode !== 0) return { line: `签到信息获取失败: ${info.resultCode} ${info.msg || ''}`, count: null };
    const count = Number(((info.data || {}).accumulateCount) || 0);
    const prev = state.countSeen;
    const seen = c => { state.countSeen = { d: today, c }; };
    if (state.signDate === today) { seen(count); return { line: '今日已签到（本地记录），跳过', count }; }
    if (cfg.countAsSigned) {
        if (state.signCount != null && count > Number(state.signCount)) {
            state.signDate = today; state.signCount = count; seen(count);
            return { line: '今日已签到（签到天数已增加），跳过', count };
        }
        if (state.signCount == null && count > 0) {
            state.signDate = today; state.signCount = count; seen(count);
            return { line: '检测到已有签到记录，今日不重复签到', count };
        }
    } else if (prev && prev.d === ymdPrevDay(today) && count > Number(prev.c || 0)) {
        state.signDate = today; state.signCount = count; seen(count);
        return { line: `今日已签到（App 里签的 ${prev.c}→${count}）`, count };
    }
    const body = { taskId: cfg.taskId, channelCode: cfg.channelCode, needLimit: 0 };
    if (cfg.wtAc) { body.wtAc = cfg.wtAc; body.wtAcId = coc3Uuid(); }
    const resp = await coc3Post(cred, '/cmpp-manage/task/accumulateSign', body, cfg.referer);
    const awards = resp.data;
    if (resp.resultCode === 0 && Array.isArray(awards) && awards.length) {
        state.signDate = today; state.signCount = count + 1; seen(count + 1);
        return { line: `签到成功：${awards.map(a => a.awardName || '奖励').join('、')}`, count: count + 1 };
    }
    const msg = String(resp.msg || '');
    // 实测真机「今天已签」回 resultCode:-9014 msg:"本日已签到,次日再来签到吧"（500/502 是豆苗侧见过的码），
    // 三日签的码不固定，故一律靠 msg 正则兜底而不是枚举 resultCode
    if (resp.resultCode === 500 || resp.resultCode === 502 || /已签|重复/.test(msg)) {
        state.signDate = today; state.signCount = count; seen(count);
        return { line: `今日已签到（${msg || resp.resultCode}），跳过`, count };
    }
    seen(count);
    return { line: `签到失败: ${resp.resultCode} ${msg}`, count };
}

// 可代做任务：type 2 走 share，其余走 visit(目标页)；上报被接受即算完成，最后统一复查
async function seedTasks(cred) {
    const r = await coc3Post(cred, '/cmpp-manage/task/getGrowthTaskList', { taskListId: SEED_TASK_LIST_ID });
    if (r.resultCode !== 0) return { lines: [`任务清单获取失败: ${r.resultCode} ${r.msg || ''}`], done: 0 };
    const todo = (r.data || []).filter(t => t.isFinish === 0);
    const lines = [];
    const accepted = [];
    let done = 0;
    const doIt = t => t.taskType === 2
        ? coc3Post(cred, '/cmpp-manage/task/share', { channelCode: SEED_CHANNEL, visitUrl: SEED_PAGE_KEY, taskId: t.taskId })
        : coc3Post(cred, '/cmpp-manage/task/visit', { channelCode: SEED_CHANNEL, visitUrl: seedTargetKey(t), taskId: t.taskId });

    for (const t of todo) {
        const title = t.taskMainTitle || `任务${t.taskId}`;
        const ttype = t.taskType;
        if (SEED_SKIP_TYPES[ttype]) { $.log(`[豆苗·任务] ${title}: ${SEED_SKIP_TYPES[ttype]}，跳过`); continue; }
        if (![1, 2, 4, 5].includes(ttype)) { $.log(`[豆苗·任务] ${title}: 类型 ${ttype}，跳过`); continue; }
        if (ttype !== 2 && !seedTargetKey(t)) { $.log(`[豆苗·任务] ${title}: 缺少目标页，跳过`); continue; }

        let resp = await doIt(t);
        if (typeof resp.data === 'string' && /频繁/.test(resp.data)) {   // 限频退避重试一次
            await $.wait(5000);
            resp = await doIt(t);
        }
        if (resp.resultCode !== 0) lines.push(`✗ ${title}：${resp.msg || resp.resultCode}`);
        else if (resp.data === null || resp.data === undefined || resp.data === true) { lines.push(`✓ ${title} 已上报`); accepted.push(t.taskId); done++; }
        else lines.push(`· ${title}：${resp.data}`);
        $.log(`[豆苗·任务] ${title} → ${lines[lines.length - 1]}`);
        await $.wait(randomInt(800, 1500));
    }
    if (accepted.length) {
        await $.wait(2000);
        const chk = await coc3Post(cred, '/cmpp-manage/task/getGrowthTaskList', { taskListId: SEED_TASK_LIST_ID });
        if (chk.resultCode === 0) {
            const still = (chk.data || []).filter(t => accepted.includes(t.taskId) && t.isFinish !== 1).length;
            if (still) lines.push(`· 复查：${still} 个任务状态待刷新`);
        }
    }
    if (!lines.length) lines.push('任务已全部完成');
    return { lines, done };
}

// 待领阳光值气泡：home 里的 unreceivedCreditsVOList 逐条 claim
async function seedClaim(cred) {
    const r = await coc3Post(cred, '/api/activity/slgCredits/getSlgCreditsHomePage', { activityId: SEED_ACTIVITY_ID });
    if (r.resultCode !== 0) return { lines: [`待领阳光值获取失败: ${r.resultCode} ${r.msg || ''}`], got: 0 };
    const records = (r.data || {}).unreceivedCreditsVOList || [];
    if (!records.length) return { lines: ['待领阳光值：无'], got: 0 };
    const lines = [];
    let got = 0;
    for (const rec of records) {
        const resp = await coc3Post(cred, '/api/activity/slgCredits/getGrowthBubble', {
            activityId: SEED_ACTIVITY_ID, creditsRecordId: rec.recordId, referer: SEED_PAGE_KEY, channelNo: SEED_CHANNEL,
        });
        const name = rec.showName || '阳光值', num = Number(rec.showNum || 0);
        if (resp.resultCode === 0) { lines.push(`✓ 领取 ${name} +${num}`); got += num; }
        else lines.push(`✗ 领取 ${name} 失败: ${resp.msg || resp.resultCode}`);
        $.log(`[豆苗·领取] ${lines[lines.length - 1]}`);
        await $.wait(500);
    }
    return { lines, got };
}

// ticket = App 大网 SSO 的整串会话 Cookie，与 cmcc_data 的 token 同值，不另设抓取入口
// 同一次运行里豆苗和三日签共用这份凭证（只落内存，跨运行仍然每次现签，不写盘）
let coc3CredMemo = { ticket: '', token: '', err: '' };
// 单次 userLoginV2 现签：ticket 过期（40006 等）时单独返回失败，由 coc3Cred 决定是否走网关换票重签
async function coc3SignOnce(ticket, user) {
    const r = await Request({
        url: `${SEED_LOGIN_API}/userLoginV2`, method: 'post',
        headers: {
            accept: 'application/json, text/plain, */*',
            'content-type': 'application/json;charset=utf-8',
            origin: 'https://dev.coc.10086.cn',
            referer: SEED_PAGE_URL,
            'user-agent': user.userAgent || USER_AGENT,
            'accept-language': 'zh-CN,zh-Hans;q=0.9',
        },
        body: { ticket, ticketType: 11, businessType: 'RIGHTS_MARKET', wxoaType: '', m1: '', m2: '', s1: '', s2: '', from: '', jsid: ticket },
        _timeout: 30000,
    });
    const d = (r && r.data) || {};
    if (!r || String(r.code) !== '0' || !d.token) {
        return { ok: false, err: `${r && r.code} ${String((r && r.message) || '').slice(0, 26)}` };
    }
    return { ok: true, token: d.token, d };
}
async function coc3Cred(user) {
    const ticket = user.token || '';
    if (!ticket) return { token: '', ticket: '', err: '无 App 票据(token)' };
    if (coc3CredMemo.ticket === ticket) return { token: coc3CredMemo.token, ticket, err: coc3CredMemo.err };
    let once = await coc3SignOnce(ticket, user);
    if (!once.ok) {
        // ticket 撑不过几小时：签不出时先走网关换票（autoLogin 重放，会顶掉旧 App 会话）再重签一次；
        // 网关没配/换不到/仍被拒才落到"请重抓"提示
        const refreshed = await refreshAppTokenFromApi(user);
        if (refreshed && user.token && user.token !== ticket) {
            $.log(`[coc3·凭证] 原 ticket 已失效（${once.err}），换票成功，用新票据重签…`);
            once = await coc3SignOnce(user.token, user);
        } else if (refreshNote) {
            $.log(`[coc3·凭证] 原 ticket 已失效（${once.err}），网关换票未生效：${refreshNote}`);
        }
        if (!once.ok) {
            const why = `${once.err}${refreshNote ? `；网关换票未生效：${refreshNote}` : ''}`;
            coc3CredMemo = { ticket, token: '', err: why };
            return { token: '', ticket: '', err: why };
        }
    }
    coc3CredMemo = { ticket: user.token, token: once.token, err: '' };
    $.log(`[coc3·凭证] App 票据现签 phone 成功（${once.d.mobileMask || '手机号已掩码'}，province ${once.d.provinceCode || '?'}）`);
    return { token: once.token, ticket: user.token };
}

// 主流程：用 ticket 现签 phone → 探活 → 签到 → 任务 → 领取 → 余额前后对比
// ticket 只在 App 登录后几小时内可用（放几小时即 40006，App 重登会轮换），签不出就提示重抓，phone 不落盘（只在本次运行内复用）
async function runSeed(user) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    const signed = await coc3Cred(user);
    const cred = signed.token;
    if (!cred) { say(`[豆苗] ticket 签不出 phone(${signed.err})，本次跳过——ticket 只在 App 刚登录后几小时内有效，开着获取Cookie在 App 里点任意一页重抓`); return lines; }

    const all = $.toObj($.getdata(SEED_STATE_KEY), {}) || {};
    const k = user.userCheckId || user.userName || 'default';
    const state = all[k] || {};
    const nowSec = Date.now() / 1000;
    // 计时按"服役的 ticket"记（token 每次现签，长度/尾号都跟着 ticket 走）
    const tracked = signed.ticket || cred;
    const sig = seedCredSig(tracked);
    let ageSec = 0, isNew = false;
    if (state.credSig !== sig) { Object.assign(state, { credSig: sig, credFirst: nowSec, lastOk: null }); isNew = true; }
    else ageSec = Math.max(0, nowSec - Number(state.credFirst || nowSec));

    // 探活：queryGrowthValue 回 -516 或 msg 含「登录」即凭证失效（ticket 没有续期接口，只能重抓）
    const chkResp = await coc3Post(cred, '/api/activity/slgCredits/queryGrowthValue', { activityId: SEED_ACTIVITY_ID });
    const chkMsg = String(chkResp.msg || '');
    const dead = () => chkResp.resultCode === -516 || /登录/.test(chkMsg);
    if (dead()) {
        const extra = state.lastOk ? `，上次成功 ${seedAge(nowSec - Number(state.lastOk))} 前` : '';
        say(`[豆苗] ticket 已失效（${chkMsg || '登录已失效'}，已服役 ${seedAge(ageSec)}${extra}）——它撑不过几小时，开着获取Cookie在 App 里点任意一页重抓`);
        return lines;
    }
    state.lastOk = nowSec;
    const growthBefore = chkResp.resultCode === 0 ? Number(((chkResp.data || {}).growthValue)) : null;
    $.log(`[豆苗·凭证] ticket 已服役 ${seedAge(ageSec)}（token 每次现签）${isNew ? '，首次使用从本次计时' : ''}`);

    const today = $.time('yyyy-MM-dd');
    const signRes = await coc3Sign(cred, state, today, SEED_SIGN_CFG);
    const taskRes = await seedTasks(cred);
    const claimRes = await seedClaim(cred);
    const afterResp = await coc3Post(cred, '/api/activity/slgCredits/queryGrowthValue', { activityId: SEED_ACTIVITY_ID });
    const growthAfter = afterResp.resultCode === 0 ? Number(((afterResp.data || {}).growthValue)) : null;
    const lagged = claimRes.got && growthBefore != null && growthAfter != null && growthAfter < growthBefore + claimRes.got;

    taskRes.lines.forEach(l => $.log(`[豆苗·任务] ${l}`));
    all[k] = state;
    $.setdata($.toStr(all, '{}'), SEED_STATE_KEY);
    say(`[豆苗] 签到${signRes.line.slice(0, 24)}｜任务完成 ${taskRes.done} 个｜领取 ${claimRes.got} 阳光值｜余额 ${growthBefore ?? '?'}→${growthAfter ?? '?'}${lagged ? '（入账延迟，以活动页为准）' : ''}`);
    return lines;
}

// ---------- 幸运三日签（coc3 权益市场累签组件，页面码 26xysrqtybld）----------

// 只接受有效服务端次数；空响应/缺字段不能当作 0，更不能用 count+1 代替落账。
function l3SignCount(r) {
    const v = r && r.data && r.data.accumulateCount;
    if (!r || r.resultCode !== 0 || !['number', 'string'].includes(typeof v) || (typeof v === 'string' && !/^\d+$/.test(v))) return null;
    const n = Number(v);
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

async function l3Sign(cred, state, today, cfg) {
    const read = async () => {
        try { return l3SignCount(await coc3Post(cred, '/cmpp-manage/task/getTaskSignInfo', cfg.infoBody, cfg.referer)); }
        catch (e) { return null; }
    };
    let count = await read();
    if (count === null) return { line: '签到信息获取失败，未确认次数，稍后重试', count: null, status: 'unknown' };
    const seen = () => { state.countSeen = { d: today, c: count }; };
    seen();
    // 旧版 signDate 来自乐观加一或跨日推断，升级后必须重新由服务端确认。
    if (state.confirmedDate === today) {
        state.signCount = count;
        return { line: '今日已签到（已确认记录），次数以服务端为准', count, status: 'confirmed' };
    }
    const pending = state.pendingSign;
    if (pending && pending.d === today && count > pending.before) {
        state.confirmedDate = state.signDate = today;
        state.signCount = count;
        delete state.pendingSign;
        return { line: '签到成功（重试回查已落账）', count, status: 'confirmed' };
    }
    state.pendingSign = { d: today, before: pending && pending.d === today ? pending.before : count };
    const before = state.pendingSign.before;
    const body = { taskId: cfg.taskId, channelCode: cfg.channelCode, needLimit: 0 };
    if (cfg.wtAc) { body.wtAc = cfg.wtAc; body.wtAcId = coc3Uuid(); }
    let resp;
    try { resp = await coc3Post(cred, '/cmpp-manage/task/accumulateSign', body, cfg.referer); }
    catch (e) { resp = { resultCode: 'NETWORK_ERROR', msg: '请求异常' }; }
    resp = resp || {};
    const msg = String(resp.msg || '');
    // 500/502 与泛化的“重复”不能证明三日签今日已签；只认明确的已签到语义。
    const duplicate = /^(?:本日|今日|今天)?(?:您)?已签到(?:[，,。!！\s]|$)/.test(msg);
    for (let i = 0; i < 3; i++) {
        if (i) await $.wait(1000);
        const fresh = await read();
        if (fresh !== null) { count = fresh; seen(); }
        if (fresh !== null && fresh > before) break;
    }
    $.log(`[三日签·核对] task=${cfg.taskId} date=${today} before=${before} after=${count} resultCode=${resp.resultCode} duplicate=${duplicate}`);
    if (count > before || duplicate) {
        state.confirmedDate = state.signDate = today;
        state.signCount = count;
        delete state.pendingSign;
        return { line: duplicate ? '今日已签到（服务端确认），次数以查询为准' : '签到成功（服务端次数已增加）', count, status: 'confirmed' };
    }
    // 请求可能已落账但响应丢失，保留基线供下次核对；绝不提前写“今天已签”。
    delete state.signDate;
    delete state.signCount;
    return { line: resp.resultCode === 0 || /NETWORK_ERROR|NO_RESP/.test(String(resp.resultCode))
        ? '签到结果待确认（次数未增加），稍后重试'
        : `签到未确认: ${resp.resultCode} ${msg.slice(0, 40)}`, count, status: 'pending' };
}

// 奖池配置串形如 '17788:累签第2日,17789:累签第3日'；活动换期时只改 boxjs 的 cmcc_lucky3_pools，不用改代码
function parsePools(raw) {
    return String(raw || '').split(/[,，;；]/).map(t => t.trim()).filter(Boolean).map(t => {
        const i = t.search(/[:：]/);
        const id = Number(i < 0 ? t : t.slice(0, i));
        const name = i < 0 ? '' : t.slice(i + 1).trim();
        return id > 0 ? { id, name: name || `奖池${id}` } : null;
    }).filter(Boolean);
}

// 抽奖次数查询：POST /cmpp-manage/lottery/residueLotteryCount，body={activityId}
// 响应语义（2026-11-28 HAR 实测[298/300/301/364]）：code:"200"+success:true，data=剩余次数（数字）
//   —— 注意：此接口走 code 字符串封装，不是 task/* 的 resultCode:0 封装
async function l3PoolCount(cred, activityId) {
    if (!Number.isSafeInteger(activityId) || activityId <= 0) return { ok: false, why: '奖池编号无效' };
    let r;
    try { r = await coc3Post(cred, '/cmpp-manage/lottery/residueLotteryCount', { activityId }, L3_PAGE_URL); }
    catch (e) { return { ok: false, why: '抽奖次数查询异常' }; }
    if (!r || typeof r !== 'object' || Array.isArray(r)) return { ok: false, why: '抽奖次数响应无效' };
    if (String(r.code) !== '200' || r.success === false) return { ok: false, why: String(r.msg || r.code || r.resultCode || '无响应') };
    const v = r.data;
    // data 为 0 是合法值（无次数），必须是数字或纯数字串，空串/缺失/负数一律按无效处理
    const n = ['number', 'string'].includes(typeof v) && (typeof v !== 'string' || /^\d+$/.test(v)) ? Number(v) : NaN;
    return Number.isSafeInteger(n) && n >= 0 ? { ok: true, n } : { ok: false, why: '抽奖次数格式无效' };
}

// 网关产 wasmparams（2026-11-28 逆向结论）：
//   本地跑 coc3 wheel_bg-0.0.8.wasm（tools/cmcc/wasmparams.js），照真机调用序
//   create_wheel → g_dt_with_custom_url(gettoken) → roto_simple("{}") 产出 [RSA封装(344), AES-GCM密文]；
//   wasm 内部会给 gettoken 自动带上 coc-aurora(344) 头、encryptedText 信封（均自产，无需单独实现）。
//   网关返回 JSON.stringify([p0, p1])，直接作为 lottery 的 wasmparams 头值。
async function l3WasmParams(cred, cookie) {
    if (!TOOLS_API || !TOOLS_API_TOKEN) return { ok: false, why: '未配 @tools.address/@tools.token（wasmparams 只能由网关跑 wasm 产出）' };
    let last = '';
    // 重试一次：网关要现跑 wasm + 发 gettoken，冷启动容易超时；wasmparams 每发都是新 key，
    // 还没发出去就重试没有业务副作用。
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const r = await Request({
                url: `${TOOLS_API}/api/cmcc/wasmparams`, method: 'post',
                headers: { 'content-type': 'application/json', 'x-token': TOOLS_API_TOKEN },
                // 真机第二抽的 gettoken 也带着上一发下发的 JSESSIONID（同一个 WebView 会话），所以这条要透传给网关
                body: { phone: cred, url: L3_PAGE_URL, ua: USER_AGENT, fetchHeaders: cookie ? { cookie } : undefined },
                _timeout: 30000,
                _httpTimeout: 30000,   // 网关要现跑 wasm + 真发 gettoken，Loon 默认 10s 不够（否则 LNHTTPClientDomain Code=1 超时）
            });
            const arr = r && r.wasmparams;
            if (Array.isArray(arr) && arr.length === 2 && arr[0] && arr[1]) {
                // 真机 g_dt 会失败（checkData/sync 上报 WASM_DT_ERROR、gettoken 回 data:null）但抽奖照样成功，
                // 网关跑出来的 dtError 只作记录，不影响这次抽奖。
                if (r.dtError) $.log(`[三日签·wasmparams] g_dt 未取到令牌（${String(r.dtError).slice(0, 60)}），wasmparams 仍已产出，按真机行为继续`);
                return { ok: true, header: JSON.stringify(arr) };
            }
            last = String((r && (r.error || r.message)) || '网关未返回 wasmparams').slice(0, 80);
        } catch (e) {
            last = shortMsg((e && e.message) || e);
        }
        if (attempt === 0) await $.wait(800);
    }
    return { ok: false, why: last || '网关未返回 wasmparams' };
}

// 抽奖这一路的 cookie 形态（2026-11-28 抓包实测）：
//   lottery[367] / gettoken[365]   → 全量 7 项：9e4e5fa7244c6b6e_gdp_{sequence_ids,session_id,cs1,gio_id,session_id_sent}
//                                    + _zw_kvani5r 设备标识 + gdp_user_id
//   receivePrize[369]              → 上述 7 项 + lottery 响应下发的 JSESSIONID（逐发回带，同一 WebView 会话）
// 组装优先级：抓到的真机 jar 整串复用（同源最像真机）> 按号现造 gdp_user_id + 抓到的 _zw；JSESSIONID 只由连抽滚动。
// User-Token 是 30 分钟票：抓取时刻超期就剔掉（真机会让它自然过期，留着废票反而更假）。
function l3CookieOf(sess, gdpCookie) {
    const jar = [];
    if (L3_JAR_ENV) {
        // 整串复用抓到的真机 jar：剔除 JSESSIONID（由连抽响应滚动）与超期 User-Token
        const at = Number($.getdata(L3_JAR_AT_KEY) || 0);
        const stale = at > 0 && Date.now() - at > UT_TTL;
        for (const kv of splitJar(L3_JAR_ENV)) {
            if (/^JSESSIONID=/i.test(kv)) continue;
            if (stale && /^User-Token=/i.test(kv)) continue;
            jar.push(kv);
        }
    } else {
        // 无整串 jar：gdp_user_id（现造或抓取）+ _zw 设备标识，构成真机形态的设备 cookie 底座
        if (gdpCookie) jar.push(gdpCookie);
        if (L3_ZW_ENV) jar.push(`_zw_kvani5r=${L3_ZW_ENV}`);
    }
    // 连抽时上一发响应下发的 JSESSIONID 仍逐发回带（同一 WebView 会话形态）
    if (sess && sess.jsessionid) jar.push(`JSESSIONID=${sess.jsessionid}`);
    return jar.join('; ');
}

// ---- 2026-11-28 风控令牌健康检查（仅三日签抽奖分支）----
// 当前生效的 gr-risk-p3：复验若确认旧令牌有效则沿用；否则回落加载期常量。l3Draw 内动态读取，
// 保证 runLucky3 里先复验、后抽奖的顺序下拿到的就是最新判定结果。
// 刷新态挂在函数属性上（避免文件级变量，兼容测试框架按函数片段提取的场景）。
function l3P3Current() {
    return (l3P3Current._refreshed || L3_RISK_P3_ENV || '').trim();
}

// 只读复验 c1（GET）：带 param(204 设备常量) + If-None-Match=旧token → status:1 = 令牌仍有效。
// 依据抓包实证：短 param 只能复验、不能凭空生成（缺 if-none-match 回 status:-6），token 可长期复用。
// 边界：缺 param/token 或任何异常都只是静默跳过（s = true），绝不对 c1 做生成/探测性质的新请求；
// 复验失败也不影响抽奖主流程（令牌本来就"带上被拒过"，多一次确认只是形态更完整）。
function l3RefreshRiskP3() {
    const tok = l3P3Current();
    if (!tok) return Promise.resolve({ ok: false, skipped: true, why: '无 gr-risk-p3，跳过复验' });
    if (!L3_C1_PARAM) return Promise.resolve({ ok: false, skipped: true, why: '未配 cmcc_lucky3_c1_param，跳过复验' });
    return Request({
        url: L3_C1_URL, method: 'get',
        headers: {
            'Accept': 'application/json, text/plain, */*',
            'Origin': 'https://dev.coc.10086.cn',
            'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty',
            'param': L3_C1_PARAM, 'appId': L3_C1_APPID, 'If-None-Match': tok,
            'User-Agent': USER_AGENT, 'Referer': 'https://dev.coc.10086.cn/',
            'Accept-Language': 'zh-CN,zh-Hans;q=0.9',
        },
        _respType: 'all', _timeout: 8000,
        _httpTimeout: 8000,   // c1 在 8081 且要老式 TLS 重协商；Loon 常连不上→超时即静默降级，不能白等 15s 挡抽奖
    }).then(r => {
        // Request 超时/网络失败会返回 undefined（内部已打错误日志），这里静默降级，别再把 undefined 当响应去解析
        if (!r) return { ok: false, skipped: true, why: '复验无响应，沿用现有令牌' };
        let raw = r && r.body ? String(r.body).trim() : '';
        const jp = raw.match(/^[_A-Za-z][\w.]*\((.*)\)\s*;?\s*$/s);   // 服务端异常路径回 JSONP 包装，剥壳
        if (jp) raw = jp[1];
        const j = $.toObj(raw, {}) || {};
        if (String(j.status) === '1' && String(j.data || '') === tok) {
            l3P3Current._refreshed = tok;
            return { ok: true, status: 1 };
        }
        // status:2 是服务端生成新令牌路径——不做设备身份生成，只记日志原样保留旧令牌
        $.log(`[三日签·风控] c1 复验返回 status=${j.status}，沿用现有令牌（不生成新令牌）`);
        return { ok: false, status: String(j.status), why: String(j.msg || '').slice(0, 40) };
    }).catch(e => ({ ok: false, why: shortMsg((e && e.message) || e), skipped: true }));
}

// 抽一次：60000 + 同池奖品/中奖记录才认中奖，success:false 不能单独否定中奖；未知结果不重放。
// 响应语义（2026-11-28 HAR 实测 + 历史实测）：
//   中奖     code="60000"  msg="您中奖了!"  success=false（照实认中奖，success 与业务无关）
//   无次数   resultCode=-61004 / msg="您已经没有抽奖次数…"（并发消费或资格不足，非故障）
//   风控拒绝 code='SCORE_REFUSE' 或 data.risk=true；历史实测另一形态 code=-1 + explain='SCORE_REFUSE'
//   未中奖   其它 code：原样上报，不替服务端下结论
async function l3Draw(cred, pool, sessionId, gdpCookie, sess) {
    if (!pool || !Number.isSafeInteger(pool.id) || pool.id <= 0) return { ok: false, why: '奖池编号无效' };
    const p = await l3WasmParams(cred, l3CookieOf(sess, gdpCookie) || undefined);
    if (!p.ok) return { ok: false, why: `wasmparams: ${p.why}` };
    // wtAcId 真机是页面级 UUID（HAR #20: e741cb80-f132-4048-bed6-ca4537a8d79c），不是 JSESSIONID。
    // Java 的 JSESSIONID 是纯大写十六进制，形态完全对不上；拿它填 wtAcId 等于自曝非真机。
    const wtAcId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(sessionId || ''))
        ? String(sessionId) : coc3Uuid();
    const body = {
        activityId: pool.id, channelNo: SEED_CHANNEL, referer: L3_DRAW_REFER,
        wtAc: L3_DRAW_WTAC_MAP[pool.id] || L3_DRAW_WTAC, wtAcId, manualReceive: true,
    };
    const cookie = l3CookieOf(sess, gdpCookie);
    const extra = {
        wasmparams: p.header,
        cookie: cookie || l3GdpCookie(''),
        'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty',
        priority: 'u=3, i',
    };
    // 真机 #20 请求头里没有 gr-risk-p3（只有 phone + wasmparams），所以默认不发。
    // 想试"补齐形态"要显式开 cmcc_lucky3_risk_p3_send；动态读当前生效令牌（runLucky3 先复验后抽奖）
    const p3now = L3_RISK_P3_SEND ? l3P3Current() : '';
    if (p3now) extra['gr-risk-p3'] = p3now;
    let result;
    try { result = await coc3Post(cred, '/cmpp-manage/lottery/lottery', body, L3_DRAW_REFERER, extra, true, 45000); }
    catch (e) { return { ok: false, unknown: true, why: '抽奖响应中断，结果未知，请在 App 核对次数及中奖记录，勿重复提交' }; }
    const { json: r, resp } = result || {};
    // 连抽会话：lottery 响应 Set-Cookie 下发的 JSESSIONID 要带回下一发（真机同一个 WebView 会话形态）
    if (sess && resp) {
        const js = pickSetCookie(resp.headers, 'JSESSIONID');
        if (js) sess.jsessionid = js;
    }
    const code = r && r.code != null ? String(r.code) : '';
    const msg = r && typeof r.msg === 'string' ? r.msg : '';
    const data = r && r.data && typeof r.data === 'object' && !Array.isArray(r.data) ? r.data : {};
    // 风控三形态都认：data.risk / code=SCORE_REFUSE / code=-1 且 explain 含 SCORE_REFUSE
    const explain = String(r && (r.explain || data.explain) || '');
    const risk = !!data.risk || code === 'SCORE_REFUSE' || (code === '-1' && /SCORE_REFUSE/i.test(explain));
    const status = resp && (resp.statusCode || resp.status);
    if (!r || typeof r !== 'object' || Array.isArray(r) || !code || (status && !(Number(status) >= 200 && Number(status) < 300))) {
        return { ok: false, unknown: true, why: '抽奖结果未知，请在 App 核对次数及中奖记录，勿重复提交' };
    }
    // 无抽奖次数（并发消费/资格不足）：明确识别，不重放、不算故障
    if (code === '-61004' || String(r.resultCode) === '-61004' || /没有抽奖次数/.test(msg)) {
        return { ok: false, code, msg, risk: false, spent: true, unknown: false, why: '抽奖次数已被消费或资格不足(-61004)，本轮停止，请在 App 核对' };
    }
    if (risk || code !== '60000') return { ok: false, code, msg, risk, spent: false, unknown: !risk,
        why: `${risk ? '风控拒绝' : '抽奖未确认'}(${code})${msg ? '：' + msg.slice(0, 60) : ''}，本轮停止，请在 App 核对` };
    // 真机抽奖响应是「顶层 activitySales + multiPoolLotteryVOList[同池]」双份；顶层缺失时按 poolNum/活动号从列表兜底
    let sales = data.activitySales;
    let record = typeof data.lotteryRecord === 'string' && data.lotteryRecord.trim();
    const multi = Array.isArray(data.multiPoolLotteryVOList) ? data.multiPoolLotteryVOList : [];
    const samePool = multi.find(v => v && typeof v === 'object'
        && (v.index == null || String(v.index) === String(pool.index == null ? 1 : pool.index))
        && v.activitySales && typeof v.activitySales === 'object');
    if ((!sales || typeof sales !== 'object' || Array.isArray(sales) || !Object.keys(sales).length) && samePool) {
        sales = samePool.activitySales;
        record = record || (typeof samePool.lotteryRecord === 'string' && samePool.lotteryRecord.trim());
    }
    if (!sales || typeof sales !== 'object' || Array.isArray(sales) || !Object.keys(sales).length || !record ||
        (sales.activityId != null && String(sales.activityId) !== String(pool.id))) {
        return { ok: false, unknown: true, why: '中奖响应缺少奖品/记录或奖池不一致，请在 App 核对，勿重复提交' };
    }
    const prize = [sales.salesUnitName, sales.showName].find(v => typeof v === 'string' && v.trim()) || '奖品名称待核对';
    return { ok: true, won: true, pending: true, code, msg, prize, risk: false };
}

// —— 中奖后的 receivePrize 领取 ——
// 抓包实测接口（HAR[369]）：POST /cmpp-manage/lottery/receivePrize
//   body = {activityType:3, channelNo, referer, serialNumbers:[lotteryRecord], wtAc, wtAcId}
//   响应 resultCode:0 = 受理成功（卡券到账在 App「卡券中心」另行核对）
// 本脚本刻意【不自动调用】：中奖只提示用户到 App 活动页手动「确认收下」——避免代领带来的账号/合规风险，
// 也符合"不绕过权限/风控规则"的约定。serialNumbers 用 lottery 响应里的 lotteryRecord（唯一记录号，幂等）。

// 签到 + 回报当月累签与各奖池次数；次数>0 且代抽开关开着时，向网关要一份 wasmparams 再真抽。
// 未知结果/风控立即停手；中奖仅代表待确认，不自动领取，也不继续消耗机会。
async function runLucky3(user) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    const all = $.toObj($.getdata(L3_STATE_KEY), {}) || {};
    const k = user.userCheckId || user.userName || 'default';
    const today = $.time('yyyy-MM-dd');
    const scope = `${L3_TASK_ID}:${L3_PAGE_URL}:${today.slice(0, 7)}`;
    const state = all[k] && all[k].scope === scope ? all[k] : { scope };
    // 首轮签到成功即落本地确认记录(confirmedDate) → 当天后续轮次整步跳过（不查凭证/不查奖池/不代抽）；
    // 清掉 cmcc_lucky3_state（或换月/换活动页导致 scope 变化）即全盘重跑
    if (state.confirmedDate === today) {
        $.log(`[三日签] 今日已签到（本地确认记录 ${state.confirmedDate}），当天不再执行，本次跳过`);
        return lines;
    }
    const signed = await coc3Cred(user);
    const cred = signed.token;
    if (!cred) { say(`[三日签] ticket 签不出 phone(${signed.err})，本次跳过——ticket 只在 App 刚登录后几小时内有效，开着获取Cookie在 App 里点任意一页重抓`); return lines; }
    const jsessionid = (String(user.token || '').match(/JSESSIONID=([^;\s]+)/) || [, ''])[1];
    const l3phone = (() => { const d = String(user.phone || '').replace(/\D/g, ''); if (/^1\d{10}$/.test(d)) return d; try { const p = BigInt('0x' + user.userCheckId).toString(); if (/^1\d{10}$/.test(p)) return p; } catch (e) { } return ''; })();
    const gdpCookie = l3GdpCookie(l3phone || user.userCheckId);

    const signRes = await coc3Sign(cred, state, today, L3_SIGN_CFG);
    all[k] = state;
    if ($.setdata($.toStr(all, '{}'), L3_STATE_KEY) === false) {
        say('[三日签] 本地签到记录保存失败，下次将重新查询服务端');
    }
    if (signRes.count === null) {
        say(`[三日签] ${signRes.line}${/登录|-516/.test(signRes.line) ? '（ticket 已失效，开着获取Cookie在 App 里点任意一页重抓）' : ''}`);
        return lines;
    }
    $.log(`[三日签·签到] ${signRes.line}`);

    const open = [];
    let poolUnknown = 0;
    for (const p of L3_POOLS) {
        const c = await l3PoolCount(cred, p.id);
        if (!c.ok) { poolUnknown++; $.log(`[三日签·奖池] ${p.name}(${p.id}) 查询失败: ${c.why}`); continue; }
        $.log(`[三日签·奖池] ${p.name}(${p.id}): ${c.n} 次`);
        if (c.n > 0) open.push({ id: p.id, name: p.name, n: c.n });
        await $.wait(randomInt(300, 700));
    }
    const free = open.reduce((a, x) => a + x.n, 0);
    // 实测：签到当场查三档都是 0，约 1~2 分钟后服务端才把次数结出来（不是没给）
    const lag = !free && /签到成功/.test(signRes.line);
    let drawPart = '';
    if (free && RUN_LUCKY3_DRAW) {
        // 抽奖前先做 c1 令牌健康检查（只读复验，缺参/失败静默跳过，不影响主流程）
        const riskChk = await l3RefreshRiskP3();
        if (riskChk.ok) say('[三日签·风控] gr-risk-p3 复验通过（status:1，令牌有效）');
        else if (!riskChk.skipped) say(`[三日签·风控] 令牌复验未通过（${riskChk.why || '状态异常'}），沿用现有令牌继续`);
        const got = [];
        // stop: 非成功中断原因；risk: 是否风控拒绝；won: 是否中奖待确认；spent: 次数已被服务端消费(并发)。
        // 命中任一即停手，不再消耗剩余次数（次数按用户既有权利扣，多试只是浪费）。
        let left = L3_DRAW_MAX, stop = '', risk = false, won = false, spent = false;
        const sess = { jsessionid: '' };   // 连抽共用一次会话：上一发响应下发的 JSESSIONID 要带进下一发（真机形态）
        for (const x of open) {
            for (let i = 0; i < x.n && left > 0; i++, left--) {
                const d = await l3Draw(cred, x, jsessionid, gdpCookie, sess);
                if (!d.ok) {
                    // 风控拒绝 / 次数已消费 / 结果未知 / 未确认码 一律停手：既不能重放，也不能当"没中"继续抽
                    risk = !!d.risk;
                    spent = !!d.spent;
                    stop = d.why || (d.code ? `返回 ${d.code}` : '抽奖未完成');
                    got.push(`${x.name}${risk ? '风控拒绝' : spent ? '次数已消费' : d.unknown ? '结果未知' : '未确认'}${d.code ? `(${d.code})` : ''}`);
                    $.log(`[三日签·抽奖] ${x.name}(${x.id}) → ${got[got.length - 1]}：${stop}`);
                    left = 0;
                    break;
                }
                if (d.won) {
                    // 中奖只代表"待确认"：不自动领奖，也不再继续抽掉剩下的机会
                    won = true;
                    got.push(`${x.name}中:${d.prize || '?'}`);
                    $.log(`[三日签·抽奖] ${x.name}(${x.id}) → ${got[got.length - 1]}（待确认，未领取）`);
                    left = 0;
                    break;
                }
                got.push(`${x.name}回${d.code}${d.msg ? '(' + d.msg.slice(0, 10) + ')' : ''}`);
                $.log(`[三日签·抽奖] ${x.name}(${x.id}) → ${got[got.length - 1]}`);
                await $.wait(randomInt(800, 1600));
            }
            if (!left) break;
        }
        // 网关或 wasmparams 取不到时退回手动提示，不能把"没抽成"说成"抽了没中"
        const tail = won ? '（中奖待确认：请到 App 活动页「确认收下」，脚本不自动领取）'
            : risk ? (L3_RISK_P3_SEND
                ? '（风控拒绝：已按开关带上 gr-risk-p3 仍被拒，问题不在这个头，需在 App 里重新过一遍验证）'
                : '（风控拒绝：真机 HAR 显示该头本就不发，保持不发才与真机同形态；如在 App 里也抽不动，需人工过验证）')
                : spent ? '（次数已被消费/资格不足：可能并发抽奖已消耗，本次未重复请求，以 App 记录为准）'
                : stop ? `（已停手：${stop}）` : '';
        drawPart = got.length ? `｜抽奖请求返回 ${got.length} 次：${got.join('、')}${tail}`
            : `｜${stop ? `代抽没走通(${stop})，` : ''}还有 ${free} 次机会（${open.map(x => x.name).join('、')}），请在 App 活动页手动抽`;
    } else if (free) {
        drawPart = `｜${free} 次抽奖机会（${open.map(x => `${x.name}×${x.n}`).join('、')}），代抽开关 cmcc_lucky3_draw 未开，请在 App 活动页手动抽`;
    }
    say(`[三日签] 当月累签 ${signRes.count} 天｜${signRes.line}${drawPart}${poolUnknown ? `｜${poolUnknown} 个奖池次数查询失败，资格待确认` : ''}${!drawPart && lag ? '｜抽奖次数尚未查到，可能延迟结算，稍后重跑核对' : ''}`);
    return lines;
}

// ---------- 签到专属 AI豆兑换话费券（qwhdhub/api/mark/task）----------

// 话费券每日限量、先到先得；AI豆 1:1 抵扣。只兑话费券，按面额从高到低顶格，
// 0.5 元档与「充值加赠券」一律不兑；单商品每期限兑一次（兑过 status=USED），重复运行幂等。
async function goldApi(ctx, path, payload) {
    const r = await Request({ url: `${GOLD_API}/${path}`, method: 'post', headers: apiHeaders(ctx), body: payload || {}, _timeout: 30000 });
    if (!r) throw new Error(`${path} 无响应`);
    return r;
}

// 余额（currentFee 即可兑 AI 豆数）+ 商品列表
async function goldState(ctx) {
    const resp = await goldApi(ctx, 'getExchangeList', { channel: 'app' });
    if (String(resp.code) !== 'SUCCESS') throw new Error(`getExchangeList 失败: ${resp.code} ${resp.msg || ''}`);
    const data = resp.data || {};
    const prizes = Array.isArray(data.prizes) ? data.prizes : [];
    const num = v => { const n = Number(v || 0); return isFinite(n) ? n : 0; };
    return { balance: num(data.currentFee), data, prizes, num };
}

// 按面额顺序取第一个在架、库存充足、豆够的档位；skipIds 是本次已经碰过壁的档
function goldPick(prizes, balance, skipIds) {
    const byName = {};
    prizes.forEach(p => { byName[p.name] = p; });
    for (const name of GOLD_TIERS) {
        const p = byName[name];
        if (!p || p.status !== 'WITHOUT' || skipIds.has(p.id)) continue;   // USED 已兑过 / IN_QUEUE 发货中 / 下架
        if (Number(p.stock || 0) <= GOLD_MIN_STOCK) continue;               // 前端同款判定：余量 <=100 视为已抢光
        if (Number(p.cost || 0) > balance) continue;
        return p;
    }
    return null;
}

// 今天北京时间 HH:MM 对应的 epoch ms
function beijingMinuteMs(atMin) {
    const d = new Date(Date.now() + 8 * 3600000);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - 8 * 3600000 + atMin * 60000;
}

// 今天放量时刻（epoch ms，按北京时间 HH:MM）
function goldOpenMs() { return beijingMinuteMs(GOLD_AT); }

// 放量窗口：前 GOLD_MAX_WAIT（够它等到开兑瞬间）~ 后 GOLD_AFTER_WAIT（补打）。
// 一天跑几次定时都只有落在窗口里的那一次会真去抢兑，其余一次请求都不发。
function goldWindowOpen() {
    const since = Date.now() - goldOpenMs();
    return since >= -GOLD_MAX_WAIT && since <= GOLD_AFTER_WAIT;
}

// 周三场次秒杀归「本场次开抢那一轮」：cmcc_wed_sk_at 设了按它，没设按 App 显示的 08:00（与抢兑同轮）。
// 这样 11:58 那轮只打日常秒杀，不会把周三这一场顺带打掉。
function wedSkRoundOpen() {
    const at = WSK_AT_CFG ? hmToMinutes(WSK_AT_CFG) : GOLD_AT;
    const since = Date.now() - beijingMinuteMs(at);
    return since >= -WSK_MAX_WAIT && since <= WSK_MAX_WAIT;
}

// 放量瞬间库存是陆续打开的：rushUntil 之前按 GOLD_INTERVAL 连查，命中即返回
async function goldStockRush(ctx, target, rushUntil) {
    let left;
    for (let attempt = 1; attempt <= GOLD_MAX_ATTEMPTS; attempt++) {
        const stock = await goldApi(ctx, 'checkStock', { prizeId: target.id });
        left = (stock.data || {}).stock;
        if (typeof left === 'number' && left > GOLD_MIN_STOCK) return left;
        if (!rushUntil || Date.now() >= rushUntil) return left;
        await $.wait(GOLD_INTERVAL);
    }
    return left;
}

async function runGold(ctx, user) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    let st;
    try {
        st = await goldState(ctx);
    } catch (e) {
        // 会话过期就重建一次再试（换票最贵，正常情况复用主流程已建立的会话）
        $.log(`[AI豆兑换] 首次取列表失败(${e.message || e})，重建会话重试`);
        ctx = await exchangeSession(user);
        st = await goldState(ctx);
    }
    const { balance, data, prizes, num } = st;
    $.log(`[AI豆兑换] 余额 ${balance} 豆（累计 ${num(data.totalFee)}、已兑 ${num(data.exchangeFee)}）`);
    GOLD_TIERS.forEach(name => {
        const p = prizes.find(x => x.name === name);
        if (!p) return;
        const stock = Number(p.stock || 0);
        let state = { WITHOUT: '可兑', USED: '已兑过' }[p.status] || p.status || '?';
        if (p.status === 'WITHOUT' && stock <= GOLD_MIN_STOCK) state = '已抢光';
        $.log(`[AI豆兑换] 档位 ${name} ${Number(p.cost || 0)}豆 库存 ${stock}（${state}）`);
    });

    // 逼近放量时刻：按服务器时间校准，等到放量前 GOLD_LEAD 毫秒才开火（与每日秒杀一致）
    const openSrv = goldOpenMs();
    const srvMs = await serverNowMs(ctx);
    const offsetMs = srvMs - Date.now();
    $.log(`服务器时间 ${fmtCn(srvMs)}，本机时钟偏移 ${offsetMs >= 0 ? '+' : ''}${offsetMs.toFixed(0)} ms`);
    if (srvMs < openSrv) {
        const waitMs = openSrv - srvMs - GOLD_LEAD;
        $.log(`[AI豆兑换] 距放量 ${(((waitMs + GOLD_LEAD)) / 1000).toFixed(1)} 秒，提前 ${GOLD_LEAD}ms 开火`);
        await waitUntil(Date.now() + Math.max(0, waitMs), ctx);
    }
    // 刚放量的这段时间里库存陆续放开，checkStock 不足先别急着跳档
    const rushUntil = openSrv - offsetMs + GOLD_RUSH_MS;

    const got = [], bad = [];
    // 碰过壁的档本次不再重试（列表每轮重取，只改本地对象挡不住）
    const skipIds = new Set();
    for (let round = 0; round < GOLD_MAX_ROUNDS; round++) {
        const cur = await goldState(ctx);
        const target = goldPick(cur.prizes, cur.balance, skipIds);
        if (!target) break;
        const left = await goldStockRush(ctx, target, rushUntil);
        if (typeof left !== 'number' || left <= GOLD_MIN_STOCK) {
            $.log(`[AI豆兑换] ${target.name} 库存不足(${left})，看下一档`);
            skipIds.add(target.id);
            continue;
        }
        const resp = await goldApi(ctx, 'exchange', { prizeId: target.id });
        if (String(resp.code) === 'SUCCESS') {
            got.push(target.name);
            say(`🎉 [AI豆兑换] ${target.name} 成功（${Number(target.cost)} 豆），去 App「我的奖品」核销`);
            await $.wait(1000);
            continue;
        }
        // FAILED 时 data 是错误码：1 内部员工不在范围；2/3 今日已抢光
        const reason = { 1: '内部员工不在兑换范围', 2: '今日已抢光', 3: '今日已抢光' }[resp.data] || `未知错误码 ${resp.data}`;
        bad.push(target.name);
        skipIds.add(target.id);
        say(`[AI豆兑换] ${target.name} 失败：${reason}`);
        if (resp.data === 1) break;
    }
    if (!got.length && !bad.length) say(`[AI豆兑换] 无可兑档位（余额 ${balance} 豆：不足/已兑过/已抢光）`);
    return lines;
}

// 兑换单独一层：它绑"放量窗口"而不是绑签到轮，所以一天三次定时里只有 07:58 那次会真打。
// 签到轮如果在窗口内（例如凌晨那次没跑成，早上这次才第一次签到）也照样执行。
async function runGoldAct(user, ctx) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    if (!RUN_GOLD) return lines;
    if (!goldWindowOpen()) {
        $.log(`[AI豆兑换] 不在放量窗口（${GOLD_AT_RAW} 前 ${GOLD_MAX_WAIT / 60000} 分钟 ~ 后 ${GOLD_AFTER_WAIT / 60000} 分钟），本次不执行`);
        return lines;
    }
    try {
        lines.push(...await runGold(ctx || (await openCtx(user)).ctx, user));
    } catch (e) {
        say(`[AI豆兑换] 失败: ${e.message || e}`);
    }
    return lines;
}

// ---------- 周三充值日（hlwyxhdhub/wedrecharge）----------

// 该 hub 的成功码是字符串 "0"（区别于 qwhdhub 的 SUCCESS），非 0 一律按失败抛出
async function wedApi(ctx, path, payload) {
    const r = await Request({ url: `${WED_API}/${path}`, method: 'post', headers: apiHeaders(ctx), body: payload || {}, _timeout: 30000 });
    if (!r) throw new Error(`${path} 无响应${hasSessionToken(ctx.jar) ? '' : '（环境未回传活动页 302 的 Set-Cookie，会话无法建立）'}`);
    if (String(r.code) !== '0') throw new Error(`${path} 失败: ${r.code} ${r.msg || ''}`);
    return r.data == null ? {} : r.data;
}

// 主流程：进页登记(服务端顺带完成「每日登录」任务) → 代做任务挣次数 → 抽拼图 → 集齐即领
async function doWedAct(user) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    try {
        const ctx = await exchangeSession(user, WED_ENTRY);
        await wedApi(ctx, 'queryActivityInfo');
        let st = await wedApi(ctx, 'queryPictureActInfo');
        const tasks = await wedApi(ctx, 'taskList');
        const list = Array.isArray(tasks) ? tasks : [];
        $.log(`[周三] 剩余抽奖次数 ${st.drawTimes || 0}，当前 ${wedTierName(st.activeIndex)}`);
        list.forEach(t => $.log(`[周三·任务] ${t.title || t.taskId}: status=${t.status} +${t.addDrawTimes}次 ${wedQuota(t)}${WED_SKIP[t.taskId] ? `，${WED_SKIP[t.taskId]}` : ''}`));
        lines.push(...await wedFinishTasks(ctx, list, user));
        lines.push(...await wedDraw(ctx));
        st = await wedApi(ctx, 'queryPictureActInfo');
        lines.push(...await wedReceive(ctx, st));
        say(`[周三] 剩余 ${st.drawTimes || 0} 次；${wedProgress(st).join(' / ')}`);
    } catch (e) {
        say(`[周三] 失败: ${e.message || e}`);
    }
    return lines;
}

// 任务代做（黑名单制：除邀请/充值/每日登录外全试，服务端新增任务无需维护清单）
// 三级自适应：① finishTask 直接上报 ② jt 握手完整链 ③ 到访目标页后再补一次上报
async function wedFinishTasks(ctx, tasks, user) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    const todo = tasks.filter(t => t.taskId && !WED_SKIP[t.taskId] && t.status !== 2 && wedQuotaLeft(t) !== 0);
    if (!todo.length) { $.log('[周三·任务] 无可代做的任务'); return lines; }

    let done = 0, add = 0;
    const skipped = [];
    for (const t of todo) {
        const title = t.title || t.taskId;
        try {
            const r = await wedTryFinish(ctx, t, user);
            if (r.ok) { done++; add += r.add; $.log(`[周三·任务] ${title}: ✅ +${r.add} 次${r.via ? `（${r.via}）` : ''}`); }
            else { skipped.push(title); $.log(`[周三·任务] ${title}: ⚠️ ${r.why}`); }
        } catch (e) {
            skipped.push(title);
            $.log(`[周三·任务] ${title}: ❌ ${e.message || e}`);
        }
        await $.wait(randomInt(1000, 2000));
    }
    say(`[周三·任务] 完成 ${done}/${todo.length} 个，+${add} 次${skipped.length ? `；未过 ${skipped.length} 个` : ''}`);
    return lines;
}

async function wedTryFinish(ctx, task, user) {
    const tid = task.taskId, title = task.title || tid;
    const ju = String(task.jumpUrl || '');
    // ① 快路径：查询/浏览类任务直接上报即过
    try {
        const d = await wedFinishTask(ctx, tid);
        return { ok: true, add: Number(d.addDrawTimes) || 0 };
    } catch (e) {
        $.log(`[周三·任务] ${title} 直接上报未过(${e.message || e})，改走 jt 握手`);
    }

    // ② jt 握手：getJtToken 签发凭证 → 携凭证换目标页会话 → getOneTaskInfo 取 cToken → 停留 → openFinish
    let hsOk = false;
    try {
        const jtResp = await Request({ url: `${WED_API}/getJtToken`, method: 'post', headers: apiHeaders(ctx), body: { taskId: tid }, _timeout: 30000 });
        const jt = jtResp && jtResp.data;
        if (typeof jt === 'string' && jt) {
            hsOk = await wedHandshake(user, ju, jt);
            $.log(`[周三·任务] ${title} jt 握手${hsOk ? '完成' : '未通过'}`);
        }
    } catch (e) {
        $.log(`[周三·任务] ${title} jt 握手异常: ${e.message || e}`);
    }
    if (hsOk) {
        await $.wait(1000);
        try {
            const cur = (await wedApi(ctx, 'taskList') || []).find(x => x.taskId === tid) || {};
            if (cur.status === 2) return { ok: true, add: Number(cur.addDrawTimes) || 1, via: 'jt 握手' };
        } catch (e) { }
    }

    // ③ 握手可能已登记但状态延迟：到访目标页后再补一次上报
    if (/^https:\/\/wx\.10086\.cn\//i.test(ju)) {
        try { await Request({ url: ju, headers: baseHeaders(ctx.jar, ctx.ua), _respType: 'all', _timeout: 20000 }); } catch (e) { }
    }
    try {
        const d = await wedFinishTask(ctx, tid);
        return { ok: true, add: Number(d.addDrawTimes) || 0 };
    } catch (e) {
        return { ok: false, why: String(e.message || e) };
    }
}

// 单次上报；160030 是服务端网络抖动，退避重试
async function wedFinishTask(ctx, tid) {
    let last = null;
    for (const w of [0, 3000, 8000]) {
        if (w) await $.wait(w);
        try {
            return await wedApi(ctx, 'finishTask', { taskId: tid });
        } catch (e) {
            last = e;
            if (!/160030/.test(String(e.message || e))) throw e;
        }
    }
    throw last;
}

// 目标页会话必须是自己换的（签到页落 QWHD、充值日页落 HLWHD），否则 openFinish 回 FAILED
// 换票偶发限频，退避重试一次
async function wedHandshake(user, jump, jt) {
    if (!/^https:\/\//i.test(jump)) return false;
    const sep = jump.includes('?') ? '&' : '?';
    let octx = null;
    for (const w of [0, 3000]) {
        if (w) await $.wait(w);
        try {
            octx = await exchangeSession(user, `${jump}${sep}jtToken=${jt}`);
            break;
        } catch (e) {
            $.log(`[周三·握手] 目标页换票失败: ${e.message || e}`);
        }
    }
    if (!octx) return false;
    const info = await Request({ url: `${BASE}/hlwyxhdhub/api/open/_pub/task/getOneTaskInfo`, method: 'post', headers: apiHeaders(octx), body: { jtToken: jt }, _timeout: 30000 });
    const d = (info && info.data) || {};
    if (!d.cToken) {
        $.log(`[周三·握手] getOneTaskInfo 未回 cToken: ${info && info.code} ${info && info.msg || ''}`);
        return false;
    }
    await $.wait((Number(d.scanTime || 5) + 1) * 1000);
    const fin = await Request({ url: `${BASE}/hlwyxhdhub/api/open/_pub/task/openFinish`, method: 'post', headers: apiHeaders(octx), body: { cToken: d.cToken }, _timeout: 30000 });
    $.log(`[周三·握手] openFinish: ${fin && fin.code} ${fin && fin.msg || ''}`);
    return !!(fin && fin.code === 'SUCCESS');
}

// 抽光次数：每抽重查状态；次数用尽、当前拼图集齐(解锁下一档的机制未抓包确认，不浪费次数)或连续异常即停
async function wedDraw(ctx) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    let drawn = 0, note = '';
    for (let i = 0; i < WED_MAX_DRAWS; i++) {
        const st = await wedApi(ctx, 'queryPictureActInfo');
        const times = Number(st.drawTimes || 0);
        if (times <= 0) break;
        const active = String(st.activeIndex || 1);
        if (wedComplete((st.pictureList || {})[active] || {})) { note = `拼图${active}已集齐但还剩 ${times} 次，暂存不用`; break; }
        let d;
        try {
            d = await wedApi(ctx, 'drawPicture', { round: `dp${active}` });
        } catch (e) {
            note = String(e.message || e);
            break;
        }
        drawn++;
        const p = d.prize || {};
        $.log(`[周三·抽奖] ${wedTierName(active)} 第${drawn}抽 → ${p.prizeName || p.prizeId || '?'}`);
        await $.wait(randomInt(1000, 2000));
    }
    if (drawn || note) say(`[周三·抽奖] 本次抽 ${drawn} 次${note ? `；${note}` : ''}`);
    return lines;
}

// 集齐的档位自动领取（话费券月底清零，默认代领）；"已领取"是正常状态不算失败
async function wedReceive(ctx, state) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    const pics = state.pictureList || {};
    for (const idx of Object.keys(pics).sort((a, b) => Number(a) - Number(b))) {
        if (!wedComplete(pics[idx] || {})) continue;
        const rnd = WED_RECEIVE[Number(idx)];
        if (!rnd) continue;
        const label = WED_RECEIVE_LABEL[rnd] || rnd;
        const r = await Request({ url: `${WED_API}/receiveNew`, method: 'post', headers: apiHeaders(ctx), body: { round: rnd }, _timeout: 30000 });
        const msg = (r && r.msg) || '';
        if (r && String(r.code) === '0') {
            const prizes = ((r.data || {}).actPrizes) || [];
            const names = prizes.map(p => p.prizeName).filter(Boolean).join('、') || label;
            const sub = prizes.map(p => p.subTitle).filter(Boolean).join('、');
            say(`[周三·领取] ${label} 领取成功（${names}${sub ? `，${sub}` : ''}）`);
        } else if (msg.includes('已领取')) {
            $.log(`[周三·领取] ${label} 已领取过`);
        } else {
            say(`[周三·领取] ${label} 领取失败: ${msg || (r && r.code) || '无响应'}`);
        }
        await $.wait(randomInt(1000, 2000));
    }
    return lines;
}

// 周三场次秒杀：当天只打一次 → 校时 → 等到 at(北京时间) → 连发 drawPrize 直到命中/无库存/打完预算
async function doWedSeckill(user) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    // 先判本轮归不归它（00:58 签到轮、11:58 日常秒杀轮都不碰），窗口外一次请求都不发
    if (!wedSkRoundOpen()) {
        $.log(`[周三·秒杀] 不在本场次开抢窗口（${WSK_AT_CFG || '08:00'} 前 ${WSK_MAX_WAIT / 60000} 分钟 ~ 后 ${WSK_MAX_WAIT / 60000} 分钟），本轮不执行`);
        return lines;
    }
    if (beijingWeekday() !== WED_DAY) { $.log('[周三·秒杀] 今天(北京时间)不是周三，本次跳过'); return lines; }
    // 本周三已经打过（无论中没中）就不再重复：一周就这一场，再打只会白耗会话与库存
    if (user.wedSkDay === $.time('yyyyMMdd')) { $.log('[周三·秒杀] 今天已执行过，本次不再打'); return lines; }
    let fired = 0;
    try {
        let ctx = await exchangeSession(user, WED_ENTRY);
        await wedApi(ctx, 'queryActivityInfo');
        // 会话保活：HLWHD Cookie 只有 30 分钟，等待期间重建一次，开火前再强制重建
        const fresh = async () => {
            ctx = await exchangeSession(user, WED_ENTRY);
            await wedApi(ctx, 'queryActivityInfo');
        };
        const info = await wedApi(ctx, 'queryDrawPrizeInfo');
        let srvMs = Number(info.currentTime) || Date.now();
        $.log(`[周三·秒杀] 服务器时间 ${fmtCn(srvMs)}，本机偏差 ${(srvMs - Date.now()).toFixed(0)} ms，rdStatus=${info.rdStatus || '?'}`);

        // 场次小时由服务端 rec_login 的 seckillTime 下发；未下发时不采信前端兜底的 [8,12,18]，按 App 显示只取 08:00
        let skHours = null, sessNote = '';
        try {
            const rec = (await Request({ url: `${WED_API}/_pub/rec_login`, headers: apiHeaders(ctx), _timeout: 15000 })) || {};
            const d = rec.data || {};
            if (Array.isArray(d.seckillTime) && d.seckillTime.length) { skHours = d.seckillTime.map(Number); sessNote = '服务端下发'; }
            else sessNote = '服务端未下发，按 App 显示取 08:00';
            const nfos = d.Seckillnfos || [];
            if (nfos.length) $.log('[周三·秒杀] 奖品: ' + nfos.map(p => `${p.name || ''}${p.subTitle ? `（${p.subTitle}）` : ''}`).join('；'));
        } catch (e) { $.log(`[周三·秒杀] rec_login 获取失败: ${(e && e.message) || e}`); }
        skHours = (skHours || [8]).sort((a, b) => a - b);
        $.log(`[周三·秒杀] 共 ${skHours.length} 个场次（${sessNote}）: ` + skHours.map(h => `${pad2(h)}:00`).join(' / '));

        // 目标场次：cmcc_wed_sk_at 优先，否则取最近一个未开始的。
        // 这里按"今天这一场"算，不做 beijingAt 的顺延（顺延会把已过的 08:00 说明天的，导致今日已结束判不出来）
        const dayAt = hms => {
            const p = String(hms).split(':').map(Number);
            const d = new Date(srvMs + 8 * 3600000);
            return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), p[0] || 0, p[1] || 0, p[2] || 0) - 8 * 3600000;
        };
        let target, src;
        if (WSK_AT_CFG) { target = dayAt(WSK_AT_CFG); src = `配置 ${WSK_AT_CFG}`; }
        else {
            const future = skHours.filter(h => dayAt(`${pad2(h)}:00:00`) >= srvMs);
            if (!future.length) { say('[周三·秒杀] 今日场次已全部结束，明日再跑（或配置 cmcc_wed_sk_at 指定场次）'); return lines; }
            target = dayAt(`${pad2(future[0])}:00:00`); src = `场次 ${pad2(future[0])}:00`;
        }
        $.log(`[周三·秒杀] 选定目标 ${fmtCn(target)}（${src}），提前 ${WSK_LEAD}ms，间隔 ${WSK_INTERVAL}ms，预算 ${WSK_MAX_ATTEMPTS} 发`);

        const waitMs = target - WSK_LEAD - srvMs;
        if (waitMs > WSK_MAX_WAIT) {
            say(`[周三·秒杀] 距开场还有 ${(waitMs / 60000).toFixed(1)} 分钟，超过等待上限 ${WSK_MAX_WAIT / 60000} 分钟，本次跳过（定时请设在开场前 1~2 分钟）`);
            return lines;
        }
        // 等到点：>150s 分段校时（校时失败即重建会话），150s~30s 之间强制重建一次，≤30s 贴等
        let deadline = Date.now() + Math.max(0, waitMs), refreshed = false;
        while (true) {
            const remain = deadline - Date.now();
            if (remain <= 0) break;
            if (refreshed && remain > 30) { await $.wait(Math.min(remain - 30, 20000)); continue; }
            if (remain > 150000) {
                await $.wait(Math.min(30000, remain - 150000));
                try {
                    const now2 = Number((await wedApi(ctx, 'queryDrawPrizeInfo')).currentTime) || Date.now();
                    deadline = Date.now() + Math.max(0, target - WSK_LEAD - now2);
                    if (deadline - Date.now() > 60000) $.log(`[周三·秒杀] 会话心跳 ok，距开火 ${((deadline - Date.now()) / 1000).toFixed(0)} 秒`);
                } catch (e) {
                    $.log(`[周三·秒杀] 校时失败，重建会话: ${(e && e.message) || e}`);
                    try { await fresh(); } catch (e2) { $.log(`[周三·秒杀] 重建会话失败: ${(e2 && e2.message) || e2}`); }
                }
                continue;
            }
            if (!refreshed && remain > 30) {
                $.log('[周三·秒杀] 开火前刷新会话（HLWHD Cookie 30 分钟滑动过期）');
                try { await fresh(); } catch (e) { $.log(`[周三·秒杀] 开火前刷新失败: ${(e && e.message) || e}`); }
                refreshed = true;
                continue;
            }
            await $.wait(Math.min(200, remain));
        }

        let code = '', msg = '';
        for (let i = 1; i <= WSK_MAX_ATTEMPTS; i++) {
            fired = i;
            const t0 = Date.now();
            const r = await Request({ url: `${WED_API}/drawPrize`, method: 'post', headers: apiHeaders(ctx), body: {}, _timeout: 10000 });
            code = String(r ? r.code : 'NO_RESP');
            msg = (r && r.msg) || '';
            $.log(`[周三·秒杀] 第${i}发: code=${code} msg=${msg}`);
            if (code === '0') {
                const prizes = ((r.data || {}).actPrizes) || [];
                const got = prizes.map(p => [p.prizeName || p.shortName || '', p.subTitle ? `（${p.subTitle}）` : ''].join('')).filter(Boolean).join('、');
                say(`🎉 [周三·秒杀] 抢中${got ? `: ${got}` : ''}（第 ${i} 发）`);
                return lines;
            }
            if (WSK_STOP[code]) { say(`[周三·秒杀] 停止: ${WSK_STOP[code]}（第 ${i} 发）`); return lines; }
            const gap = WSK_INTERVAL - (Date.now() - t0);
            if (gap > 0) await $.wait(gap);
        }
        say(`[周三·秒杀] ${fired} 发打完未中，最后响应: ${code} ${msg}`);
    } catch (e) {
        say(`[周三·秒杀] 失败: ${e.message || e}`);
    } finally {
        // 只要真发出过 drawPrize 就算"本周三打过"，之后当天不再打；换票/校时就挂了的不记，留当天重试的机会
        if (fired) { user.wedSkDay = $.time('yyyyMMdd'); saveUsers(); }
    }
    return lines;
}

// dpN 档位名
function wedTierName(idx) {
    const n = String(idx || 1);
    return `拼图${n}（${WED_TIERS['dp' + n] || 'dp' + n}）`;
}

// 碎片值是计数：无="0"，持有="1"，重复抽到会累加，按 >=1 判定持有
function wedComplete(pieces) {
    const vals = Object.values(pieces || {});
    return vals.length > 0 && vals.every(v => /^\d+$/.test(String(v)) && Number(v) >= 1);
}

function wedProgress(state) {
    const pics = (state || {}).pictureList || {};
    return Object.keys(pics).sort((a, b) => Number(a) - Number(b)).map(idx => {
        const pieces = pics[idx] || {};
        const nums = Object.values(pieces).map(v => /^\d+$/.test(String(v)) ? Number(v) : 0);
        const have = nums.filter(n => n >= 1).length;
        const dup = nums.filter(n => n > 1).reduce((s, n) => s + n - 1, 0);
        return `拼图${idx} ${have}/${nums.length}${have === nums.length && nums.length ? '✓已集齐' : ''}${dup ? `（重复x${dup}）` : ''}`;
    });
}

// 月度配额：requireTimes 由服务端下发，用尽就不空发请求
function wedQuota(t) {
    const req = Number(t.requireTimes) || 0;
    return req > 0 ? `，月度${t.completedTimes || 0}/${req}` : '';
}

function wedQuotaLeft(t) {
    const req = Number(t.requireTimes) || 0;
    if (req > 0) return Math.max(0, req - (Number(t.completedTimes) || 0));
    return null;
}

// 签到结果统一格式: <端> <状态>（<天数>）[，获得: X][，备注]
function markLine(who, ok, days, prize, note) {
    return `${who} ${ok ? '签到成功' : '今日已签'}${days ? `（${days}）` : ''}${prize ? `，获得: ${prize}` : ''}${note ? `，${note}` : ''}`;
}

// 秒杀抢券: 本周已中/触发时刻门控 → 校时 → 场次 → 本周已中(精判) → 资格(未签补签) → 等到开抢 → 循环 redeem
async function doSeckill(ctx, user) {
    const lines = [];
    const say = t => { lines.push(t); $.log(t); };
    // 期按周算：本周已抢中过就整块收工。先用"今天是否属于抢中那一周"便宜地拦掉同期重复运行，零请求；
    // 跨周边界还要在拿到 secConfig 后按场次开抢时间再判一次（见下）
    if (skWeekDone(user, Date.now())) {
        $.log(`[秒杀] 本周已于 ${user.skWinDay.slice(4, 6)}-${user.skWinDay.slice(6, 8)} 抢到${user.skWinPrize ? `「${user.skWinPrize}」` : ''}，本周不再参与`);
        return lines;
    }
    // 普通签到运行（凌晨/上午）不该碰秒杀：触发时刻早于 cmcc_sk_min 直接收工，一次请求都不发
    if (!skWindowOpen()) {
        $.log(`[秒杀] 触发时刻未到 ${SK_MIN_OPEN_RAW}，本次不执行（抢券请另开 11 点后的定时）`);
        return lines;
    }
    const srvMs = await serverNowMs(ctx);
    const offsetMs = srvMs - Date.now();
    $.log(`服务器时间 ${fmtCn(srvMs)}，本机时钟偏移 ${offsetMs >= 0 ? '+' : ''}${offsetMs.toFixed(0)} ms`);

    const cfgResp = await skPost(ctx, `${SK_API}/secConfig`);
    const zones = (((cfgResp || {}).data || {}).secKillData || {}).secKillZones || [];
    if (!zones.length) throw new Error('secConfig 未返回任何场次（活动未配置或已结束）');
    $.log(`共 ${zones.length} 个场次:`);
    zones.forEach(z => $.log(`  场次${z.id} ${fmtCn(z.startTime)} ~ ${fmtCn(z.endTime)}  ${(z.prize || {}).name} (prizeId=${(z.prize || {}).id})`));

    const picked = pickZone(zones, srvMs);
    if (!picked.zone) throw new Error('没有可参与的场次（全部已结束）');
    const zone = picked.zone, prizeName = (zone.prize || {}).name || `场次${zone.id}`;
    const startSrv = Number(zone.startTime), endSrv = Number(zone.endTime);
    const zoneDay = beijingDate(startSrv);
    $.log(`选定场次${zone.id}：${fmtCn(startSrv)} 开抢（${picked.active ? '进行中' : `距开始 ${((startSrv - srvMs) / 1000).toFixed(0)} 秒`}）`);
    // 早场默认不打：开抢时刻早于 cmcc_sk_min（默认 11:00）直接收工
    if (beijingMinuteOfDay(startSrv) < SK_MIN_OPEN) {
        $.log(`[秒杀] 场次${zone.id} ${fmtCn(startSrv)} 开抢，早于下限 ${SK_MIN_OPEN_RAW}，本次不抢`);
        return lines;
    }
    // 精判本周：跨周边界或活动把场次排期挪动时，"今天属于抢中那一周"这条快判可能不准，按场次开抢时间再拦一次
    if (skWeekDone(user, startSrv)) {
        $.log(`[秒杀] 场次${zone.id}(${fmtCn(startSrv)}) 所属周已于 ${user.skWinDay.slice(4, 6)}-${user.skWinDay.slice(6, 8)} 抢过，本周不再参与`);
        return lines;
    }

    const eligible = await ensureEligible(ctx);
    $.log(`秒杀资格（当日签到）: ${eligible ? '已具备' : '未获取！'}`);
    if (!eligible) {
        say('[秒杀] 当日未签到且补签失败，无法参与秒杀');
        return lines;
    }
    if (!picked.active) {
        const waitMs = startSrv - srvMs - SK_LEAD;
        if (waitMs > SK_MAX_WAIT) {
            say(`[秒杀] 距开抢还有 ${(waitMs / 60000).toFixed(1)} 分钟，超过等待上限 ${SK_MAX_WAIT / 60000} 分钟，本次跳过（定时请设在开抢前 1~2 分钟）`);
            return lines;
        }
        await waitUntil(Date.now() + waitMs, ctx);
    }

    const fired = await fireRedeem(ctx, zone, endSrv, offsetMs);
    const rmsg = ((fired.resp || {}).msg) || '';
    if (fired.reason === 'SUCCESS') {
        user.skWinDay = zoneDay;
        user.skWinPrize = prizeName;
        saveUsers();
        say(`🎉 [秒杀] 抢到 ${prizeName}（场次 ${fmtCn(startSrv)}），请去 App「我的奖品」核销`);
    } else if (/已领取|限领/.test(rmsg)) {
        // 服务端自己说"这份奖你已经领过"（含在 App 里领的），状态名却叫 WORK_ORDER_RESTRIC_LIMIT；
        // 按同样口径记入本周标记，否则本周每天 12:00 都会再白打一场
        user.skWinDay = zoneDay;
        user.skWinPrize = prizeName;
        saveUsers();
        say(`[秒杀] ${rmsg}｜${prizeName}，已记入本周抢中，本周不再参与`);
    } else {
        const reason = rmsg || SK_STOP[fired.reason] || fired.reason;
        say(`[秒杀] 未抢到: ${reason}｜${prizeName} 场次 ${fmtCn(startSrv)}`);
    }
    return lines;
}

// 服务器当前毫秒时间；sysTime 格式变化时回落到响应的 Date 头（秒级精度）
async function serverNowMs(ctx) {
    const resp = await Request({ url: `${SK_API}/sysTime`, method: 'post', headers: apiHeaders(ctx), body: {}, _respType: 'all', _timeout: 10000 });
    const body = $.toObj(resp && resp.body, {}) || {};
    const ms = Number((body.data || {}).sysTime);
    if (ms) return ms;
    $.log(`sysTime 响应格式变化: ${$.toStr(body, '{}').slice(0, 200)}`);
    const date = resp && resp.headers && (resp.headers.date || resp.headers.Date);
    const parsed = date ? Date.parse(date) : NaN;
    return isNaN(parsed) ? Date.now() : parsed;
}

// 选出当前进行中或下一场即将开始的场次
function pickZone(zones, nowMs) {
    for (const z of zones) {
        if (Number(z.startTime) <= nowMs && nowMs <= Number(z.endTime)) return { zone: z, active: true };
    }
    const upcoming = zones.filter(z => Number(z.startTime) > nowMs).sort((a, b) => Number(a.startTime) - Number(b.startTime));
    return { zone: upcoming[0] || null, active: false };
}

// 秒杀资格 = 完成当日签到；未签则先走同活动的 domark 补签
async function ensureEligible(ctx) {
    if (await todayMarkStatus(ctx) === 'marked') return true;
    $.log('今日未签到，先补签获取秒杀资格...');
    try {
        const r = await doMark(ctx, $.time('yyyyMMdd'));
        $.log(`补签响应: code=${r && r.code} status=${r && r.status} msg=${(r && r.msg) || ''}`);
    } catch (e) {
        $.log(`补签请求失败: ${e.message || e}`);
    }
    return (await todayMarkStatus(ctx)) === 'marked';
}

async function todayMarkStatus(ctx) {
    const resp = await skPost(ctx, `${SK_API}/todayMarkStatus`);
    return ((resp || {}).data || {}).markStatus || '';
}

// 睡到 target(本地毫秒)；长等时定期发请求保活会话（会话 cookie 滑动 30 分钟）
async function waitUntil(targetMs, ctx) {
    while (true) {
        const remain = targetMs - Date.now();
        if (remain <= 0) return;
        await $.wait(Math.min(remain, 480000));
        if (targetMs - Date.now() > 60000) {
            try {
                await todayMarkStatus(ctx);
                $.log(`会话心跳 ok，距开抢还有 ${((targetMs - Date.now()) / 60000).toFixed(1)} 分钟`);
            } catch (e) {
                $.log(`会话心跳失败: ${e.message || e}`);
            }
        }
    }
}

// 开抢主循环，返回 { resp, reason }
async function fireRedeem(ctx, zone, deadlineSrvMs, offsetMs) {
    const payload = { secId: String(zone.id), prizeId: String((zone.prize || {}).id) };
    $.log(`开始抢购: ${(zone.prize || {}).name} (secId=${payload.secId} prizeId=${payload.prizeId})`);

    for (let attempt = 1; attempt <= SK_MAX_ATTEMPTS; attempt++) {
        if (Date.now() + offsetMs > deadlineSrvMs) return { resp: null, reason: '场次窗口已结束' };
        const resp = await skPost(ctx, `${SK_API}/redeem`, payload);
        if (!resp) {
            await $.wait(SK_INTERVAL);
            continue;
        }
        const code = resp.code, status = resp.status;
        $.log(`第${attempt}发: code=${code} status=${status} msg=${resp.msg || ''}`);
        if (code === 'SUCCESS') return { resp, reason: 'SUCCESS' };
        if (SK_STOP[status]) return { resp, reason: status };
        // NOT_TIME_IN（提前量打早了）与其他未知错误：密集重试直到开抢/窗口结束
        await $.wait(status === 'NOT_TIME_IN' ? 50 : SK_INTERVAL);
    }
    return { resp: null, reason: `连续 ${SK_MAX_ATTEMPTS} 发未中` };
}

// 秒杀接口统一走签到会话的头，超时收紧到 10s 以便快速重试
function skPost(ctx, url, payload) {
    return Request({ url, method: 'post', headers: apiHeaders(ctx), body: payload || {}, _timeout: 10000 });
}

function pad2(n) { return String(n).padStart(2, '0'); }

// 毫秒时间戳 → 北京时间 MM-DD HH:mm:ss（不依赖设备时区）
function fmtCn(ms) {
    const d = new Date(Number(ms) + 8 * 3600000);
    const p = n => String(n).padStart(2, '0');
    return `${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

// 奖品描述：优先奖品名，没名称才用 面额+单位
function prizeText(p) {
    if (!p) return '';
    return p.name || p.prizeName || (p.prizeValue ? `${p.prizeValue}${p.prizeCategory === 'FLOW' ? 'MB' : '元'}` : '');
}

// 手机号十六进制(userCheckId) -> 尾号
// 服务端 msg 常带超长错误码方括号，日志里去掉并截断
function shortMsg(v, max = 40) {
    const t = String(v || '').replace(/错误码:\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
    return t.length > max ? t.slice(0, max) + '…' : t;
}

function phoneTail(user) {
    try {
        return String(Number('0x' + user.userCheckId)).slice(-4);
    } catch (e) {
        return '????';
    }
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

// ---------- 工具函数 ----------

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

// ---------- 运行状态缓存：呆呆(Node) 与 Loon 的读写差异 ----------
// Loon/Surge：状态只有 $persistentStore 一份，脚本写什么下一轮读什么，signDay 直接可信。
// 呆呆面板：状态有两个来源——脚本自己写的 box.dat（每轮 $.setdata/saveUsers 落盘）+ 面板按名注入的
//   process.env（env_vars 里那行是抓包 / daidai_sync 那一刻的快照，signDay 永远停在抓包那天）。
//   旧实现 Node 分支是 process.env 优先、$.getdata 兜底，快照把当天状态盖回去 ⇒ 每轮都判「今日未运行」，
//   签到/领奖/AI豆任务整天重跑。下面按「缓存优先、快照补缺」合并两份 cmcc_data。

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

// 合并 cmcc_data：缓存优先（token/sessionUid/signDay 都是脚本最后写下的），面板/网关快照只补缓存里没有的账号；
// 同一账号的日期型状态取两边较新的那个，避免 box.dat 被订阅拉取清掉后又用旧快照判成「今日未运行」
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
        if (at === undefined) {
            put(Object.assign({}, snap));
            continue;
        }
        const cur = out[at];
        const dateOf = v => String(v || '');
        if (dateOf(snap.signDay) > dateOf(cur.signDay)) cur.signDay = snap.signDay;
        // 抢中记录是「日期+奖品」成对的，日期更新才整体换
        if (dateOf(snap.skWinDay) > dateOf(cur.skWinDay)) { cur.skWinDay = snap.skWinDay; cur.skWinPrize = snap.skWinPrize; }
        if (dateOf(snap.wedSkDay) > dateOf(cur.wedSkDay)) cur.wedSkDay = snap.wedSkDay;
    }
    return out;
}

// 今日是否已运行：按合并后的 signDay 数人数（日志里能直接看出这次走的是哪条分支）
function countRunToday(list, today) {
    return (list || []).filter(a => String((a && a.signDay) || '') === String(today || '')).length;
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
// 面板侧从网关拉全部同名行补齐；但无论哪条快照，运行状态都以本机 box.dat 为准（见 mergeAccountLists），
// 否则 infra 快照里的旧 signDay 会把「今日已运行」判回未运行。
async function loadCmccData() {
    if (!$.isNode()) return;
    const cached = cacheAccounts();
    if (!cached.length) $.log(`[缓存] box.dat 里没有 cmcc_data（首次运行或缓存被清），本轮只能靠面板/网关快照判断状态`);
    const raws = await getAllEnvByName('cmcc_data');   // process.env 快照 + 网关同名行（失败时内部已记日志）
    const snapshots = [];
    for (const raw of raws) snapshots.push(...parseAccountList(raw));
    const merged = mergeAccountLists(cached, snapshots);
    if (!merged.length) return;
    const today = $.time('yyyyMMdd');
    const cacheKeys = new Set(cached.map(accountKeyOf));
    const fromCache = merged.filter(a => cacheKeys.has(accountKeyOf(a))).length;
    const runToday = countRunToday(merged, today);
    $.userArr = merged;
    $.userInfo = $.toStr(merged);
    $.log(`[账号] 共 ${merged.length} 个（box.dat ${fromCache} 个 + 面板/网关补充 ${merged.length - fromCache} 个）；`
        + `今日已运行 ${runToday} 个，待运行 ${merged.length - runToday} 个`);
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
        // HTTP 层超时（2026-11-28）：_timeout 只是 JS 层 Promise.race 的兜底计时，不传给 $httpClient 时
        // Loon 用自身默认（约 10s）先掐断，长耗时请求（网关跑 wasm、c1 复验）会报 LNHTTPClientDomain Code=1。
        // 仅当调用方显式传 _httpTimeout 时才写入 options.timeout，其它分支不传、行为保持原样。
        if (options._httpTimeout) { options.timeout = Number(options._httpTimeout); delete options._httpTimeout; }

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

// 脚本执行入口: 抓取模式按 URL 分流(风控令牌走响应侧、autoLogin 与 Cookie 走请求侧), 否则 → 定时任务模式
!(async () => {
    if (typeof $response !== 'undefined' && /decision-engine\/udid\/c1/i.test(($response.url || ($request || {}).url || ''))) {
        // c1: response 挂钩收割 p3/_zw，$request 可用时顺带兜底 param；Qx 的 response hook 无请求头，由 GetC1Param 的专用挂钩补
        GetRiskToken($response);
    } else if (typeof $request !== `undefined`) {
        const u = $request.url || '';
        if (/uamrandcodelogin\/autoLogin/i.test(u)) GetAutoLogin();
        else if (/yxfk\.market\.chinamobile\.com:8081\/mgt\/decision-engine\/udid\/c1/i.test(u)) GetC1Param($request);   // c1 请求头 param（设备常量，c1 复验必需品）
        else if (/dev\.coc\.10086\.cn\/coc3\/(gr|coc3-market[^/]*|gateway-route)\//i.test(u)) GetCoc3Jar($request);   // 权益市场页的整套设备 cookie（抽奖要用同源身份）
        else GetCookie();
    } else {
        await loadCmccData();  // 面板侧从网关合并两台手机的全部账号（cmcc_data 同名多行注入会冲突）
        await main();  // 主函数
    }
})()
    .catch((e) => $.Messages.push(e.message || e) && $.logErr(e))
    .finally(async () => {
        await sendMsg($.Messages.join('\n').trimStart().trimEnd());  // 推送通知
        if ($.daidaiTasks && $.daidaiTasks.length) await Promise.all($.daidaiTasks);
        $.isNode() || $.done();
    });

// prettier-ignore
function Env(t, e) { class s { constructor(t) { this.env = t } send(t, e = "GET") { t = "string" == typeof t ? { url: t } : t; let s = this.get; return "POST" === e && (s = this.post), new Promise(((e, r) => { s.call(this, t, ((t, s, a) => { t ? r(t) : e(s) })) })) } get(t) { return this.send.call(this.env, t) } post(t) { return this.send.call(this.env, t, "POST") } } return new class { constructor(t, e) { this.name = t, this.http = new s(this), this.data = null, this.dataFile = "box.dat", this.logs = [], this.isMute = !1, this.isNeedRewrite = !1, this.logSeparator = "\n", this.encoding = "utf-8", this.startTime = (new Date).getTime(), Object.assign(this, e), this.log("", `🔔${this.name}, 开始!`) } getEnv() { return "undefined" != typeof $environment && $environment["surge-version"] ? "Surge" : "undefined" != typeof $environment && $environment["stash-version"] ? "Stash" : "undefined" != typeof module && module.exports ? "Node.js" : "undefined" != typeof $task ? "Quantumult X" : "undefined" != typeof $loon ? "Loon" : "undefined" != typeof $rocket ? "Shadowrocket" : void 0 } isNode() { return "Node.js" === this.getEnv() } isQuanX() { return "Quantumult X" === this.getEnv() } isSurge() { return "Surge" === this.getEnv() } isLoon() { return "Loon" === this.getEnv() } isShadowrocket() { return "Shadowrocket" === this.getEnv() } isStash() { return "Stash" === this.getEnv() } toObj(t, e = null) { try { return JSON.parse(t) } catch { return e } } toStr(t, e = null) { try { return JSON.stringify(t) } catch { return e } } getjson(t, e) { let s = e; if (this.getdata(t)) try { s = JSON.parse(this.getdata(t)) } catch { } return s } setjson(t, e) { try { return this.setdata(JSON.stringify(t), e) } catch { return !1 } } getScript(t) { return new Promise((e => { this.get({ url: t }, ((t, s, r) => e(r))) })) } runScript(t, e) { return new Promise((s => { let r = this.getdata("@chavy_boxjs_userCfgs.httpapi"); r = r ? r.replace(/\n/g, "").trim() : r; let a = this.getdata("@chavy_boxjs_userCfgs.httpapi_timeout"); a = a ? 1 * a : 20, a = e && e.timeout ? e.timeout : a; const [i, o] = r.split("@"), n = { url: `http://${o}/v1/scripting/evaluate`, body: { script_text: t, mock_type: "cron", timeout: a }, headers: { "X-Key": i, Accept: "*/*" }, timeout: a }; this.post(n, ((t, e, r) => s(r))) })).catch((t => this.logErr(t))) } loaddata() { if (!this.isNode()) return {}; { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e); if (!s && !r) return {}; { const r = s ? t : e; try { return JSON.parse(this.fs.readFileSync(r)) } catch (t) { return {} } } } } writedata() { if (this.isNode()) { this.fs = this.fs ? this.fs : require("fs"), this.path = this.path ? this.path : require("path"); const t = this.path.resolve(this.dataFile), e = this.path.resolve(process.cwd(), this.dataFile), s = this.fs.existsSync(t), r = !s && this.fs.existsSync(e), a = JSON.stringify(this.data); s ? this.fs.writeFileSync(t, a) : r ? this.fs.writeFileSync(e, a) : this.fs.writeFileSync(t, a) } } lodash_get(t, e, s = void 0) { const r = e.replace(/\[(\d+)\]/g, ".$1").split("."); let a = t; for (const t of r) if (a = Object(a)[t], void 0 === a) return s; return a } lodash_set(t, e, s) { return Object(t) !== t || (Array.isArray(e) || (e = e.toString().match(/[^.[\]]+/g) || []), e.slice(0, -1).reduce(((t, s, r) => Object(t[s]) === t[s] ? t[s] : t[s] = Math.abs(e[r + 1]) >> 0 == +e[r + 1] ? [] : {}), t)[e[e.length - 1]] = s), t } getdata(t) { let e = this.getval(t); if (/^@/.test(t)) { const [, s, r] = /^@(.*?)\.(.*?)$/.exec(t), a = s ? this.getval(s) : ""; if (a) try { const t = JSON.parse(a); e = t ? this.lodash_get(t, r, "") : e } catch (t) { e = "" } } return e } setdata(t, e) { let s = !1; if (/^@/.test(e)) { const [, r, a] = /^@(.*?)\.(.*?)$/.exec(e), i = this.getval(r), o = r ? "null" === i ? null : i || "{}" : "{}"; try { const e = JSON.parse(o); this.lodash_set(e, a, t), s = this.setval(JSON.stringify(e), r) } catch (e) { const i = {}; this.lodash_set(i, a, t), s = this.setval(JSON.stringify(i), r) } } else s = this.setval(t, e); return s } getval(t) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.read(t); case "Quantumult X": return $prefs.valueForKey(t); case "Node.js": return this.data = this.loaddata(), this.data[t]; default: return this.data && this.data[t] || null } } setval(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": return $persistentStore.write(t, e); case "Quantumult X": return $prefs.setValueForKey(t, e); case "Node.js": return this.data = this.loaddata(), this.data[e] = t, this.writedata(), !0; default: return this.data && this.data[e] || null } } initGotEnv(t) { this.got = this.got ? this.got : require("got"), this.cktough = this.cktough ? this.cktough : require("tough-cookie"), this.ckjar = this.ckjar ? this.ckjar : new this.cktough.CookieJar, t && (t.headers = t.headers ? t.headers : {}, void 0 === t.headers.Cookie && void 0 === t.cookieJar && (t.cookieJar = this.ckjar)) } get(t, e = (() => { })) { switch (t.headers && (delete t.headers["Content-Type"], delete t.headers["Content-Length"], delete t.headers["content-type"], delete t.headers["content-length"]), t.params && (t.url += "?" + this.queryStr(t.params)), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient.get(t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let s = require("iconv-lite"); this.initGotEnv(t), this.got(t).on("redirect", ((t, e) => { try { if (t.headers["set-cookie"]) { const s = t.headers["set-cookie"].map(this.cktough.Cookie.parse).toString(); s && this.ckjar.setCookieSync(s, null), e.cookieJar = this.ckjar } } catch (t) { this.logErr(t) } })).then((t => { const { statusCode: r, statusCode: a, headers: i, rawBody: o } = t, n = s.decode(o, this.encoding); e(null, { status: r, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: r, response: a } = t; e(r, a, a && s.decode(a.rawBody, this.encoding)) })) } } post(t, e = (() => { })) { const s = t.method ? t.method.toLocaleLowerCase() : "post"; switch (t.body && t.headers && !t.headers["Content-Type"] && !t.headers["content-type"] && (t.headers["content-type"] = "application/x-www-form-urlencoded"), t.headers && (delete t.headers["Content-Length"], delete t.headers["content-length"]), void 0 === t.followRedirect || t.followRedirect || ((this.isSurge() || this.isLoon()) && (t["auto-redirect"] = !1), this.isQuanX() && (t.opts ? t.opts.redirection = !1 : t.opts = { redirection: !1 })), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: this.isSurge() && this.isNeedRewrite && (t.headers = t.headers || {}, Object.assign(t.headers, { "X-Surge-Skip-Scripting": !1 })), $httpClient[s](t, ((t, s, r) => { !t && s && (s.body = r, s.statusCode = s.status ? s.status : s.statusCode, s.status = s.statusCode), e(t, s, r) })); break; case "Quantumult X": t.method = s, this.isNeedRewrite && (t.opts = t.opts || {}, Object.assign(t.opts, { hints: !1 })), $task.fetch(t).then((t => { const { statusCode: s, statusCode: r, headers: a, body: i, bodyBytes: o } = t; e(null, { status: s, statusCode: r, headers: a, body: i, bodyBytes: o }, i, o) }), (t => e(t && t.error || "UndefinedError"))); break; case "Node.js": let r = require("iconv-lite"); this.initGotEnv(t); const { url: a, ...i } = t; this.got[s](a, i).then((t => { const { statusCode: s, statusCode: a, headers: i, rawBody: o } = t, n = r.decode(o, this.encoding); e(null, { status: s, statusCode: a, headers: i, rawBody: o, body: n }, n) }), (t => { const { message: s, response: a } = t; e(s, a, a && r.decode(a.rawBody, this.encoding)) })) } } time(t, e = null) { const s = e ? new Date(e) : new Date; let r = { "M+": s.getMonth() + 1, "d+": s.getDate(), "H+": s.getHours(), "m+": s.getMinutes(), "s+": s.getSeconds(), "q+": Math.floor((s.getMonth() + 3) / 3), S: s.getMilliseconds() }; /(y+)/.test(t) && (t = t.replace(RegExp.$1, (s.getFullYear() + "").substr(4 - RegExp.$1.length))); for (let e in r) new RegExp("(" + e + ")").test(t) && (t = t.replace(RegExp.$1, 1 == RegExp.$1.length ? r[e] : ("00" + r[e]).substr(("" + r[e]).length))); return t } queryStr(t) { let e = ""; for (const s in t) { let r = t[s]; null != r && "" !== r && ("object" == typeof r && (r = JSON.stringify(r)), e += `${s}=${r}&`) } return e = e.substring(0, e.length - 1), e } msg(e = t, s = "", r = "", a) { const i = t => { switch (typeof t) { case void 0: return t; case "string": switch (this.getEnv()) { case "Surge": case "Stash": default: return { url: t }; case "Loon": case "Shadowrocket": return t; case "Quantumult X": return { "open-url": t }; case "Node.js": return }case "object": switch (this.getEnv()) { case "Surge": case "Stash": case "Shadowrocket": default: return { url: t.url || t.openUrl || t["open-url"] }; case "Loon": return { openUrl: t.openUrl || t.url || t["open-url"], mediaUrl: t.mediaUrl || t["media-url"] }; case "Quantumult X": return { "open-url": t["open-url"] || t.url || t.openUrl, "media-url": t["media-url"] || t.mediaUrl, "update-pasteboard": t["update-pasteboard"] || t.updatePasteboard }; case "Node.js": return }default: return } }; if (!this.isMute) switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": default: $notification.post(e, s, r, i(a)); break; case "Quantumult X": $notify(e, s, r, i(a)); case "Node.js": }if (!this.isMuteLog) { let t = ["", "==============📣系统通知📣=============="]; t.push(e), s && t.push(s), r && t.push(r), console.log(t.join("\n")), this.logs = this.logs.concat(t) } } log(...t) { t.length > 0 && (this.logs = [...this.logs, ...t]), console.log(t.join(this.logSeparator)) } logErr(t, e) { switch (this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: this.log("", `❗️${this.name}, 错误!`, t); break; case "Node.js": this.log("", `❗️${this.name}, 错误!`, t.stack) } } wait(t) { return new Promise((e => setTimeout(e, t))) } done(t = {}) { const e = ((new Date).getTime() - this.startTime) / 1e3; switch (this.log("", `🔔${this.name}, 结束! 🕛 ${e} 秒`), this.log(), this.getEnv()) { case "Surge": case "Loon": case "Stash": case "Shadowrocket": case "Quantumult X": default: $done(t); break; case "Node.js": process.exit(1) } } }(t, e) }
