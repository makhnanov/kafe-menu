#!/usr/bin/env bash
# Выкладка сайта на Cloudflare Pages: https://shashlik-fish-beer.pages.dev
# Ручка статистики (functions/api/stat.js) едет вместе с сайтом.
#
#   ./deploy-cloudflare.sh            # выложить сайт
#   ./deploy-cloudflare.sh --secrets  # ещё и залить TG_BOT_TOKEN, TG_USER из .env
#
# Наружу уходят только файлы сайта (собираются в .cf-dist), а не вся папка:
# .env, PDF, исходники картинок и скрипты остаются дома.
set -euo pipefail
cd "$(dirname "$0")"

PROJECT=shashlik-fish-beer
WRANGLER=(bunx wrangler@4)

rm -rf .cf-dist && mkdir -p .cf-dist/img
cp index.html yandex.html chocofood.html stats.js .cf-dist/
find img -type f \( -name '*.jpg' -o -name '*.png' -o -name '*.webp' \) \
     -not -path 'img/src/*' -exec cp --parents {} .cf-dist/ \;

if ! "${WRANGLER[@]}" pages project list 2>/dev/null | grep -q "$PROJECT"; then
  "${WRANGLER[@]}" pages project create "$PROJECT" --production-branch main
fi

if [[ "${1:-}" == "--secrets" ]]; then
  set -a; source .env; set +a
  printf '%s' "$TG_BOT_TOKEN" | "${WRANGLER[@]}" pages secret put TG_BOT_TOKEN --project-name "$PROJECT"
  printf '%s' "$TG_USER"      | "${WRANGLER[@]}" pages secret put TG_USER      --project-name "$PROJECT"
fi

"${WRANGLER[@]}" pages deploy .cf-dist --project-name "$PROJECT" --branch main --commit-dirty=true
