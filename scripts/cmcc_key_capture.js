/*
 脚本名称: 中国移动 · 活动页 key 捕获取证 (CMCC Key Capture)
 脚本说明: 对 dev.coc.10086.cn 活动页 HTML/JS 注入 hook, 捕获 wasm roto 链路
           使用的 AES 会话密钥, 经 console.log 与自定义请求头泄漏,
           供 Loon 日志 / Web Inspector 回读, 用于离线复算定位明文差。
           覆盖两条链路:
             · 七日打卡 dailyLoginEvent (wheel_bg.wasm)
             · coc3 抽奖/三日签 rightsmarket-h5-canvas (wheel_bg_coc3-0.0.8.wasm)
           两份 wasm 共用同一个随机数出口 globalThis.crypto.getRandomValues,
           故 JS 层单点 hook 即可全部覆盖。
           仅用于学术研究; 不获取服务端 RSA 私钥 (私钥只存在于服务端)。
 更新日期: 2026-12-05
 开关(通过 Loon [Argument] 传入 $argument):
   EnableInject  (默认 true)  是否注入 hook; false = 原样放行响应
   LeakHeader    (默认 true)  是否附加 X-CMCC-K / X-CMCC-IV 泄漏头
   HookWasm      (默认 true)  是否包装 WebAssembly roto/g_dt 导出
------------------------------------------
*/
(function () {
  "use strict";

  if (
    typeof $response !== "object" ||
    Number($response.status) !== 200 ||
    !$response.body ||
    typeof $request !== "object" ||
    !$request.url
  ) {
    $done({});
    return;
  }

  // ---------- 解析 $argument（对象 / JSON 字符串 / key=value& 串） ----------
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
  function boolOf(key, def) {
    var v = ARGUMENTS[key];
    if (v === undefined || v === null) return def;
    return String(v).toLowerCase() === "true" || String(v) === "1";
  }
  var EnableInject = boolOf("EnableInject", true);
  var LeakHeader = boolOf("LeakHeader", true);
  var HookWasm = boolOf("HookWasm", true);
  if (!EnableInject) {
    $done({});
    return;
  }

  // ---------- 按开关组装 hook（注入到页面的代码在浏览器内运行） ----------
  var hookLines = [
    ";(function(){",
    "if(window.__cmccK){return}window.__cmccK={draws:[],wasm:[],armed:true,lastKey:null,lastIv:null};",
    "function hx(u8){var s='',i;for(i=0;i<u8.length;i++){s+=(u8[i]<16?'0':'')+u8[i].toString(16)}return s}",
    // 单点 hook: wasm 的 __wbg_getRandomValues 最终调回这里
    // 记录全部 draw; 32 字节 = AES-256-GCM key, 12 字节 = IV
    "try{var g=crypto.getRandomValues.bind(crypto);",
    "crypto.getRandomValues=function(a){var r=g(a);",
    "try{if(a&&a.length){var h=hx(a);",
    "window.__cmccK.draws.push({t:Date.now(),len:a.length,hex:h});",
    "if(a.length===32){window.__cmccK.lastKey=h;console.log('[CMCC-KEY] len=32 hex='+h)}",
    "else if(a.length===12){window.__cmccK.lastIv=h;console.log('[CMCC-IV] len=12 hex='+h)}",
    "else if(a.length===8||a.length===16){window.__cmccK.lastKey=h;console.log('[CMCC-KEY] len='+a.length+' hex='+h)}",
    "}}catch(e){}",
    "return r}}catch(e){console.log('[CMCC-K] grv hook failed')}"
  ];
  if (HookWasm) {
    hookLines = hookLines.concat([
      // wrap Wasm exports roto/g_dt/roto_simple
      "try{function wrap(ex){if(!ex)return;Object.keys(ex).forEach(function(k){",
      "if(/roto|g_dt/.test(k)&&typeof ex[k]==='function'){var f=ex[k].bind?ex[k].bind(ex):ex[k];",
      "ex[k]=function(){var a=Array.prototype.slice.call(arguments).map(function(x){return typeof x==='string'?{s:x.length,h:x.slice(0,160)}:{t:typeof x}});",
      "try{window.__cmccK.wasm.push({f:k,args:a,t:Date.now()});console.log('[CMCC-WASM] '+k+' '+JSON.stringify(a).slice(0,500))}catch(e2){}",
      "return f.apply(ex,arguments)}}})}",
      "var OI=WebAssembly.Instance;if(OI)WebAssembly.Instance=new Proxy(OI,{construct:function(T,a){var i=new T.apply(null,a);try{wrap(i&&i.exports)}catch(e){}return i}});",
      "var oi2=WebAssembly.instantiate;if(oi2)WebAssembly.instantiate=function(buf,imp){var p=oi2.apply(this,arguments);",
      "if(p&&p.then)return p.then(function(m){try{wrap(m&&m.instance&&m.instance.exports)}catch(e){}return m});",
      "try{wrap(p&&p.instance&&p.instance.exports)}catch(e){}return p}}catch(e){console.log('[CMCC-K] wasm wrap failed')}"
    ]);
  }
  if (LeakHeader) {
    hookLines = hookLines.concat([
      // 泄漏: key / iv 各一个头, fetch 与 XHR 都挂
      "try{var of=window.fetch;if(of)window.fetch=function(inp,init){",
      "var u=typeof inp==='string'?inp:(inp&&inp.url)||String(inp);",
      // 只挂同源请求: 跨域自定义头会触发预检, 反而把页面搞坏
      "try{if(/^https?:\\/\\/dev\\.coc\\.10086\\.cn\\//.test(u)){init=init||{};var hd=init.headers?new Headers(init.headers):new Headers();",
      "if(window.__cmccK.lastKey&&!hd.has('X-CMCC-K'))hd.set('X-CMCC-K',window.__cmccK.lastKey);",
      "if(window.__cmccK.lastIv&&!hd.has('X-CMCC-IV'))hd.set('X-CMCC-IV',window.__cmccK.lastIv);",
      "init.headers=hd}}catch(e){}",
      "return of.call(this,inp,init)}}catch(e){}",
      "try{var xo=XMLHttpRequest.prototype.open,xs=XMLHttpRequest.prototype.send;",
      "XMLHttpRequest.prototype.open=function(m,u){this.__u=u;return xo.apply(this,arguments)};",
      "XMLHttpRequest.prototype.send=function(b){",
      "try{if(this.__u&&/^https?:\\/\\/dev\\.coc\\.10086\\.cn\\//.test(this.__u)){",
      "if(window.__cmccK.lastKey)this.setRequestHeader('X-CMCC-K',window.__cmccK.lastKey);",
      "if(window.__cmccK.lastIv)this.setRequestHeader('X-CMCC-IV',window.__cmccK.lastIv);",
      "}}catch(e){}",
      "return xs.apply(this,arguments)}}catch(e){}"
    ]);
  }
  hookLines.push("console.log('[CMCC-K] injection armed');");
  hookLines.push("})();");
  var HOOK = hookLines.join("");

  var responseBody = $response.body; // base64
  var url = String($request.url);
  var decoded = "";
  try {
    decoded = $utils.base64Decode(responseBody);
  } catch (e) {
    try {
      decoded = atob(responseBody);
    } catch (e2) {
      $done({});
      return;
    }
  }
  if (!decoded || decoded.length < 20) {
    $done({});
    return;
  }

  var isHtml = /<html|<!doctype/i.test(decoded.slice(0, 400));
  var out = decoded;
  if (isHtml) {
    var m = decoded.match(/<head[^>]*>/i);
    if (m) {
      var end = m.index + m[0].length;
      out = decoded.slice(0, end) + "\n<script>" + HOOK + "</script>\n" + decoded.slice(end);
    } else {
      out = "<script>" + HOOK + "</script>\n" + decoded;
    }
  } else if (/\.js(\?|$)/i.test(url)) {
    out = HOOK + "\n" + decoded;
  } else {
    $done({});
    return;
  }

  var headers = {};
  if (typeof $response.headers === "object" && $response.headers) {
    for (var k in $response.headers) {
      if (Object.prototype.hasOwnProperty.call($response.headers, k)) {
        var lk = String(k).toLowerCase();
        if (lk !== "content-length" && lk !== "content-encoding") headers[k] = $response.headers[k];
      }
    }
  }

  var encoded = "";
  try {
    encoded = $utils.base64Encode(out);
  } catch (e) {
    try {
      encoded = btoa(out);
    } catch (e2) {
      $done({});
      return;
    }
  }
  $done({ status: $response.status || 200, headers: headers, body: encoded });
})();