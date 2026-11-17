#!/usr/bin/env bash
# 28-MAKTAB — HAMMASI bitta buyruq bilan: sayt + Telegram botlar + mobil ilova (telefonda).
# Git Bash (Windows), Linux va macOS terminalida ishlaydi; Windows’da faylni ikki marta bosish ham bo‘ladi.
#
#   ./hammasi.sh             baza + API + sayt + Telegram botlar + mobil ilova (= npm run hammasi)
#   ./hammasi.sh --no-open   brauzerni o‘zi ochmasin
#   ./hammasi.sh --stop      oynasi yopilib ketgan ishga tushirishni (va ichki bazani) to‘xtatadi
#   ./hammasi.sh --help      shu yordam
#
# Ilova: oxirida QR kod chiqadi — telefonda «Expo Go» ilovasi bilan skanerlang (telefon va kompyuter
# bitta Wi-Fi’da bo‘lsin). Mobil ilova kutubxonalari yo‘q bo‘lsa, birinchi marta o‘zi o‘rnatadi (2–5 daqiqa).
# PostgreSQL o‘rnatish shart emas (loyiha ichidagi baza). Kerak faqat Node.js 22 yoki 24 LTS (kamida 20.12).
# Bot tokenlari va AI kalitlari: ./kalit.sh. To‘xtatish: Ctrl+C — hammasi, ilova ham to‘xtaydi.
# Faqat sayt va botlar: ./sayt-bot.sh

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
    *) fail "Noma’lum parametr: $arg" "Yordam: ./hammasi.sh --help" ;;
  esac
done

[ -f scripts/dev.mjs ] && [ -f server/package.json ] && [ -f web/package.json ] ||
  fail "hammasi.sh loyiha papkasining ichida bo‘lishi kerak (server/, web/ va scripts/ yonida)."
[ -f mobile/package.json ] || warn "Bu papkada mobile/ yo‘q — ilovasiz: sayt va botlar ishga tushadi."

check_node
install_deps .
# Not exec: if it stops with an error, the window stays open so the message can be read (double-click).
node scripts/dev.mjs --ilova "$@"
