/* Ручка цен: /api/prices (Cloudflare Pages Function + KV).
   GET — всем: {prices: {"<k позиции>": цена}, names: {"<k>": "название"}, updated}.
         Это только изменённые цены; остальные берутся из MENU в index.html.
         k — постоянный скрытый ключ позиции из MENU (не меняется при переименовании).
         Старый формат ключа «<id категории>/<название>» ещё принимаем: сайт его понимает,
         а админка при сохранении переводит на k.
   PUT — только с паролем (заголовок Authorization: Bearer <пароль>):
         тело {prices: {...}} целиком заменяет сохранённое.
   Привязки: KV-хранилище PRICES (wrangler.toml), секрет ADMIN_PASSWORD;
   о каждом изменении пишет в Telegram (TG_BOT_TOKEN, TG_USER — те же, что у stat.js). */

const KEY = "prices";
const MAX_ITEMS = 2000;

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
  "Access-Control-Allow-Methods": "GET, PUT, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
});

const json = (data, status, headers) => new Response(JSON.stringify(data), {
  status, headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
});

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/* сравнение пароля за постоянное время: сравниваем хэши одинаковой длины */
async function passwordOk(given, expected) {
  if (!given || !expected) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([given, expected].map(
    (s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  return crypto.subtle.timingSafeEqual(a, b);
}

function validPrices(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return "prices должен быть объектом";
  const keys = Object.keys(p);
  if (keys.length > MAX_ITEMS) return "слишком много позиций";
  for (const k of keys) {
    if (k.length > 200 || !(/^[a-z0-9-]{1,60}$/.test(k) || k.includes("/"))) return "плохой ключ: " + k.slice(0, 50);
    const v = p[k];
    if (!Number.isInteger(v) || v < 0 || v > 10_000_000) return "плохая цена у «" + k.slice(0, 50) + "»";
  }
  return "";
}

/* названия позиций — только для сообщения в Telegram; необязательны */
function cleanNames(n, prices) {
  const out = {};
  if (!n || typeof n !== "object" || Array.isArray(n)) return out;
  for (const k of Object.keys(prices)) {
    if (typeof n[k] === "string" && n[k].length <= 200) out[k] = n[k];
  }
  return out;
}

async function notify(env, before, after, names, request) {
  if (!env.TG_BOT_TOKEN || !env.TG_USER) return;
  const name = (k) => names[k] || (k.includes("/") ? k.slice(k.indexOf("/") + 1) : k);
  /* сравниваем по названию: перевод старого ключа на k с той же ценой — не изменение */
  const byName = (m) => Object.fromEntries(Object.keys(m).map((k) => [name(k), m[k]]));
  const b = byName(before), a = byName(after);
  const lines = [];
  for (const n of new Set([...Object.keys(b), ...Object.keys(a)])) {
    if (b[n] === a[n]) continue;
    const was = b[n] !== undefined ? b[n] + " ₸" : "как на сайте";
    const now = a[n] !== undefined ? a[n] + " ₸" : "как на сайте";
    lines.push(`• ${esc(n)}: ${was} → <b>${now}</b>`);
  }
  if (!lines.length) return;
  const cf = request.cf || {};
  const place = [cf.city, cf.country].filter(Boolean).join(", ");
  const text = [`🛠 <b>Цены изменены</b> (${lines.length})` + (place ? ` · ${esc(place)}` : ""), ...lines]
    .join("\n").slice(0, 4000);
  await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: env.TG_USER, text, parse_mode: "HTML" }),
  }).catch(() => {});
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: cors(request.headers.get("Origin")) });
}

export async function onRequestGet({ request, env }) {
  const h = cors(request.headers.get("Origin"));
  if (!env.PRICES) return json({ error: "нет привязки PRICES" }, 503, h);
  /* ?fresh — для админки: мимо кэша. Гостям — с кэшем на краю Cloudflare (до минуты) */
  const fresh = new URL(request.url).searchParams.has("fresh");
  const data = await env.PRICES.get(KEY, fresh ? { type: "json" } : { type: "json", cacheTtl: 60 });
  return json(data || { prices: {}, updated: null }, 200, {
    ...h, "Cache-Control": fresh ? "no-store" : "public, max-age=30",
  });
}

export async function onRequestPut({ request, env }) {
  const origin = request.headers.get("Origin");
  const h = cors(origin);
  if (!okOrigin(origin)) return json({ error: "чужой сайт" }, 403, h);
  if (!env.PRICES || !env.ADMIN_PASSWORD) return json({ error: "ручка не настроена" }, 503, h);

  const auth = request.headers.get("Authorization") || "";
  const pass = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!(await passwordOk(pass, env.ADMIN_PASSWORD))) {
    await new Promise((r) => setTimeout(r, 1500));   // притормозить подбор
    return json({ error: "неверный пароль" }, 401, h);
  }

  const raw = await request.text();
  if (raw.length > 200_000) return json({ error: "слишком большой запрос" }, 413, h);
  let body;
  try { body = JSON.parse(raw); } catch { return json({ error: "плохой JSON" }, 400, h); }
  if (body.check) return json({ ok: true }, 200, h);   // админка проверяет пароль при входе
  const err = validPrices(body.prices);
  if (err) return json({ error: err }, 400, h);

  const before = (await env.PRICES.get(KEY, { type: "json" })) || { prices: {} };
  const names = cleanNames(body.names, body.prices);
  const data = { prices: body.prices, names, updated: new Date().toISOString() };
  await env.PRICES.put(KEY, JSON.stringify(data));
  /* названия: новые из запроса, для убранных цен — из прошлой записи */
  await notify(env, before.prices || {}, data.prices, { ...(before.names || {}), ...names }, request);
  return json({ ok: true, ...data }, 200, h);
}
