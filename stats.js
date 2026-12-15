/* Статистика: заход на страницу и нажатие «Отправить заказ».
   Шлёт данные в ручку на Cloudflare (functions/api/stat.js), она — в Telegram.
   Подключается и на GitHub Pages, и на Cloudflare Pages: адрес ручки абсолютный.
   Тип text/plain + sendBeacon — без CORS-предзапроса и не теряется при уходе со страницы. */
(function(){
  var ENDPOINT = "https://shashlik-fish-beer.pages.dev/api/stat";

  function ls(k, v){
    try {
      if (v === undefined) return localStorage.getItem(k);
      localStorage.setItem(k, v);
    } catch(e){ return null; }
  }

  /* анонимный id браузера и номер захода — чтобы отличать новых гостей от вернувшихся */
  var vid = ls("kafe_vid");
  if (!vid){ vid = Math.random().toString(36).slice(2, 10); ls("kafe_vid", vid); }
  var visits = (parseInt(ls("kafe_visits"), 10) || 0) + 1;
  ls("kafe_visits", String(visits));
  var started = Date.now();

  function info(){
    var s = window.screen || {}, n = navigator, c = n.connection || {};
    var tz = "";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch(e){}
    return {
      url:       location.href,
      host:      location.host,
      page:      location.pathname.split("/").pop() || "index.html",
      table:     typeof window.TABLE === "string" ? window.TABLE : "",
      lang:      document.documentElement.lang || "",
      screen:    s.width + "x" + s.height,
      viewport:  window.innerWidth + "x" + window.innerHeight,
      dpr:       window.devicePixelRatio || 1,
      orient:    (s.orientation && s.orientation.type) || "",
      ua:        n.userAgent,
      langs:     (n.languages || [n.language]).join(","),
      tz:        tz,
      localTime: new Date().toString().slice(0, 24),
      referrer:  document.referrer,
      touch:     n.maxTouchPoints || 0,
      cpu:       n.hardwareConcurrency || 0,
      mem:       n.deviceMemory || 0,
      net:       c.effectiveType || "",
      dark:      !!(window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches),
      standalone: !!(window.matchMedia && matchMedia("(display-mode: standalone)").matches),
      vid:       vid,
      visits:    visits,
      secOnPage: Math.round((Date.now() - started) / 1000)
    };
  }

  function send(type, extra){
    var p = info();
    p.type = type;
    if (extra) for (var k in extra) p[k] = extra[k];
    var body = JSON.stringify(p);
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, new Blob([body], {type: "text/plain"}))) return;
    } catch(e){}
    try {
      fetch(ENDPOINT, {method: "POST", body: body, keepalive: true, mode: "no-cors",
                       headers: {"Content-Type": "text/plain"}});
    } catch(e){}
  }

  window.kafeStat = send;

  /* заход — после загрузки, когда язык и столик уже определены */
  if (document.readyState === "complete") send("visit");
  else window.addEventListener("load", function(){ send("visit"); });
})();
