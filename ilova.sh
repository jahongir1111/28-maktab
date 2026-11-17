#!/usr/bin/env bash
# 28-MAKTAB mobil ilovasi — telefonda sinash uchun bitta buyruq (Expo Go).
# Git Bash (Windows) va Linux terminalida ishlaydi (macOS’dagi bash 3.2 bilan ham mos yozilgan).
#
#   ./ilova.sh                    kutubxonalar → ilovani shu kompyuterdagi saytga ulash → QR kod → Expo
#   ./ilova.sh --ip 192.168.1.5   kompyuterning tarmoqdagi manzilini qo‘lda berish (bir nechta tarmoq bo‘lsa)
#   ./ilova.sh --help             shu yordam
#
# Kerak: sayt alohida oynada ishlab tursin (./sayt.sh); telefonda «Expo Go» ilovasi (Play Market / App Store);
# telefon va kompyuter BITTA Wi-Fi’da. Git Bash Expo’ga terminal bermagani uchun QR kodni shu skript chizadi.

set -euo pipefail
cd "$(dirname "$0")"
# shellcheck source=scripts/launcher.sh
. scripts/launcher.sh

IP='' EXPO_PORT=8081
while [ $# -gt 0 ]; do
  case "$1" in
    --ip)
      IP=${2-}
      shift
      ;;
    --ip=*) IP=${1#--ip=} ;;
    -h | --help)
      usage
      exit 0
      ;;
    *) fail "Noma’lum parametr: $1" "Yordam: ./ilova.sh --help" ;;
  esac
  shift
done

[ -f mobile/package.json ] && [ -f "$LAUNCHER" ] || fail "ilova.sh loyiha papkasining ichida bo‘lishi kerak (mobile/ yonida)."

connect_site() {
  step "Sayt bilan ulanish"
  local site_env='' site_port=4000 site_host='' key value choice restart=0
  while IFS='=' read -r key value; do
    case "$key" in
      ENV) site_env=$value ;;
      PORT) site_port=$value ;;
      HOST) site_host=$value ;;
    esac
  done <<<"$(node "$LAUNCHER" site-info || true)"

  if [ -z "$IP" ]; then
    IP=$(node "$LAUNCHER" lan-ip) || fail "Kompyuter tarmoqqa (Wi-Fi) ulanmagan — telefon unga ulana olmaydi." \
      "Wi-Fi’ga ulaning yoki manzilni qo‘lda bering: ./ilova.sh --ip 192.168.1.5 (Git Bash yoki cmd’da: ipconfig)"
  fi
  ok "Kompyuterning tarmoqdagi manzili: $IP"

  if [ -z "$site_env" ]; then
    warn "Sayt sozlamalari topilmadi (avval ./sayt.sh). Sayt $site_port-portda ishlaydi deb olinadi."
  elif [ "$site_host" = 127.0.0.1 ] || [ "$site_host" = localhost ]; then
    warn "Sayt faqat shu kompyuterga ochiq (HOST=$site_host) — telefon unga ulana olmaydi."
    if [ "$INTERACTIVE" = 1 ]; then
      read -r -p "Enter — saytni Wi-Fi tarmog‘iga ochish (HOST=0.0.0.0) · n — yo‘q: " choice || true
      case "$choice" in
        n | N) ;;
        *)
          node "$LAUNCHER" set-host "$site_env" 0.0.0.0
          restart=1
          ;;
      esac
    fi
  fi

  API_URL="http://$IP:$site_port"
  printf '%s\n' "$API_URL" | node "$LAUNCHER" mobile-env
  if printf '%s' "$API_URL" | node "$LAUNCHER" health; then
    ok "Sayt telefon uchun ochiq: $API_URL"
  elif [ "$restart" = 1 ]; then
    warn "Endi saytni qayta ishga tushiring: sayt oynasida Ctrl+C, so‘ng ./sayt.sh (HOST o‘zgardi)."
  else
    warn "Sayt $API_URL da javob bermadi: sayt alohida oynada ishlab turganini tekshiring (./sayt.sh)."
  fi
}

start_expo() {
  local status=0 url="exp://$IP:$EXPO_PORT"
  node "$LAUNCHER" free "$EXPO_PORT" || status=$?
  if [ "$status" -ne 0 ]; then
    fail "$EXPO_PORT-port band — Expo allaqachon boshqa oynada ishlab turgan bo‘lishi mumkin (o‘sha oynada Ctrl+C)." \
      "Windows’da kimligini ko‘rish: netstat -ano | findstr :$EXPO_PORT"
  fi

  step "Telefonda ochish"
  # Expo draws its own QR code only when it gets a terminal — in Git Bash (mintty) it does not.
  if node -e 'process.exit(process.stdin.isTTY && process.stdout.isTTY ? 0 : 1)'; then
    echo "  QR kodni Expo o‘zi ko‘rsatadi (pastda)."
  else
    node "$LAUNCHER" qr "$url" || warn "QR kodni chizib bo‘lmadi — manzilni qo‘lda kiriting."
  fi
  printf '  1. Telefonda «Expo Go» ni oching: Android — «Scan QR code», iPhone — Kamera ilovasi.\n'
  printf "  2. QR kodni skanerlang yoki Expo Go’da «Enter URL manually»: %s%s%s\n" "$B" "$url" "$N"
  printf "  3. Ochilmasa: telefon va kompyuter bitta Wi-Fi’da bo‘lsin; Windows’da shu Wi-Fi tarmoq turi «Private»\n"
  printf "     (Sozlamalar → Tarmoq → Wi-Fi → xususiyatlar) bo‘lsin; Firewall so‘rasa — «Ruxsat berish».\n"
  printf "  Birinchi ochilishda ilova 1–2 daqiqa yig‘iladi. To‘xtatish: shu oynada Ctrl+C.\n\n"
  cd mobile
  # Expo puts this address into the app's manifest — the same one as in the QR code above.
  export REACT_NATIVE_PACKAGER_HOSTNAME="$IP"
  # Expo's own entry file straight with node (no npx/npm layer in between): Ctrl+C and closing the
  # window then stop Expo itself, also on Windows, instead of leaving it running in the background.
  exec node node_modules/expo/bin/cli start --lan --port "$EXPO_PORT"
}

check_node
install_deps mobile
connect_site
start_expo
