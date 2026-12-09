#!/usr/bin/env bash
# 28-MAKTAB — serverga (VPS) bitta buyruq bilan o‘rnatish: sayt + API (mobil ilova ham shunga ulanadi),
# Telegram botlar, PostgreSQL 18, avtomatik HTTPS (Caddy) va jonli efir serveri (LiveKit — darslar va ota-onalar
# majlisi sayt va ilova ichida, Zoom’siz). Ubuntu 22.04/24.04, root:
#
#   unzip 28-maktab-hammasi.zip && cd 28-maktab && bash deploy/ornatish.sh
#
# Qayta ishga tushirsa bo‘ladi: mavjud .env saqlanadi (faqat yetishmagan qiymatlar qo‘shiladi), yangi versiya
# yig‘iladi va ishga tushadi. Parollar, tokenlar va kalitlar hech qachon ekranga chiqarilmaydi. Jonli efirsiz:
# M28_LIVE=0 bash deploy/ornatish.sh. Batafsil: docs/VPS.md, docs/LIVE.md.
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[33m!\033[0m %s\n' "$*"; }
die() {
  printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2
  exit 1
}

[ -f docker-compose.yml ] && [ -f deploy/production.env.example ] || die "Loyiha papkasi topilmadi: buyruqni 28-maktab papkasida bajaring."
[ "$(id -u)" -eq 0 ] || die "root sifatida ishga tushiring: sudo bash deploy/ornatish.sh"

# ---------------------------------------------------------------- 1) Xotira (kichik serverda yig‘ish uchun)
say "1/6 Server"
mem_mb=$(awk '/MemTotal/ { print int($2 / 1024) }' /proc/meminfo)
swap_mb=$(awk '/SwapTotal/ { print int($2 / 1024) }' /proc/meminfo)
ok "RAM: ${mem_mb} MB, swap: ${swap_mb} MB"
if [ "$mem_mb" -lt 3500 ] && [ "$swap_mb" -lt 1024 ] && [ ! -e /swapfile ]; then
  # Saytni yig‘ish (TypeScript, Vite) 2 GB RAM’da tor keladi: 2 GB qo‘shimcha swap.
  fallocate -l 2G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  ok "2 GB swap qo‘shildi (/swapfile)"
fi

# Xavfsizlik: Ubuntu xavfsizlik yangilanishlari o‘zi o‘rnatiladi (unattended-upgrades) va SSH’ga parol terib
# buzishga urinayotgan manzillar vaqtincha bloklanadi (fail2ban: 10 daqiqada 5 xato → 1 soat). SSH sozlamasiga
# (kalit/parol bilan kirish) tegilmaydi. O‘tkazib yuborish: M28_HARDEN=0 bash deploy/ornatish.sh
if [ "${M28_HARDEN:-1}" != "0" ] && command -v apt-get >/dev/null 2>&1; then
  if apt-get update -qq >/dev/null 2>&1 && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq unattended-upgrades fail2ban >/dev/null 2>&1; then
    printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' >/etc/apt/apt.conf.d/20auto-upgrades
    if [ ! -f /etc/fail2ban/jail.d/m28-sshd.local ]; then
      printf '[sshd]\nenabled = true\nmaxretry = 5\nfindtime = 10m\nbantime = 1h\n' >/etc/fail2ban/jail.d/m28-sshd.local
    fi
    systemctl enable --now fail2ban >/dev/null 2>&1 && systemctl restart fail2ban >/dev/null 2>&1 || true
    ok "xavfsizlik yangilanishlari avtomatik; SSH buzishga urinishlar bloklanadi (fail2ban)"
  else
    warn "unattended-upgrades / fail2ban o‘rnatilmadi (apt) — keyinroq: apt-get install unattended-upgrades fail2ban"
  fi
fi

# ---------------------------------------------------------------- 2) Docker
say "2/6 Docker"
if ! command -v docker >/dev/null 2>&1; then
  command -v curl >/dev/null 2>&1 || { apt-get update -qq && apt-get install -y -qq curl; }
  curl -fsSL https://get.docker.com | sh
fi
docker compose version >/dev/null 2>&1 || die "docker compose topilmadi (Docker’ni yangilang: curl -fsSL https://get.docker.com | sh)."
ok "$(docker --version)"

# ---------------------------------------------------------------- 3) Sozlamalar (.env)
say "3/6 Sozlamalar (.env)"

# KEY=VALUE in .env (single-quoted: compose reads it literally). The value is never printed.
set_env() {
  local key=$1 value=$2 tmp
  case $value in *"'"*) warn "$key: qiymatida ' belgisi bor — .env ga o‘zingiz yozing"; return 0 ;; esac
  tmp=$(mktemp)
  awk -v k="$key" -v line="$key='$value'" 'BEGIN { done = 0 } $0 ~ "^" k "=" { if (!done) print line; done = 1; next } { print } END { if (!done) print line }' .env >"$tmp"
  cat "$tmp" >.env
  rm -f "$tmp"
}
# The value of KEY in a .env file (Windows line ends and quotes removed), empty when missing.
get_env() {
  [ -f "$1" ] || return 0
  sed -n "s/^[[:space:]]*$2[[:space:]]*=[[:space:]]*//p" "$1" | tail -n 1 | tr -d '\r' | sed -e "s/^'\(.*\)'$/\1/" -e 's/^"\(.*\)"$/\1/'
}
current() { get_env .env "$1"; }

if [ ! -f .env ]; then
  domain=${M28_DOMAIN:-}
  if [ -z "$domain" ]; then
    read -rp "  Sayt domeni [28maktab.uz]: " domain </dev/tty || true
    domain=${domain:-28maktab.uz}
  fi
  domain=$(printf '%s' "$domain" | tr '[:upper:]' '[:lower:]' | sed -e 's#^https\?://##' -e 's#/.*$##')
  printf '%s' "$domain" | grep -Eq '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$|^localhost$' || die "Domen noto‘g‘ri: $domain"
  cp deploy/production.env.example .env
  chmod 600 .env
  set_env DOMAIN "$domain"
  set_env LIVE_DOMAIN "live.$domain"
  set_env LIVEKIT_URL "wss://live.$domain"
  set_env POSTGRES_PASSWORD "$(openssl rand -hex 24)"
  set_env TELEGRAM_WEBHOOK_SECRET "$(openssl rand -hex 32)"
  ok "yangi .env: domen $domain, baza paroli va webhook siri tasodifiy yaratildi"

  # Kompyuterdagi sozlamalar (ZIP ichida bo‘lsa): bot tokenlari bot/.env dan, AI kalitlari va boshqalar
  # server/.env (yoki ildizdagi .env.local) dan. Qiymatlar ko‘rsatilmaydi — faqat nechtasi olingani.
  imported=0
  for key in TELEGRAM_BOT_TOKEN BOT_ADMIN_TOKEN BOT_TEACHER_TOKEN BOT_STUDENT_TOKEN BOT_PARENT_TOKEN TELEGRAM_ADMIN_BOT_TOKEN TELEGRAM_ADMIN_CHAT_ID; do
    v=$(get_env bot/.env "$key")
    if [ -n "$v" ]; then set_env "$key" "$v" && imported=$((imported + 1)); fi
  done
  for key in ANTHROPIC_API_KEY OPENAI_API_KEY GEMINI_API_KEY GROQ_API_KEY AI_PROVIDER AI_FALLBACK ESKIZ_EMAIL ESKIZ_PASSWORD ESKIZ_FROM SMS_CODE_TEXT DIRECTOR_LOGIN DIRECTOR_PASSWORD DIRECTOR_NAME SUPER_ADMIN_LOGIN SUPER_ADMIN_PASSWORD SUPER_ADMIN_NAME TEMP_PASSWORD_DAYS; do
    v=$(get_env server/.env "$key")
    if [ -n "$v" ]; then set_env "$key" "$v" && imported=$((imported + 1)); fi
  done
  if [ "$imported" -gt 0 ]; then ok "kompyuterdagi bot/.env va server/.env dan $imported ta sozlama olindi"; else warn "bot/.env va server/.env topilmadi — bot tokenlari va AI kalitlarini keyin .env ga yozasiz (docs/VPS.md)"; fi
else
  ok "mavjud .env saqlanadi"
fi
domain=$(current DOMAIN)
[ -n "$domain" ] || die ".env da DOMAIN yo‘q."
[ -n "$(current POSTGRES_PASSWORD)" ] || set_env POSTGRES_PASSWORD "$(openssl rand -hex 24)"
[ -n "$(current TELEGRAM_WEBHOOK_SECRET)" ] || set_env TELEGRAM_WEBHOOK_SECRET "$(openssl rand -hex 32)"
# Bazadagi sirlarni (ikki bosqichli himoya kalitlari, paneldan kiritilgan AI kalitlari) shifrlash kaliti — bazadan
# tashqarida (lib/secret-box.ts). Faqat yo‘q bo‘lsa yaratiladi: mavjudi almashtirilsa, o‘sha sirlar o‘qilmay qoladi.
[ -n "$(current SECRETS_KEY)" ] || { set_env SECRETS_KEY "$(openssl rand -hex 32)" && ok "bazadagi sirlar uchun shifrlash kaliti yaratildi (.env, SECRETS_KEY)"; }

# Jonli efir (docs/LIVE.md): LiveKit shu serverda, o‘z kaliti va siri bilan; docker compose uni .env dagi
# COMPOSE_PROFILES=live orqali har safar o‘zi ishga tushiradi. Faqat yetishmagan qiymatlar qo‘shiladi: maktab
# boshqa LiveKit’ni (masalan LiveKit Cloud) yozgan bo‘lsa yoki COMPOSE_PROFILES ni o‘zi yozgan bo‘lsa — tegilmaydi.
case ${M28_LIVE:-} in
  0 | off | no | false) warn "jonli efir serveri o‘rnatilmadi (M28_LIVE=0)" ;;
  *)
    [ -n "$(current LIVE_DOMAIN)" ] || set_env LIVE_DOMAIN "live.$domain"
    [ -n "$(current LIVEKIT_URL)" ] || set_env LIVEKIT_URL "wss://$(current LIVE_DOMAIN)"
    if [ "$(current LIVEKIT_URL)" = "wss://$(current LIVE_DOMAIN)" ]; then
      made=
      [ -n "$(current LIVEKIT_API_KEY)" ] || { set_env LIVEKIT_API_KEY "m28$(openssl rand -hex 8)" && made=1; }
      [ -n "$(current LIVEKIT_API_SECRET)" ] || { set_env LIVEKIT_API_SECRET "$(openssl rand -hex 32)" && made=1; }
      [ -z "$made" ] || ok "jonli efir: LiveKit kaliti va siri tasodifiy yaratildi (.env)"
      grep -q '^COMPOSE_PROFILES=' .env || set_env COMPOSE_PROFILES live
    else
      ok "jonli efir: .env dagi boshqa LiveKit server ishlatiladi ($(current LIVEKIT_URL | sed -e 's#^wss\?://##' -e 's#/.*$##'))"
    fi
    ;;
esac
live_here=
current COMPOSE_PROFILES | tr ',' '\n' | grep -qx live && live_here=1
chmod 600 .env

# ---------------------------------------------------------------- 4) Domen va portlar
say "4/6 Domen va portlar"
if [ "$domain" != localhost ]; then
  public_ip=$(curl -4 -fsS --max-time 10 https://api.ipify.org 2>/dev/null || curl -4 -fsS --max-time 10 https://ifconfig.me 2>/dev/null || true)
  dns_ip=$(getent ahostsv4 "$domain" 2>/dev/null | awk 'NR == 1 { print $1 }' || true)
  if [ -n "$public_ip" ] && [ "$dns_ip" = "$public_ip" ]; then
    ok "$domain → $public_ip (shu server)"
  else
    warn "$domain hozir ${dns_ip:-hech qayerga} yo‘naltirilgan, bu serverning IP manzili: ${public_ip:-aniqlanmadi}."
    warn "Domen panelida A yozuvini shu IP’ga o‘zgartiring. HTTPS sertifikati DNS to‘g‘ri bo‘lgach o‘zi olinadi."
  fi
fi
if [ -n "$live_here" ] && [ "$domain" != localhost ]; then
  live_domain=$(current LIVE_DOMAIN)
  live_ip=$(getent ahostsv4 "$live_domain" 2>/dev/null | awk 'NR == 1 { print $1 }' || true)
  if [ -n "$public_ip" ] && [ "$live_ip" = "$public_ip" ]; then
    ok "$live_domain → $public_ip (jonli efir)"
  else
    warn "$live_domain (jonli efir) hozir ${live_ip:-hech qayerga} yo‘naltirilgan: domen panelida unga ham shu IP bilan A yozuvi qo‘shing."
  fi
fi
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q 'Status: active'; then
  ufw allow 80/tcp >/dev/null && ufw allow 443/tcp >/dev/null && ufw allow 443/udp >/dev/null
  ok "ufw: 80 va 443 portlar ochildi"
  if [ -n "$live_here" ]; then
    ufw allow 7881/tcp >/dev/null && ufw allow 7882/udp >/dev/null && ufw allow 3478/udp >/dev/null
    ok "ufw: jonli efir portlari ochildi (7882/udp video, 7881/tcp va 3478/udp — UDP yopiq tarmoqlar uchun)"
  fi
fi
# Oracle Cloud’ning Ubuntu image’larida o‘z iptables qoidalari bor (/etc/iptables/rules.v4): SSH’dan boshqa hammasini
# rad etadi, ufw esa u yerda o‘chiq. Bizning portlar o‘sha REJECT qatoridan oldinga qo‘yiladi — hozir ham, saqlangan
# qoidalarda ham. Faylga faqat shu qatorlar yoziladi: Docker’ning o‘z qoidalari faylga hech qachon tushmaydi.
if command -v iptables >/dev/null 2>&1 && [ -f /etc/iptables/rules.v4 ] && grep -q '^-A INPUT -j REJECT' /etc/iptables/rules.v4; then
  iptables_open() { # protokol port
    local rule n
    rule="-p $1 -m state --state NEW -m $1 --dport $2 -j ACCEPT"
    # shellcheck disable=SC2086 # qoida bir necha so‘zdan iborat — ataylab bo‘linadi
    if ! iptables -C INPUT $rule 2>/dev/null; then
      n=$(iptables -L INPUT --line-numbers -n | awk '$2 == "REJECT" { print $1; exit }')
      # shellcheck disable=SC2086
      if [ -n "$n" ]; then iptables -I INPUT "$n" $rule; else iptables -A INPUT $rule; fi
    fi
    grep -qxF -- "-A INPUT $rule" /etc/iptables/rules.v4 ||
      sed -i "0,/^-A INPUT -j REJECT/s//-A INPUT $rule\n&/" /etc/iptables/rules.v4
  }
  iptables_open tcp 80
  iptables_open tcp 443
  iptables_open udp 443
  if [ -n "$live_here" ]; then
    iptables_open tcp 7881
    iptables_open udp 7882
    iptables_open udp 3478
  fi
  ok "Oracle Cloud firewall (iptables): 80, 443${live_here:+, 7881, 7882, 3478} ochildi (saqlangan qoidalarda ham)"
  warn "Oracle Cloud: konsolda VCN → Security List ga ham shu portlar uchun Ingress qoidalari qo‘shilgan bo‘lsin (docs/ORACLE.md)"
fi
[ -z "$live_here" ] || warn "hosting panelida ham firewall bo‘lsa, u yerda 80, 443, 7881/tcp, 7882/udp va 3478/udp ni oching"


# ---------------------------------------------------------------- 5) Yig‘ish va ishga tushirish
say "5/6 Yig‘ish va ishga tushirish (birinchi marta 5–15 daqiqa)"
docker compose up -d --build

say "6/6 Tekshirish"
for i in $(seq 1 60); do
  if docker compose exec -T site wget -qO- http://127.0.0.1:4000/api/health >/dev/null 2>&1; then break; fi
  [ "$i" -eq 60 ] && die "Sayt 5 daqiqada javob bermadi. Sabab: docker compose logs site"
  sleep 5
done
ok "sayt va API ishlayapti"
if [ -n "$live_here" ]; then
  live_ok=
  for i in $(seq 1 24); do
    if docker compose exec -T site wget -qO- http://livekit:7880/ 2>/dev/null | grep -q OK; then
      live_ok=1
      break
    fi
    sleep 5
  done
  if [ -n "$live_ok" ]; then ok "jonli efir serveri (LiveKit) ishlayapti"; else warn "jonli efir serveri javob bermadi. Sabab: docker compose logs livekit"; fi
fi
docker compose ps --format '  {{.Service}}: {{.State}}' 2>/dev/null || docker compose ps

echo
echo "Tayyor: https://$domain"
echo "  • Kompyuterdagi ma’lumotlarni ko‘chirish: bash deploy/kochirish.sh /root/zaxira/maktab28-….json (docs/VPS.md)"
code=$(docker compose logs site 2>/dev/null | grep -o 'Sozlash kodi: [0-9-]*' | tail -n 1 || true)
if [ -n "$code" ]; then
  echo "  • Yangi baza bilan boshlasangiz: https://$domain/setup — $code"
fi
echo "  • Telegram botlar endi shu serverda ishlaydi: kompyuterdagi npm run dev ni to‘xtating."
if [ -n "$live_here" ]; then
  echo "  • Jonli efir: darslar va ota-onalar majlisi sayt va ilova ichida (Zoom kerak emas) — $(current LIVEKIT_URL)"
  echo "    Tekshirish: «Maktab va sozlamalar» → «Jonli efir va yozuvlar» → «Jonli efir serveri: ishlayapti»"
fi
echo "  • Holat: docker compose ps   Loglar: docker compose logs -f site   Yangilash: bash deploy/ornatish.sh"
