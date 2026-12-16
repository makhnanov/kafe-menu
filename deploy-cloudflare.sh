#!/usr/bin/env bash
# Выкладка сайта на Cloudflare Pages: https://shashlik-fish-beer.pages.dev
# Ручки статистики и цен (functions/api/*.js) едут вместе с сайтом.
# Хранилище цен (KV PRICES) привязано в wrangler.toml; админка — /admin.html.
#
#   ./deploy-cloudflare.sh            # выложить сайт
#   ./deploy-cloudflare.sh --secrets  # ещё и залить TG_BOT_TOKEN, TG_USER, ADMIN_PASSWORD из .env
#
# Наружу уходят только файлы сайта (собираются в .cf-dist), а не вся папка:
# .env, PDF, исходники картинок и скрипты остаются дома.
set -euo pipefail
cd "$(dirname "$0")"

PROJECT=shashlik-fish-beer
WRANGLER=(bunx wrangler@4)

rm -rf .cf-dist && mkdir -p .cf-dist/img
cp index.html yandex.html chocofood.html admin.html stats.js .cf-dist/
find img -type f \( -name '*.jpg' -o -name '*.png' -o -name '*.webp' \) \
     -not -path 'img/src/*' -exec cp --parents {} .cf-dist/ \;

if ! "${WRANGLER[@]}" pages project list 2>/dev/null | grep -q "$PROJECT"; then
  "${WRANGLER[@]}" pages project create "$PROJECT" --production-branch main
fi

if [[ "${1:-}" == "--secrets" ]]; then
  set -a; source .env; set +a
  printf '%s' "$TG_BOT_TOKEN" | "${WRANGLER[@]}" pages secret put TG_BOT_TOKEN --project-name "$PROJECT"
  printf '%s' "$TG_USER"      | "${WRANGLER[@]}" pages secret put TG_USER      --project-name "$PROJECT"
  printf '%s' "$ADMIN_PASSWORD" | "${WRANGLER[@]}" pages secret put ADMIN_PASSWORD --project-name "$PROJECT"
fi

"${WRANGLER[@]}" pages deploy .cf-dist --project-name "$PROJECT" --branch main --commit-dirty=true
