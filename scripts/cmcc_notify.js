/*
 脚本名称: 中国移动 · key 捕获通知 (CMCC Key Notify)
 脚本说明: 请求阶段脚本。页面注入的 hook 把捕获到的 AES key / IV 挂在
           X-CMCC-K / X-CMCC-IV 请求头上, 本脚本在 Loon 请求阶段读取它们:
             1) 发系统通知 (同一 key 只通知一次, 去重靠 $persistentStore)
             2) 把这两个头从请求里删掉, 服务端不会看到自定义头
             3) 最近 5 组 key 存入 $persistentStore, 供事后回读
 更新日期: 2026-12-05
 配合: cmcc_key_capture.js (响应阶段注入) + cmcc_key_capture.lpx 规则
------------------------------------------
*/
(function () {
  "use strict";

  if (typeof $request !== "object" || !$request.headers) {
    $done({});
    return;
  }

  // ---------- 解析 $argument（对象 / JSON 串 / key=value& 串） ----------
  var ARGUMENTS = {};
  if (typeof $argument === "object" && $argument !== null) {
    ARGUMENTS = $argument;
  } else if (typeof $argument === "string" && $argument.trim().length > 0) {
    try {
      ARGUMENTS = JSON.parse($argument);
    } catch (e) {
      $argument.split("&").forEach(function (pair) {
        var parts = pair.split("=");
        if (parts.length === 2) ARGUMENTS[parts[0].trim()] = parts[1].trim();
      });
    }
  }
  var NotifyKey = true;
  if (ARGUMENTS["NotifyKey"] !== undefined && ARGUMENTS["NotifyKey"] !== null) {
    var nv = String(ARGUMENTS["NotifyKey"]).toLowerCase();
    NotifyKey = nv === "true" || nv === "1";
  }

  var hd = $request.headers;
  function pick(name) {
    var low = name.toLowerCase();
    for (var k in hd) {
      if (Object.prototype.hasOwnProperty.call(hd, k) && String(k).toLowerCase() === low) {
        return String(hd[k]);
      }
    }
    return "";
  }

  var key = pick("X-CMCC-K");
  var iv = pick("X-CMCC-IV");

  if (!key && !iv) {
    $done({});
    return;
  }

  // ---------- 去掉自定义头, 不带到上游 ----------
  var cleaned = {};
  for (var k2 in hd) {
    if (!Object.prototype.hasOwnProperty.call(hd, k2)) continue;
    var lk = String(k2).toLowerCase();
    if (lk === "x-cmcc-k" || lk === "x-cmcc-iv") continue;
    cleaned[k2] = hd[k2];
  }

  var url = String($request.url || "");
  var where = url.replace(/^https?:\/\//, "").split("?")[0];
  if (where.length > 70) where = where.slice(0, 70) + "…";

  // ---------- 去重 + 历史 ----------
  var sig = key + "|" + iv;
  var last = "";
  try {
    last = String($persistentStore.read("cmcc_last_sig") || "");
  } catch (e) {}
  var isNew = sig !== last;

  if (isNew) {
    try {
      $persistentStore.write(sig, "cmcc_last_sig");
    } catch (e) {}

    // 历史: 最多 5 组
    var hist = [];
    try {
      var raw = $persistentStore.read("cmcc_key_history");
      if (raw) hist = JSON.parse(raw);
      if (!Array.isArray(hist)) hist = [];
    } catch (e) {
      hist = [];
    }
    hist.unshift({ t: Date.now(), key: key, iv: iv, url: where });
    if (hist.length > 5) hist = hist.slice(0, 5);
    try {
      $persistentStore.write(JSON.stringify(hist), "cmcc_key_history");
    } catch (e) {}

    // ---------- 通知（Loon 自带 $notification.post，与仓库其他脚本同一 API）----------
    if (NotifyKey) {
      var title = "中国移动 · key 已捕获";
      var subtitle = (key ? "KEY " + key.length * 4 + "bit" : "无 KEY") + (iv ? " · IV 有" : "");
      var body = "K=" + (key || "-") + "\nIV=" + (iv || "-") + "\n" + where;
      try {
        $notification.post(title, subtitle, body);
      } catch (e) {}
      // 与仓库 Env 的日志风格一致：脚本日志里也留一份
      try {
        console.log(
          "\n==============📣系统通知📣==============\n" +
            title + "\n" + subtitle + "\n" + body
        );
      } catch (e) {}
    }
  }

  $done({ headers: cleaned });
})();