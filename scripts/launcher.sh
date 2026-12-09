# shellcheck shell=bash
# Shared part of ./sayt.sh, ./bot.sh and ./ilova.sh — sourced, not run on its own.
# Bash 3.2 compatible (macOS); written for Git Bash on Windows, where programs started through npm
# get no terminal: every question (and every hidden password or token) is asked by bash itself.

LAUNCHER=scripts/launcher.mjs

if [ -t 1 ]; then
  B=$'\033[1m' G=$'\033[32m' Y=$'\033[33m' R=$'\033[31m' N=$'\033[0m'
else
  B='' G='' Y='' R='' N=''
fi
step() { printf '\n%s==> %s%s\n' "$B" "$1" "$N"; }
ok() { printf '%s✓%s %s\n' "$G" "$N" "$1"; }
warn() { printf '%s!%s %s\n' "$Y" "$N" "$1"; }
fail() {
  printf '\n%s✗ %s%s\n' "$R" "$1" "$N" >&2
  shift
  local line
  for line in "$@"; do printf '  %s\n' "$line" >&2; done
  exit 1
}
# The comment block at the top of the running script.
usage() { awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; }

INTERACTIVE=0
[ -t 0 ] && INTERACTIVE=1

# Started by double-clicking the script in Explorer, the window would close before the error can be read.
on_exit() {
  local status=$?
  [ "$INTERACTIVE" = 1 ] && stty echo 2>/dev/null || true
  if [ "$status" -ne 0 ] && [ "$status" -ne 130 ] && [ "${SHLVL:-1}" -le 1 ] && [ "$INTERACTIVE" = 1 ]; then
    printf '\nOynani yopish uchun Enter bosing...'
    read -r _ || true
  fi
}
trap on_exit EXIT

# ask VAR "Savol" [standart]  — Enter bosilsa standart qiymat olinadi.
ask() {
  local __answer=''
  if [ -n "${3-}" ]; then
    read -r -p "$2 [$3]: " __answer || true
  else
    read -r -p "$2: " __answer || true
  fi
  [ -n "$__answer" ] || __answer=${3-}
  printf -v "$1" '%s' "$__answer"
}

# ask_secret VAR "Savol"  — yozilgan belgilar ekranda ko‘rinmaydi.
ask_secret() {
  local __answer=''
  read -r -s -p "$2: " __answer || true
  echo
  printf -v "$1" '%s' "$__answer"
}

# ---------------------------------------------------------------- Telegram bot tokens (./bot.sh, ./kalit.sh)

ROLES="admin teacher student parent"
role_name() {
  case "$1" in
    all) echo "Umumiy bot (hamma rollar)" ;;
    admin) echo "Ma’muriyat" ;;
    teacher) echo "O‘qituvchi" ;;
    student) echo "O‘quvchi" ;;
    parent) echo "Ota-ona" ;;
  esac
}
token_key() {
  case "$1" in
    all) echo TELEGRAM_BOT_TOKEN ;;
    admin) echo BOT_ADMIN_TOKEN ;;
    teacher) echo BOT_TEACHER_TOKEN ;;
    student) echo BOT_STUDENT_TOKEN ;;
    parent) echo BOT_PARENT_TOKEN ;;
  esac
}
roles_text() {
  local role out=''
  for role in $1; do out="${out:+$out, }$(role_name "$role")"; done
  printf '%s' "$out"
}

# ask_token ROLE HAVE — one token, read hidden and checked with Telegram (getMe); appended to TOKEN_ANSWERS.
ask_token() {
  local role=$1 have=$2 key token status result attempt hint label
  key=$(token_key "$role")
  hint="Enter — o‘tkazib yuborish"
  case "$have" in *" $role "*) hint="Enter — avvalgisi qoladi, «-» — o‘chirish" ;; esac
  if [ "$role" = all ]; then label="Bot tokeni — hamma rollar uchun bitta bot ($hint)"; else label="$(role_name "$role") boti tokeni ($hint)"; fi
  for attempt in 1 2 3; do
    ask_secret token "$label"
    if [ -z "$token" ]; then
      break
    fi
    if [ "$token" = "-" ]; then
      TOKEN_ANSWERS="$TOKEN_ANSWERS$key=-"$'\n'
      break
    fi
    status=0
    # The token travels on standard input only and is never printed.
    result=$(printf '%s' "$token" | node "$LAUNCHER" check-token) || status=$?
    if [ "$status" -eq 0 ]; then
      ok "$(role_name "$role"): $result"
      TOKEN_ANSWERS="$TOKEN_ANSWERS$key=$token"$'\n'
      break
    elif [ "$status" -eq 4 ]; then
      warn "$result — token tekshirilmadi, lekin saqlanadi."
      TOKEN_ANSWERS="$TOKEN_ANSWERS$key=$token"$'\n'
      break
    fi
    warn "$result. Qaytadan kiriting."
  done
  token=''
}

# ask_tokens — the shared bot first (enough for everyone); separate role bots only when wanted. Leaves TOKEN_ANSWERS.
ask_tokens() {
  TOKEN_ANSWERS=''
  local have role choice=''
  have=" $(node "$LAUNCHER" tokens) "
  echo
  echo "Bot tokeni: Telegram’da @BotFather → /newbot (yoki /mybots → bot → «API Token»). Yozganda ko‘rinmaydi."
  echo "Bitta bot hamma rollarga xizmat qiladi: har kim hisobini ulagach o‘z menyusini ko‘radi."
  ask_token all "$have"
  # Role bots: asked when some are set already, or when the administrator wants them.
  case "$have" in
    *" admin "* | *" teacher "* | *" student "* | *" parent "*) choice=h ;;
    *) ask choice "Har bir rolga alohida bot ham kerakmi? (Enter — yo‘q, h — ha)" ;;
  esac
  case "$choice" in
    h | H | ha | Ha | y | Y | yes)
      echo "Alohida bot tokeni bo‘sh qolgan rol umumiy botdan foydalanadi. Bitta tokenni ikki joyga yozmang."
      for role in $ROLES; do ask_token "$role" "$have"; done
      ;;
  esac
}

check_node() {
  step "Node.js"
  command -v node >/dev/null 2>&1 || fail "Node.js topilmadi." \
    "O‘rnating: https://nodejs.org → LTS (Windows Installer, .msi)." \
    "So‘ng Git Bash oynasini yopib, qaytadan oching — shunda «node» buyrug‘i ko‘rinadi."
  command -v npm >/dev/null 2>&1 || fail "npm topilmadi (u Node.js bilan birga o‘rnatiladi)." "Node.js’ni qayta o‘rnating: https://nodejs.org"
  local version
  version=$(node -p 'process.versions.node')
  node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 12) ? 0 : 1)' ||
    fail "Node.js $version juda eski: kamida 22.12 kerak (tavsiya — 22 yoki 24 LTS)." "Yangilang: https://nodejs.org"
  ok "Node.js $version, npm $(npm -v)"
}

# install_deps FOLDER — npm ci when node_modules is missing or older than package-lock.json.
install_deps() {
  local dir=$1 label=''
  if [ "$dir" != . ]; then label=" ($dir)"; fi
  step "Kutubxonalar$label"
  if [ -f "$dir/node_modules/.package-lock.json" ] && ! [ "$dir/package-lock.json" -nt "$dir/node_modules/.package-lock.json" ]; then
    ok "O‘rnatilgan"
    return
  fi
  echo "O‘rnatilmoqda: npm ci (birinchi marta 1–3 daqiqa, internet kerak)..."
  (cd "$dir" && npm ci --no-audit --no-fund) || fail "Kutubxonalarni o‘rnatib bo‘lmadi (npm ci)." \
    "Internetni tekshiring. Dastur boshqa oynada ishlab turgan bo‘lsa — to‘xtating (Ctrl+C): Windows ishlatilayotgan fayllarni almashtirmaydi." \
    "Antivirus node_modules papkasini to‘sayotgan bo‘lishi ham mumkin. So‘ng shu buyruqni qaytadan bering."
  ok "O‘rnatildi"
}

# ask_database — PostgreSQL questions; leaves the answers (password included) in DB_ANSWERS for write-env.
ask_database() {
  echo "PostgreSQL ulanishi (Windows’ga o‘rnatish: https://www.postgresql.org/download/windows/)."
  echo "Qavs ichida — standart qiymat: o‘zgartirmasangiz, shunchaki Enter bosing."
  local def_user=postgres def_host=localhost def_port=5432 def_name=maktab28 key value
  # shellcheck disable=SC2034 # DEF_SITE_PORT is read by sayt.sh
  while IFS='=' read -r key value; do
    case "$key" in
      DB_USER) def_user=$value ;;
      DB_HOST) def_host=$value ;;
      DB_PORT) def_port=$value ;;
      DB_NAME) def_name=$value ;;
      PORT) DEF_SITE_PORT=$value ;;
    esac
  done <<<"$(node "$LAUNCHER" defaults)"
  local db_user db_password db_host db_port db_name
  ask db_user "PostgreSQL foydalanuvchisi" "$def_user"
  ask_secret db_password "PostgreSQL paroli (o‘rnatishda o‘zingiz kiritgan; yozganda ko‘rinmaydi)"
  ask db_host "PostgreSQL manzili" "$def_host"
  ask db_port "PostgreSQL porti" "$def_port"
  ask db_name "Baza nomi (yo‘q bo‘lsa, o‘zi yaratiladi)" "$def_name"
  # shellcheck disable=SC2034 # read by the calling launcher
  DB_ANSWERS=$(printf 'DB_USER=%s\nDB_PASSWORD=%s\nDB_HOST=%s\nDB_PORT=%s\nDB_NAME=%s' "$db_user" "$db_password" "$db_host" "$db_port" "$db_name")
  db_password=''
}

# prepare_database WORKSPACE SETTINGS_FUNCTION — creates the database if needed and the tables;
# on a connection problem offers to try again or to enter the settings again.
prepare_database() {
  local ws=$1 settings_fn=$2 attempt status choice
  step "Baza"
  for attempt in 1 2 3 4 5; do
    status=0
    npm run --silent db:migrate -w "$ws" || status=$?
    if [ "$status" -eq 0 ]; then
      ok "Baza tayyor"
      return 0
    fi
    [ "$INTERACTIVE" = 1 ] && [ "$attempt" -lt 5 ] || fail "Bazaga ulanib bo‘lmadi — yuqoridagi «→» izohiga qarang."
    echo
    read -r -p "Enter — qayta urinish · s — PostgreSQL sozlamalarini qaytadan kiritish · Ctrl+C — chiqish: " choice || true
    case "$choice" in
      s | S) "$settings_fn" ;;
    esac
  done
}

# ensure_admin WORKSPACE — the first administrator (asked only when the database has none).
ensure_admin() {
  local ws=$1 status=0
  step "Administrator"
  npm run --silent create-admin -w "$ws" -- --exists >/dev/null || status=$?
  case "$status" in
    0)
      ok "Administrator bor"
      return 0
      ;;
    2) ;;
    *) fail "Administratorni tekshirib bo‘lmadi." ;;
  esac
  if [ "$INTERACTIVE" != 1 ]; then
    warn "Administrator hali yo‘q. Terminalda: ./sayt.sh (yoki README’dagi create-admin buyrug‘i)."
    return 0
  fi
  echo "Birinchi administrator — saytga shu login va parol bilan kirasiz (keyin qolganlarini sayt ichida qo‘shasiz)."
  local login name password password2 attempt
  for attempt in 1 2 3 4 5; do
    ask login "Login (lotin harf, raqam, . _ -)" "direktor"
    ask name "Familiya va ism"
    if [ "${#name}" -lt 3 ]; then
      warn "Familiya va ismni yozing."
      continue
    fi
    ask_secret password "Parol (kamida 8 belgi, harf va raqam; yozganda ko‘rinmaydi)"
    ask_secret password2 "Parolni takrorlang"
    if [ "$password" != "$password2" ]; then
      password='' password2=''
      warn "Parollar bir xil emas — qaytadan."
      continue
    fi
    status=0
    # The password travels on standard input only (never as an argument or environment variable).
    printf '%s\n' "$password" | npm run --silent create-admin -w "$ws" -- --login "$login" --name "$name" --password-stdin || status=$?
    password='' password2=''
    case "$status" in
      0) return 0 ;;
      3) warn "Qaytadan kiriting." ;;
      *) fail "Administratorni yaratib bo‘lmadi." ;;
    esac
  done
  fail "Administrator yaratilmadi."
}

# build_part site|bot — builds when the build is missing or older than the sources (or with --build).
build_part() {
  local part=$1 reason='' status=0
  step "Yig‘ish"
  if [ "${FORCE_BUILD:-0}" = 1 ]; then
    reason="--build buyrug‘i"
  else
    reason=$(node "$LAUNCHER" needs-build "$part") || status=$?
    if [ "$status" -eq 1 ]; then
      ok "Yig‘ilgan, kod o‘zgarmagan"
      return 0
    fi
  fi
  echo "Yig‘ilmoqda (${reason}) — 1–2 daqiqa..."
  npm run "build:$part" || fail "Yig‘ishda xato (npm run build:$part) — yuqoridagi xabarga qarang."
  ok "Yig‘ildi"
}
