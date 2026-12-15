/* Ручка статистики: POST /api/stat (Cloudflare Pages Function).
   Принимает JSON от stats.js, дописывает геоданные Cloudflare и шлёт в Telegram.
   Секреты TG_BOT_TOKEN и TG_USER — в настройках проекта Cloudflare, не в коде. */

const ALLOWED = [
  "https://makhnanov.github.io",
  "https://shashlik-fish-beer.pages.dev",
];
const okOrigin = (o) =>
  !o || ALLOWED.includes(o) ||
  /^https:\/\/[a-z0-9-]+\.shashlik-fish-beer\.pages\.dev$/.test(o) ||   // превью-деплои
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);

const cors = (o) => ({
  "Access-Control-Allow-Origin": okOrigin(o) && o ? o : ALLOWED[0],
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Vary": "Origin",
});

const esc = (v) => String(v ?? "").slice(0, 3000)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/* грубое «что за устройство» из User-Agent — для беглого чтения в Telegram */
function device(ua = "") {
  const os =
    /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" :
    /Android/.test(ua) ? "Android" + ((ua.match(/Android ([\d.]+)/) || [])[1] ? " " + ua.match(/Android ([\d.]+)/)[1] : "") :
    /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" :
    /Linux/.test(ua) ? "Linux" : "?";
  const br =
    /YaBrowser/.test(ua) ? "Яндекс Браузер" : /Instagram/.test(ua) ? "Instagram" :
    /WhatsApp/.test(ua) ? "WhatsApp" : /Telegram/.test(ua) ? "Telegram" :
    /SamsungBrowser/.test(ua) ? "Samsung" : /Edg\//.test(ua) ? "Edge" :
    /OPR\//.test(ua) ? "Opera" : /Firefox|FxiOS/.test(ua) ? "Firefox" :
    /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "?";
  return os + " · " + br;
}

function render(d, request) {
  const cf = request.cf || {};
  const ip = request.headers.get("CF-Connecting-IP") || "";
  const place = [cf.city, cf.region, cf.country].filter(Boolean).join(", ");
  const src = /github\.io/.test(d.host) ? "GitHub" : /pages\.dev/.test(d.host) ? "Cloudflare" : d.host;
  const where = d.page === "yandex.html" ? "Яндекс-меню"
              : d.page === "chocofood.html" ? "Chocofood-меню"
              : d.table ? "Столик " + d.table : "без столика";

  const head = d.type === "order" ? "🧾 <b>Заказ</b>" : "👀 <b>Заход</b>";
  const lines = [
    `${head} · ${esc(where)} · ${esc(d.lang)} · ${esc(src)}`,
    `🔗 ${esc(d.url)}`,
    `📱 ${esc(device(d.ua))}, экран ${esc(d.screen)} @${esc(d.dpr)}x, окно ${esc(d.viewport)}${d.orient ? ", " + esc(d.orient) : ""}`,
    "📍 " + [place || "?", cf.asOrganization, ip].filter(Boolean).map(esc).join(" · "),
    `🕒 ${esc(d.localTime)} (${esc(d.tz)}) · языки ${esc(d.langs)}`,
    `🔁 гость ${esc(d.vid)}, заход №${esc(d.visits)}` + (d.type === "order" ? `, на странице ${esc(d.secOnPage)} с` : ""),
  ];
  if (d.referrer) lines.push(`↩️ пришёл с ${esc(d.referrer)}`);
  const extra = [d.net && "сеть " + d.net, d.cpu && d.cpu + " ядер", d.mem && d.mem + " ГБ",
                 d.touch ? "тач" : "без тача", d.dark && "тёмная тема", d.standalone && "как приложение"]
                .filter(Boolean).join(", ");
  lines.push(`⚙️ ${esc(extra)}`);
  lines.push(`<i>${esc(d.ua)}</i>`);
  if (d.type === "order") {
    lines.push("");
    lines.push(`💰 <b>${esc(d.total)} ₸</b>`);
    lines.push(`<pre>${esc(String(d.text || "").replace(/\*/g, ""))}</pre>`);
  }
  return lines.join("\n");
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: cors(request.headers.get("Origin")) });
}

export async function onRequestGet() {
  return new Response("stat: ok\n", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin");
  const h = cors(origin);
  if (!okOrigin(origin)) return new Response("forbidden", { status: 403, headers: h });

  const raw = await request.text();
  if (raw.length > 16000) return new Response("too large", { status: 413, headers: h });
  let d;
  try { d = JSON.parse(raw); } catch { return new Response("bad json", { status: 400, headers: h }); }
  if (d.type === "visit") return new Response("ok", { headers: h });   // заходы не шлём: старые stats.js в кэше браузеров
  if (d.type !== "order") return new Response("bad type", { status: 400, headers: h });

  const r = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: env.TG_USER,
      text: render(d, request).slice(0, 4000),
      parse_mode: "HTML",
      disable_web_page_preview: true,
      disable_notification: d.type === "visit",   // заходы тихо, заказы — со звуком
    }),
  });
  return new Response(r.ok ? "ok" : "tg error", { status: r.ok ? 200 : 502, headers: h });
}
