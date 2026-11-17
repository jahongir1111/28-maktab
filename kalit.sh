#!/usr/bin/env bash
# 28-MAKTAB — «Ziyo» AI kalitlari va Telegram bot tokenlarini kiritish (yozganda ekranda ko‘rinmaydi).
# Git Bash (Windows), Linux va macOS terminalida ishlaydi.
#
#   ./kalit.sh             menyu: Gemini (bepul) · Groq (bepul) · Claude · ChatGPT · Telegram bot tokenlari
#   ./kalit.sh gemini      faqat shu kalit (groq, claude, chatgpt yoki bot ham bo‘ladi)
#   ./kalit.sh bot PAPKA   tayyor tokenlar fayli (PAPKA/bot/.env yoki .env fayli): har biri Telegram’da tekshiriladi,
#                          biri ham rad etilsa hech narsa yozilmaydi
#   ./kalit.sh --help      shu yordam
#
# Kalit avval xizmatning o‘zida tekshiriladi (modellar ro‘yxati so‘raladi — bepul, hech narsa sarflanmaydi),
# so‘ng sozlamalar fayliga yoziladi: AI kaliti — server/.env (u yo‘q bo‘lsa .env), bot tokenlari — bot/.env.
# Kalit allaqachon yozilgan fayllarda o‘sha joyida yangilanadi (fayllar bir-biriga zid bo‘lmaydi), boshqa
# sozlamalar va izohlar o‘zgarmaydi, eski fayllar avval data/env-backups ga nusxalanadi.
# Kalit ekranga, logga yoki chatga chiqmaydi. Kuchga kirishi uchun sayt va botlarni qayta ishga tushiring.

set -euo pipefail
ORIG_PWD=$PWD
cd "$(dirname "$0")"
# shellcheck source=scripts/launcher.sh
. scripts/launcher.sh

[ -f "$LAUNCHER" ] && [ -f scripts/lib/keys.mjs ] || fail "kalit.sh loyiha papkasining ichida bo‘lishi kerak (scripts/ yonida)."

ONLY=''
TOKEN_FILE=''
for arg in "$@"; do
  if [ "$ONLY" = bot ] && [ -z "$TOKEN_FILE" ] && { [ -e "$arg" ] || [ -e "$ORIG_PWD/$arg" ]; }; then
    # A path given relative to where the command was typed.
    case "$arg" in
      /* | [A-Za-z]:*) TOKEN_FILE=$arg ;;
      *) TOKEN_FILE="$ORIG_PWD/$arg" ;;
    esac
    continue
  fi
  case "$arg" in
    -h | --help)
      usage
      exit 0
      ;;
    gemini | google) ONLY=gemini ;;
    groq) ONLY=groq ;;
    claude | anthropic) ONLY=anthropic ;;
    chatgpt | openai | gpt) ONLY=openai ;;
    bot | bots | token | tokenlar | telegram) ONLY=bot ;;
    *)
      [ "$ONLY" = bot ] && fail "Fayl yoki papka topilmadi: $arg" "Masalan: ./kalit.sh bot ../28-maktab-env"
      fail "Noma’lum parametr: $arg" "Yordam: ./kalit.sh --help"
      ;;
  esac
done

CHANGED=0

# ai_key PROVIDER — one key, read hidden, checked with the service, written in place.
ai_key() {
  local p=$1 label url price key status result attempt
  case "$p" in
    gemini) label=Gemini url=https://aistudio.google.com/apikey price="bepul (Google hisobi bilan; kunlik va daqiqalik limit bor)" ;;
    groq) label=Groq url=https://console.groq.com/keys price="bepul (ro‘yxatdan o‘tish bilan; kunlik va daqiqalik limit bor)" ;;
    anthropic) label=Claude url=https://platform.claude.com/ price="pullik (hisobni to‘ldirish kerak)" ;;
    openai) label=ChatGPT url=https://platform.openai.com/api-keys price="pullik (hisobni to‘ldirish kerak)" ;;
  esac
  step "$label kaliti — $price"
  echo "  Kalit olish: $url → «Create API key» → nusxalang."
  case "$p" in
    gemini)
      echo "  Google qoidasi: Gemini API faqat 18 yoshdan kattalar uchun — sinab ko‘rish uchun mos, o‘quvchilar bilan"
      echo "  doimiy ishlatishdan oldin hisobga oling. Bepul tarifda yuborilgan matnni Google o‘qishi mumkin."
      ;;
    groq) echo "  Groq so‘rovlarni odatda saqlamaydi (nosozlik tekshiruvi uchun 30 kungacha log bo‘lishi mumkin)." ;;
  esac
  for attempt in 1 2 3; do
    ask_secret key "$label API kaliti (yozganda ko‘rinmaydi; Enter — bekor qilish)"
    if [ -z "$key" ]; then
      warn "$label kaliti kiritilmadi."
      return 0
    fi
    status=0
    # The key travels on standard input only and is never printed.
    result=$(printf '%s' "$key" | node "$LAUNCHER" check-ai-key "$p") || status=$?
    case "$status" in
      0) ok "$label: $result" ;;
      4) warn "$result — saqlanadi; sayt ishga tushganda yana tekshiriladi." ;;
      *)
        key=''
        warn "$result."
        [ "$attempt" -lt 3 ] && echo "  Qaytadan kiriting."
        continue
        ;;
    esac
    status=0
    printf '%s' "$key" | node "$LAUNCHER" set-ai-key "$p" || status=$?
    key=''
    if [ "$status" -eq 0 ]; then
      CHANGED=1
      return 0
    fi
    [ "$status" -eq 3 ] || fail "Sozlamalar faylini yozib bo‘lmadi."
  done
  key=''
  warn "$label kaliti saqlanmadi."
}

bot_tokens() {
  local status=0
  if [ -n "$TOKEN_FILE" ]; then
    step "Telegram bot tokenlari — fayldan"
    node "$LAUNCHER" import-tokens "$TOKEN_FILE" || status=$?
    case "$status" in
      0) CHANGED=1 ;;
      3) fail "Tokenlar yozilmadi — yuqoridagi sababga qarang." ;;
      *) fail "bot/.env faylini yozib bo‘lmadi." ;;
    esac
    return 0
  fi
  step "Telegram bot tokenlari"
  ask_tokens
  if [ -z "$TOKEN_ANSWERS" ]; then
    warn "Token kiritilmadi."
    return 0
  fi
  printf '%s\n' "$TOKEN_ANSWERS" | node "$LAUNCHER" write-tokens || status=$?
  TOKEN_ANSWERS=''
  case "$status" in
    0) CHANGED=1 ;;
    3) warn "Tokenlar saqlanmadi — qaytadan: ./kalit.sh bot" ;;
    *) fail "bot/.env faylini yozib bo‘lmadi." ;;
  esac
}

menu() {
  local choice
  while :; do
    echo
    printf '%sHozir:%s %s\n' "$B" "$N" "$(node "$LAUNCHER" ai-keys)"
    printf '%sBotlar:%s %s\n' "$B" "$N" "$(roles_text "$(node "$LAUNCHER" tokens)")"
    echo "  1) Gemini — bepul    (aistudio.google.com/apikey)"
    echo "  2) Groq — bepul      (console.groq.com/keys)"
    echo "  3) Claude — pullik   (platform.claude.com)"
    echo "  4) ChatGPT — pullik  (platform.openai.com/api-keys)"
    echo "  5) Telegram bot tokenlari (@BotFather)"
    echo "  Enter — tugatish"
    ask choice "Tanlang"
    case "$choice" in
      1) ai_key gemini ;;
      2) ai_key groq ;;
      3) ai_key anthropic ;;
      4) ai_key openai ;;
      5) bot_tokens ;;
      '' | q | Q | 0) break ;;
      *) warn "1–5 dan birini tanlang." ;;
    esac
  done
}

command -v node >/dev/null 2>&1 || fail "Node.js topilmadi." "O‘rnating: https://nodejs.org → LTS, so‘ng Git Bash oynasini qayta oching."
case "$ONLY" in
  '') menu ;;
  bot) bot_tokens ;;
  *) ai_key "$ONLY" ;;
esac

if [ "$CHANGED" = 1 ]; then
  step "Tayyor"
  echo "  Yangi kalit sayt va botlar qayta ishga tushganda kuchga kiradi:"
  echo "    npm run dev oynasida Ctrl+C → yana: npm run dev"
  echo "  Tekshirish: npm run tekshir   (yoki saytda: AI sozlamalari → «Ulanishni tekshirish»)"
fi
