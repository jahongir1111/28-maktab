#!/usr/bin/env bash
# 28-MAKTAB veb-sayti — bitta buyruq bilan ishga tushirish.
# Git Bash (Windows) va Linux terminalida ishlaydi (macOS’dagi bash 3.2 bilan ham mos yozilgan).
#
#   ./sayt.sh            birinchi marta: o‘rnatish → sozlash → baza → administrator → yig‘ish → ishga tushirish;
#                        keyingi safar: tekshiradi, kod o‘zgargan bo‘lsa qayta yig‘adi va saytni ishga tushiradi
#   ./sayt.sh --setup    PostgreSQL ulanishi va sayt portini qaytadan kiritish (server/.env)
#   ./sayt.sh --build    majburan qayta yig‘ish
#   ./sayt.sh --no-open  brauzerni o‘zi ochmasin
#   ./sayt.sh --help     shu yordam
#
# Kerak: Node.js 22 yoki 24 LTS (kamida 20.12) va PostgreSQL 14+.
# Faqat veb-sayt (server/ + web/). Telegram botlar — ./bot.sh, telefondagi ilova — ./ilova.sh (alohida oynalarda).

set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=scripts/launcher.sh
. scripts/launcher.sh

SETUP=0 FORCE_BUILD=0 OPEN=1
for arg in "$@"; do
  case "$arg" in
    --setup) SETUP=1 ;;
    --build) FORCE_BUILD=1 ;;
    --no-open) OPEN=0 ;;
    -h | --help)
      usage
      exit 0
      ;;
    *) fail "Noma’lum parametr: $arg" "Yordam: ./sayt.sh --help" ;;
  esac
done

[ -f server/package.json ] && [ -f web/package.json ] && [ -f "$LAUNCHER" ] ||
  fail "sayt.sh loyiha papkasining ichida bo‘lishi kerak (server/ va web/ yonida)."

setup_env() {
  [ "$INTERACTIVE" = 1 ] || fail "server/.env yo‘q, savol berish uchun esa terminal kerak." \
    "Qo‘lda: cp server/.env.example server/.env va undagi DATABASE_URL, PUBLIC_ORIGIN ni to‘ldiring."
  local site_port status
  for _ in 1 2 3; do
    DEF_SITE_PORT=4000
    ask_database
    ask site_port "Sayt porti" "$DEF_SITE_PORT"
    status=0
    printf '%s\nPORT=%s\n' "$DB_ANSWERS" "$site_port" | node "$LAUNCHER" write-env site || status=$?
    DB_ANSWERS=''
    [ "$status" -eq 0 ] && return 0
    [ "$status" -eq 3 ] || fail "server/.env faylini yozib bo‘lmadi."
    warn "Qaytadan kiriting."
  done
  fail "Sozlamalar kiritilmadi."
}

settings() {
  step "Sozlamalar"
  if [ -n "${DATABASE_URL:-}" ]; then
    warn "DATABASE_URL terminal muhitida berilgan — u sozlamalar faylidagidan ustun turadi."
  fi
  local file
  file=$(node "$LAUNCHER" env-file site)
  if [ "$SETUP" = 1 ] || [ -z "$file" ]; then
    setup_env
    if [ "$file" = ".env" ]; then
      warn "Endi sayt loyiha ildizidagi .env o‘rniga server/.env ni o‘qiydi."
    fi
  elif node "$LAUNCHER" db-missing site; then
    warn "$file da PostgreSQL manzili (DATABASE_URL) yo‘q yoki namunadagidek (USER:PASSWORD) — ma’lumotlarini kiritamiz (boshqa sozlamalar saqlanadi)."
    setup_env
  else
    ok "$file ishlatiladi (o‘zgartirish: ./sayt.sh --setup)"
  fi
}

start_site() {
  local port host status=0
  port=$(node "$LAUNCHER" get site PORT 4000)
  host=$(node "$LAUNCHER" get site HOST 0.0.0.0)
  node "$LAUNCHER" port site "$port" "$host" || status=$?
  case "$status" in
    0) ;;
    10)
      ok "Sayt allaqachon ishlab turibdi: http://localhost:$port (boshqa oynada)."
      if [ "$SETUP" = 1 ]; then
        warn "Yangi sozlamalar sayt qayta ishga tushganda kuchga kiradi: o‘sha oynada Ctrl+C, so‘ng ./sayt.sh"
      fi
      if [ "$OPEN" = 1 ]; then node "$LAUNCHER" open-when-ready "$port" >/dev/null 2>&1 || true; fi
      exit 0
      ;;
    11)
      fail "$port-port band — uni boshqa dastur ishlatyapti." \
        "server/.env dagi PORT ni o‘zgartiring (masalan 4080) yoki: ./sayt.sh --setup" \
        "Windows’da kimligini ko‘rish: netstat -ano | findstr :$port"
      ;;
    *) fail "Portni tekshirib bo‘lmadi." ;;
  esac

  step "Sayt ishga tushdi"
  printf '  Manzil:     %shttp://localhost:%s%s\n' "$B" "$port" "$N"
  printf '  Kirish:     «Platformaga kirish» → administrator login va paroli\n'
  printf "  To‘xtatish: shu oynada Ctrl+C\n"
  if [ "$host" = 0.0.0.0 ]; then
    printf "  Windows Firewall so‘rasa: «Ruxsat berish» — telefon yoki boshqa kompyuterdan ham ochiladi; «Bekor qilish» — faqat shu kompyuterda.\n"
  fi
  echo
  if [ "$OPEN" = 1 ]; then
    node "$LAUNCHER" open-when-ready "$port" >/dev/null 2>&1 &
  fi
  # Quiet terminal: warnings and errors only (LOG_LEVEL=info shows every request).
  export LOG_LEVEL="${LOG_LEVEL:-warn}"
  cd server
  exec node dist/index.js
}

check_node
install_deps .
settings
prepare_database server setup_env
ensure_admin server
build_part site
start_site
