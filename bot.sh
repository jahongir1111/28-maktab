#!/usr/bin/env bash
# 28-MAKTAB Telegram botlari (ma’muriyat, o‘qituvchi, o‘quvchi, ota-ona) — bitta buyruq bilan ishga tushirish.
# Git Bash (Windows) va Linux terminalida ishlaydi (macOS’dagi bash 3.2 bilan ham mos yozilgan).
#
#   ./bot.sh            birinchi marta: o‘rnatish → tokenlar (yashirin) → baza → yig‘ish → ishga tushirish;
#                       keyingi safar: tekshiradi va botlarni darhol ishga tushiradi
#   ./bot.sh --setup    tokenlarni yoki baza ulanishini qaytadan kiritish (bot/.env)
#   ./bot.sh --build    majburan qayta yig‘ish
#   ./bot.sh --help     shu yordam
#
# Kerak: @BotFather’dan bot tokeni (/newbot). Bitta bot hamma rollar uchun yetadi; xohlasangiz har bir
# rolga (ma’muriyat, o‘qituvchi, o‘quvchi, ota-ona) alohida bot ham qo‘shasiz.
# Botlar sayt bilan BITTA baza va BITTA fayllar papkasini ishlatadi: avval ./sayt.sh — bot uning
# sozlamalarini o‘zi topadi (shu papkada yoki yonidagi 28-maktab-sayt papkasida).
# Sayt va botlar bitta oynada, PostgreSQL o‘rnatmasdan: ./sayt-bot.sh
# Polling rejimi: domen ham, HTTPS ham shart emas — kompyuter yoniq va internet bor paytda ishlaydi.

set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=scripts/launcher.sh
. scripts/launcher.sh

SETUP=0 FORCE_BUILD=0
for arg in "$@"; do
  case "$arg" in
    --setup) SETUP=1 ;;
    --build) FORCE_BUILD=1 ;;
    -h | --help)
      usage
      exit 0
      ;;
    *) fail "Noma’lum parametr: $arg" "Yordam: ./bot.sh --help" ;;
  esac
done

[ -f bot/package.json ] && [ -f "$LAUNCHER" ] || fail "bot.sh loyiha papkasining ichida bo‘lishi kerak (bot/ yonida)."

setup_bot() {
  [ "$INTERACTIVE" = 1 ] || fail "bot/.env da token yo‘q, savol berish uchun esa terminal kerak." \
    "Qo‘lda: cp bot/.env.example bot/.env va undagi DATABASE_URL, UPLOAD_DIR, BOT_*_TOKEN ni to‘ldiring."
  local site_env folder origin status
  for _ in 1 2 3; do
    site_env=$(node "$LAUNCHER" find-site) || site_env=''
    if [ -n "$site_env" ]; then
      ok "Sayt sozlamalari topildi: $site_env"
      echo "  Baza, fayllar papkasi va sayt manzili shundan olinadi (sayt va botlar bitta ma’lumot bilan ishlaydi)."
      origin="SITE_ENV=$site_env"
    else
      warn "Sayt sozlamalari topilmadi. Avval ./sayt.sh ni ishga tushirsangiz, bot ularni o‘zi oladi."
      ask folder "Sayt papkasi (bo‘sh qoldirsangiz — PostgreSQL’ni shu yerda kiritasiz)"
      # A folder dropped into the window arrives in quotes.
      folder=${folder#[\'\"]}
      folder=${folder%[\'\"]}
      if [ -n "$folder" ] && site_env=$(node "$LAUNCHER" find-site "$folder"); then
        ok "Sayt sozlamalari: $site_env"
        origin="SITE_ENV=$site_env"
      else
        if [ -n "$folder" ]; then
          warn "U papkada sayt sozlamalari (server/.env) topilmadi."
        fi
        ask_database
        origin=$DB_ANSWERS
        warn "Fayllar (vazifa javoblari, PDF) sayt bilan umumiy bo‘lishi uchun bot/.env dagi UPLOAD_DIR ni saytning data/uploads papkasiga qo‘ying."
      fi
    fi
    ask_tokens
    status=0
    printf '%s\n%s\n' "$origin" "$TOKEN_ANSWERS" | node "$LAUNCHER" write-env bot || status=$?
    origin='' TOKEN_ANSWERS='' DB_ANSWERS=''
    [ "$status" -eq 0 ] && return 0
    [ "$status" -eq 3 ] || fail "bot/.env faylini yozib bo‘lmadi."
    warn "Qaytadan kiriting."
  done
  fail "Bot sozlamalari kiritilmadi."
}

settings() {
  step "Sozlamalar"
  local file tokens
  file=$(node "$LAUNCHER" env-file bot)
  tokens=$(node "$LAUNCHER" tokens)
  if [ "$SETUP" = 1 ] || [ -z "$file" ] || [ -z "$tokens" ]; then
    setup_bot
  elif node "$LAUNCHER" db-missing bot; then
    warn "$file da baza manzili (DATABASE_URL) yo‘q yoki namunadagidek — u sayt sozlamalaridan olinadi (tokenlar: Enter — avvalgisi qoladi)."
    setup_bot
  else
    ok "$file ishlatiladi — botlar: $(roles_text "$tokens") (o‘zgartirish: ./bot.sh --setup)"
  fi
}

start_bot() {
  local port host mode status=0
  port=$(node "$LAUNCHER" get bot BOT_PORT 4100)
  host=$(node "$LAUNCHER" get bot BOT_HOST 0.0.0.0)
  mode=$(node "$LAUNCHER" get bot TELEGRAM_MODE polling)
  node "$LAUNCHER" port bot "$port" "$host" || status=$?
  case "$status" in
    0) ;;
    10)
      ok "Botlar allaqachon ishlab turibdi (boshqa oynada). Holati: http://127.0.0.1:$port/health"
      if [ "$SETUP" = 1 ]; then
        warn "Yangi sozlamalar botlar qayta ishga tushganda kuchga kiradi: o‘sha oynada Ctrl+C, so‘ng ./bot.sh"
      fi
      exit 0
      ;;
    11)
      fail "$port-port band — uni boshqa dastur ishlatyapti." \
        "bot/.env dagi BOT_PORT ni o‘zgartiring (masalan 4180)." \
        "Windows’da kimligini ko‘rish: netstat -ano | findstr :$port"
      ;;
    *) fail "Portni tekshirib bo‘lmadi." ;;
  esac
  if [ "$mode" != polling ]; then
    warn "TELEGRAM_MODE=$mode. Kompyuterda polling kerak (webhook — HTTPS manzilli server uchun): bot/.env da TELEGRAM_MODE=polling."
  fi

  step "Botlar ishga tushdi"
  printf "  Telegram’da botingizni oching va /start yuboring (har bir bot «@… ready» qatorida ko‘rinadi).\n"
  printf "  Hisobni botga ulash: saytda Profil → «Telegramni ulash» → kodni botga yuboring.\n"
  printf "  To‘xtatish: shu oynada Ctrl+C. Botlar kompyuter yoniq va internet bor paytda javob beradi.\n\n"
  cd bot
  exec node dist/index.js
}

check_node
install_deps .
settings
prepare_database bot setup_bot
ensure_admin bot
build_part bot
start_bot
