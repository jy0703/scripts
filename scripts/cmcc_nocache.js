/*
 脚本名称: 中国移动 · 强制回源（禁用 304 协商缓存）
 脚本说明: 请求阶段脚本。活动页 HTML 与 coc3 资源带 ETag/Last-Modified,
           页面二次进入时浏览器发 If-None-Match / If-Modified-Since,
           服务端回 304 且无 body —— 此时响应阶段的注入脚本拿不到内容,
           注入静默失效（HAR 实证: 26xysrqtybld 页 304 + if-none-match）。
           本脚本删掉这两个条件头, 强制服务端返回 200 完整 body,
           注入才有内容可改。
 更新日期: 2026-12-05
------------------------------------------
*/
(function () {
  "use strict";

  if (typeof $request !== "object" || !$request.headers) {
    $done({});
    return;
  }

  var url = String($request.url || "");

  // 只处理需要注入的目标：活动页 HTML + coc3 资源 + wheel 胶水
  var need =
    /^https:\/\/dev\.coc\.10086\.cn\/coc3\/canvas\//.test(url) ||
    /^https:\/\/dev\.coc\.10086\.cn\/coc3\/.*\.(?:js|html)(?:\?|$)/.test(url) ||
    /^https:\/\/res\.coc\.10086\.cn\/res\/cdn\/coc1-online\/fixedPath\/coc3\//.test(url) ||
    /^https:\/\/res\.coc\.10086\.cn\/res\/cdn\/coc1\/fixedPath\/.*rightsmarket-h5-canvas.*\.(?:js|json)(?:\?|$)/.test(url) ||
    /^https:\/\/dev\.coc\.10086\.cn\/coc\/web6\/dailyLoginEvent\//.test(url);

  if (!need) {
    $done({});
    return;
  }

  var out = {};
  var stripped = 0;
  for (var k in $request.headers) {
    if (!Object.prototype.hasOwnProperty.call($request.headers, k)) continue;
    var lk = String(k).toLowerCase();
    if (lk === "if-none-match" || lk === "if-modified-since") {
      stripped++;
      continue;
    }
    out[k] = $request.headers[k];
  }

  if (stripped > 0) {
    try {
      console.log("[CMCC-NOCACHE] strip " + stripped + " conditional header(s): " + url.slice(0, 100));
    } catch (e) {}
  }

  $done({ headers: out });
})();