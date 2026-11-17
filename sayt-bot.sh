#!/usr/bin/env bash
# 28-MAKTAB — SAYT va TELEGRAM BOTLAR bitta oynada, bitta buyruq bilan.
# Git Bash (Windows), Linux va macOS terminalida ishlaydi; Windows’da faylni ikki marta bosish ham bo‘ladi.
#
#   ./sayt-bot.sh             baza + API + sayt + Telegram botlar (= npm run dev)
#   ./sayt-bot.sh --no-open   brauzerni o‘zi ochmasin
#   ./sayt-bot.sh --stop      oynasi yopilib ketgan ishga tushirishni (va ichki bazani) to‘xtatadi
#   ./sayt-bot.sh --help      shu yordam
#
# PostgreSQL o‘rnatish shart emas: sozlamalarda haqiqiy DATABASE_URL bo‘lmasa, loyiha ichidagi bazadan
# foydalanadi (data/postgres). Kerak faqat Node.js 22 yoki 24 LTS (kamida 20.12). Birinchi marta
# kutubxonalarni o‘zi o‘rnatadi (internet kerak). Bot tokenlari va AI kalitlari: ./kalit.sh
# To‘xtatish: Ctrl+C — hammasi to‘xtaydi. Mobil ilova bilan birga: ./hammasi.sh

set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=scripts/launcher.sh
. scripts/launcher.sh

for arg in "$@"; do
  case "$arg" in
    -h | --help)
      usage
      exit 0
      ;;
    --no-open | --stop) ;;
    *) fail "Noma’lum parametr: $arg" "Yordam: ./sayt-bot.sh --help" ;;
  esac
done

[ -f scripts/dev.mjs ] && [ -f server/package.json ] && [ -f web/package.json ] ||
  fail "sayt-bot.sh loyiha papkasining ichida bo‘lishi kerak (server/, web/ va scripts/ yonida)."
[ -f bot/package.json ] || warn "Bu papkada bot/ yo‘q — faqat sayt ishga tushadi (botlar alohida paketda: ./bot.sh)."

check_node
install_deps .
# Not exec: if it stops with an error, the window stays open so the message can be read (double-click).
node scripts/dev.mjs "$@"
