#!/usr/bin/env python3
"""Ручная обрезка фото сета в квадрат.

Запуск:  python3 crop-tool.py            → http://127.0.0.1:8766/?out=set1
Параметры страницы: src — исходник (по умолчанию img/src/<out>-source.png),
                    out — имя сета (set1 … set7).

Двигаешь фото мышью, колесом или ползунком меняешь масштаб, жмёшь «Сохранить».
Сервер режет исходник в полном разрешении и пишет:
  img/<out>.jpg      — 256×256, миниатюра для сайта;
  img/<out>-big.jpg  — 1120×1120, для просмотра на весь экран и для Яндекс Еды.
"""
import json
import os
import re
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = 8766
THUMB, BIG = 256, 1120

PAGE = r"""<!DOCTYPE html>
<html lang="ru"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Обрезка фото</title>
<style>
  :root{--bg:#0b0906;--card:#1a1510;--line:#3a2c17;--gold:#f5b942;--gold2:#ffd87a;--text:#f3e9d8;--muted:#a2947c}
  body{margin:0;background:var(--bg);color:var(--text);font:15px/1.4 system-ui,sans-serif;
       display:flex;flex-direction:column;align-items:center;gap:14px;padding:18px}
  h1{margin:0;font-size:18px;color:var(--gold2)}
  .hint{color:var(--muted);font-size:13px;text-align:center;max-width:560px}
  .stage{position:relative;width:min(80vh,90vw);aspect-ratio:1;overflow:hidden;border-radius:10px;
         background:#222;cursor:grab;touch-action:none;outline:2px solid var(--gold)}
  .stage.drag{cursor:grabbing}
  .stage img{position:absolute;left:0;top:0;transform-origin:0 0;user-select:none;pointer-events:none}
  .cross::before,.cross::after{content:"";position:absolute;background:rgba(255,216,122,.55);pointer-events:none}
  .cross::before{left:50%;top:0;bottom:0;width:1px}
  .cross::after{top:50%;left:0;right:0;height:1px}
  .row{display:flex;gap:14px;align-items:center;flex-wrap:wrap;justify-content:center}
  input[type=range]{width:260px;accent-color:var(--gold)}
  button{background:var(--gold);color:#1a1205;border:none;border-radius:9px;padding:10px 18px;
         font-weight:700;font-size:15px;cursor:pointer}
  button.sec{background:var(--card);color:var(--gold2);border:1px solid var(--line)}
  .thumb{width:84px;height:64px;object-fit:cover;border-radius:7px;border:1px solid rgba(245,185,66,.28)}
  .msg{min-height:20px;color:var(--gold2)}
</style></head><body>
<h1>Обрезка: <span id="name"></span></h1>
<div class="hint">Перетаскивай фото, колесо мыши или ползунок — масштаб. Всё, что внутри жёлтой рамки, попадёт в квадрат.
Перекрестие — центр квадрата.</div>
<div class="stage cross" id="stage"><img id="img" alt=""></div>
<div class="row">
  <span>Масштаб</span><input type="range" id="zoom" min="0" max="1000" value="0">
  <label><input type="checkbox" id="grid" checked> перекрестие</label>
</div>
<div class="row">
  <button class="sec" id="center">По центру</button>
  <button id="save">Сохранить</button>
  <span>На сайте:</span><img class="thumb" id="preview" alt="">
</div>
<div class="msg" id="msg"></div>
<script>
var q = new URLSearchParams(location.search);
var OUT = q.get("out") || "set1";
var SRC = q.get("src") || ("img/src/" + OUT + "-source.png");
document.getElementById("name").textContent = OUT + "  ←  " + SRC;
var stage = document.getElementById("stage"), img = document.getElementById("img");
var zoom = document.getElementById("zoom"), msg = document.getElementById("msg");
var W = 0, H = 0, S = 0;        // размер исходника и сторона рамки на экране
var minScale = 1, maxScale = 1, scale = 1, x = 0, y = 0;   // x,y — левый верх фото в пикселях рамки

function layout(){
  S = stage.clientWidth;
  minScale = S / Math.min(W, H);          // квадрат не может быть больше короткой стороны
  maxScale = minScale * 6;
}
function clamp(){
  var w = W*scale, h = H*scale;
  x = Math.min(0, Math.max(S - w, x));
  y = Math.min(0, Math.max(S - h, y));
}
function draw(){
  clamp();
  img.style.transform = "translate("+x+"px,"+y+"px) scale("+scale+")";
  zoom.value = Math.round(1000 * Math.log(scale/minScale) / Math.log(maxScale/minScale));
  preview();
}
function box(){                          // квадрат в пикселях исходника
  var size = S / scale;
  return { x: Math.round(-x/scale), y: Math.round(-y/scale), size: Math.round(size) };
}
var pv = document.createElement("canvas"); pv.width = 168; pv.height = 168;
function preview(){
  var b = box(), c = pv.getContext("2d");
  c.drawImage(img, b.x, b.y, b.size, b.size, 0, 0, 168, 168);
  document.getElementById("preview").src = pv.toDataURL("image/jpeg", .8);
}
function zoomAt(ns, cx, cy){             // масштаб вокруг точки cx,cy рамки
  ns = Math.min(maxScale, Math.max(minScale, ns));
  x = cx - (cx - x) * ns / scale;
  y = cy - (cy - y) * ns / scale;
  scale = ns; draw();
}
function centerImg(){
  scale = minScale; x = (S - W*scale)/2; y = (S - H*scale)/2; draw();
}
img.onload = function(){ W = img.naturalWidth; H = img.naturalHeight; layout(); centerImg(); };
img.onerror = function(){ msg.textContent = "Не нашёл файл " + SRC; };
img.src = SRC;

var drag = null;
stage.addEventListener("pointerdown", function(e){
  drag = {px:e.clientX, py:e.clientY, x:x, y:y}; stage.setPointerCapture(e.pointerId); stage.classList.add("drag");
});
stage.addEventListener("pointermove", function(e){
  if (!drag) return;
  x = drag.x + e.clientX - drag.px; y = drag.y + e.clientY - drag.py; draw();
});
stage.addEventListener("pointerup", function(){ drag = null; stage.classList.remove("drag"); });
stage.addEventListener("wheel", function(e){
  e.preventDefault();
  var r = stage.getBoundingClientRect();
  zoomAt(scale * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
}, {passive:false});
zoom.addEventListener("input", function(){
  zoomAt(minScale * Math.pow(maxScale/minScale, zoom.value/1000), S/2, S/2);
});
document.getElementById("grid").onchange = function(){ stage.classList.toggle("cross", this.checked); };
document.getElementById("center").onclick = centerImg;
window.addEventListener("resize", function(){ if (!W) return; var b = box(); layout(); scale = S/b.size; x = -b.x*scale; y = -b.y*scale; draw(); });

document.getElementById("save").onclick = function(){
  var b = box(); msg.textContent = "Сохраняю…";
  fetch("/save", {method:"POST", headers:{"Content-Type":"application/json"},
                  body: JSON.stringify({src:SRC, out:OUT, x:b.x, y:b.y, size:b.size})})
    .then(function(r){ return r.json(); })
    .then(function(d){ msg.textContent = d.ok ? ("Готово: " + d.files.join(", ")) : ("Ошибка: " + d.error); })
    .catch(function(e){ msg.textContent = "Ошибка: " + e; });
};
</script></body></html>"""


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def do_GET(self):
        if urlparse(self.path).path in ("/", "/crop"):
            body = PAGE.encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        else:
            super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def reply(self, data, code=200):
        body = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if urlparse(self.path).path != "/save":
            return self.reply({"ok": False, "error": "not found"}, 404)
        try:
            d = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            out = d["out"]
            if not re.fullmatch(r"[a-z0-9_-]+", out):
                raise ValueError("bad out")
            src = os.path.normpath(os.path.join(ROOT, d["src"]))
            if not src.startswith(os.path.join(ROOT, "img") + os.sep):
                raise ValueError("src must be inside img/")
            im = Image.open(src).convert("RGB")
            x, y, s = int(d["x"]), int(d["y"]), int(d["size"])
            s = min(s, im.width, im.height)
            x = max(0, min(im.width - s, x))
            y = max(0, min(im.height - s, y))
            sq = im.crop((x, y, x + s, y + s))
            files = []
            for name, size, quality in ((out + ".jpg", THUMB, 85), (out + "-big.jpg", BIG, 90)):
                path = os.path.join(ROOT, "img", name)
                sq.resize((size, size), Image.LANCZOS).save(path, quality=quality, optimize=True, progressive=True)
                files.append("img/%s (%d КБ)" % (name, os.path.getsize(path) // 1024))
            print("saved", out, (x, y, s))
            self.reply({"ok": True, "files": files, "box": [x, y, s]})
        except Exception as e:  # noqa: BLE001 — ответ уходит в страницу
            self.reply({"ok": False, "error": str(e)}, 400)


if __name__ == "__main__":
    print("http://127.0.0.1:%d/?out=set1" % PORT)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
