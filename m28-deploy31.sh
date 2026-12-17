#!/bin/bash
# v31 = v30 (saytda, 2026-12-16 14:22) + 31/31b-bosqich: chat ULTIMATE bo‘shliqlari va emoji.
#   - Maxfiy papka: o‘zi qo‘ygan raqamli kod (4–8 raqam, har safar), har 5 xato — 15 daq./1/6/24 soat qulf; papka ichida
#     «Yangi maxfiy chat»; sahifadan chiqqanda qulflanadi; login/guruh qidiruvi.
#   - Maxfiy papka o‘quvchilarda ham: faqat o‘quvchilarning o‘zaro suhbati; katta odam qatnashgan suhbat hech kimning
#     papkasiga tushmaydi; kim kim bilan ekanini faqat SUPER_ADMIN ko‘radi (xabar matnini emas).
#   - Guruh: rasm, «faqat adminlar yozadi»/«a’zolar qo‘sha oladi», taklif havolalari; aralash yosh — direktor ruxsati bilan.
#   - Rozilik bilan xavfsizlik surati (yashirin emas); SUPER_ADMIN «Xavfsizlik markazi».
#   - Emoji: Apple qurilmalarida native, boshqalarida Microsoft Fluent Emoji 3D (MIT), o‘z serverimizda.
#   - Joylashuv qatori ixcham: tepada ingichka qator, batafsil holat Profilga ko‘chdi (ko‘rinishi saqlanadi).
# Migratsiyalar 0051_chat_privacy, 0052_chat_folder_session, 0053_chat_groups_security — FAQAT QO‘SHUVCHI (ustun/jadval
# qo‘shadi, hech narsa o‘chirmaydi); server ishga tushganda bajariladi. Logga xabar matni yoki shaxsiy ma’lumot
# yozilmaydi — faqat sonlar va «bor/yo‘q».
# Tartib: fayllar va baza zaxirasi (FORCE RLS: app.platform=on + --enable-row-security, o‘qilishi tekshiriladi) →
# fayllar → core, server, bot, veb yig‘iladi → hammasi o‘tsa qayta ishga tushadi → migratsiyalar va API tekshiruvi.
# Yig‘ish yiqilsa: eski fayllar tiklanadi va qayta yig‘iladi (sayt eski versiyada qoladi). Ma’lumot o‘chirilmaydi.
set -u
export PATH=/opt/alt/alt-nodejs22/root/usr/bin:$PATH
ZIP=~/m28-yangilanish-31.zip
OUT=~/m28-deploy31.log
BK=~/m28-before31-$(date +%Y%m%d-%H%M%S)
SITE=https://28-globalmaktab.uz
: > "$OUT"
log() { echo "$*" >> "$OUT"; }
log "START $(date +%H:%M:%S)"
[ -f "$ZIP" ] || { log "NO_ZIP"; log TAMOM; exit 1; }
log "ZIP_SHA $(sha256sum "$ZIP" | cut -c1-16)"

cd ~/28-maktab || { log "NO_DIR"; log TAMOM; exit 1; }
unzip -Z1 "$ZIP" | grep -v '/$' > "$BK.list"
: > "$BK.new"
while read -r f; do [ -e "$f" ] || echo "$f" >> "$BK.new"; done < "$BK.list"
tar --ignore-failed-read -czf "$BK.tgz" -T "$BK.list" 2>/dev/null
log "FILES_BACKUP list=$(wc -l < "$BK.list") new=$(wc -l < "$BK.new") tgz=$(stat -c %s "$BK.tgz" 2>/dev/null || echo 0)"

# Database copy before the migrations. FORCE RLS: the platform setting and --enable-row-security.
cd ~/28-maktab/28-maktab || { log "NO_APP_DIR"; log TAMOM; exit 1; }
# .env has Windows line endings (CRLF): strip \r, and pass PGPASSWORD from .env the way the app does.
DBURL=$(grep -E '^DATABASE_URL=' .env | head -1 | cut -d= -f2- | tr -d '\r' | sed -e "s/^[\"']//" -e "s/[\"']$//")
DBPW=$(grep -E '^PGPASSWORD=' .env | head -1 | cut -d= -f2- | tr -d '\r' | sed -e "s/^[\"']//" -e "s/[\"']$//")
if [ -z "$DBURL" ]; then log "DB_BACKUP FAIL (no DATABASE_URL)"; log TAMOM; exit 1; fi
if ! command -v pg_dump > /dev/null; then log "DB_BACKUP FAIL (no pg_dump)"; log TAMOM; exit 1; fi
if PGPASSWORD="$DBPW" PGOPTIONS='-c app.platform=on' pg_dump --enable-row-security --format=custom --no-owner --no-privileges --dbname="$DBURL" -f "$BK.dump" 2> "$BK.dump.err" \
   && pg_restore --list "$BK.dump" > "$BK.dump.toc" 2>> "$BK.dump.err" \
   && pg_restore --file=/dev/null "$BK.dump" 2>> "$BK.dump.err"; then
  log "DB_BACKUP ok $(stat -c %s "$BK.dump") toc=$(grep -c 'TABLE DATA' "$BK.dump.toc") $(pg_dump --version | head -1)"
else
  log "DB_BACKUP FAIL $(tail -c 400 "$BK.dump.err" | tr '\n' ' ')"
  log TAMOM
  exit 1
fi
# Under FORCE RLS a dump without the platform setting would be silently near-empty: compare with the last copy.
PREV=$(ls -1t ~/m28-before*.dump 2>/dev/null | grep -v "^$BK" | head -1)
if [ -n "$PREV" ] && [ "$(stat -c %s "$BK.dump")" -lt $(( $(stat -c %s "$PREV") * 8 / 10 )) ]; then
  log "DB_BACKUP FAIL (too small: $(stat -c %s "$BK.dump") vs $(stat -c %s "$PREV") $PREV)"; log TAMOM; exit 1
fi
log "DB_PREV ${PREV:-none} $( [ -n "$PREV" ] && stat -c %s "$PREV")"
MIG_BEFORE=$(PGPASSWORD="$DBPW" psql "$DBURL" -tAc "select count(*) from drizzle.__drizzle_migrations" 2>/dev/null || echo '?')
log "MIGRATIONS_BEFORE $MIG_BEFORE"

cd ~/28-maktab && unzip -o -q "$ZIP" && log "UNZIP ok" || { log "UNZIP FAIL"; log TAMOM; exit 1; }

build() {
  cd ~/28-maktab/28-maktab || return 1
  npm run build -w @m28/core >> "$OUT" 2>&1; local C=$?
  npm run build -w server >> "$OUT" 2>&1; local S=$?
  npm run build -w bot >> "$OUT" 2>&1; local B=$?
  npm run build -w web >> "$OUT" 2>&1; local W=$?
  log "CORE_EXIT $C SERVER_EXIT $S BOT_EXIT $B WEB_EXIT $W"
  [ "$C$S$B$W" = "0000" ]
}

if ! build; then
  log "BUILD_FAILED — eski fayllar tiklanmoqda"
  cd ~/28-maktab && tar -xzf "$BK.tgz"
  while read -r f; do [ -n "$f" ] && rm -f -- "$f"; done < "$BK.new"
  if build; then log "ROLLBACK_BUILD ok (eski versiya, qayta ishga tushirilmadi)"; else log "ROLLBACK_BUILD FAIL"; fi
  log TAMOM
  exit 1
fi

mkdir -p ~/28-maktab/28-maktab/tmp ~/28-maktab/botapp/tmp
touch ~/28-maktab/28-maktab/tmp/restart.txt ~/28-maktab/botapp/tmp/restart.txt
sleep 8
# The first request starts the app; the migrations (0051–0053) run before it answers.
curl -s -o /dev/null -w "SITE %{http_code}\n" --max-time 180 "$SITE/api/health" >> "$OUT"
Q() { PGPASSWORD="$DBPW" PGOPTIONS='-c app.platform=on' psql "$DBURL" -tAc "$1" 2>/dev/null; }
for i in 1 2 3 4 5 6 7 8; do
  T=$(Q "select
      to_regclass('public.chat_invites') is not null
      and to_regclass('public.chat_security_events') is not null
      and to_regclass('public.chat_group_requests') is not null
      and (select count(*) from information_schema.columns where table_schema='public' and (
             (table_name='chat_conversations' and column_name='photo_file_id')
          or (table_name='chat_conversations' and column_name='settings')
          or (table_name='chat_unlocks' and column_name='password_hash')
          or (table_name='chat_unlocks' and column_name='unlocked_session')
          or (table_name='users' and column_name='chat_settings'))) = 5
      and 'security_photo' = any(enum_range(null::public.file_kind)::text[])")
  [ "$T" = "t" ] && break
  sleep 5
done
log "NEW_SCHEMA ${T:-?}"
# Every new tenant table under row level security, FORCEd (the app runs as the tables' owner here).
log "NEW_FORCED $(Q "select string_agg(relname || '=' || relrowsecurity || '/' || relforcerowsecurity, ' ' order by relname) from pg_class where relname in ('chat_invites','chat_security_events','chat_group_requests')")"
# The private folders stay (only numbers): how many people set a code, how many chats are hidden now.
log "FOLDERS $(Q "select 'codes=' || count(*) filter (where password_hash is not null) from chat_unlocks") hidden=$(Q "select count(*) from chat_participants where hidden_at is not null")"
# The platform card: only whether it is set and switched on — never the number.
log "PLATFORM_CARD $(Q "select 'rows=' || count(*) || ' set=' || coalesce(bool_or(payment_card_number is not null)::text, 'f') || ' on=' || coalesce(bool_or(manual_payments_enabled)::text, 'f') from platform_payment_settings")"
log "MIGRATIONS_AFTER $(Q "select count(*) from drizzle.__drizzle_migrations" || echo '?')"
unset DBURL DBPW
curl -s -o /dev/null -w "BOT %{http_code}\n" --max-time 60 "$SITE/api/telegram/webhook/health" >> "$OUT"
curl -s -o /dev/null -w "DOCTOR %{http_code}\n" --max-time 30 "$SITE/api/platform/doctor" >> "$OUT"
# The new chat routes answer 401 without a session (they exist): list, hidden folder, group invites, Security Center.
curl -s -o /dev/null -w "CHAT_LIST %{http_code}\n" --max-time 30 "$SITE/api/chat/conversations?all=1" >> "$OUT"
curl -s -o /dev/null -w "CHAT_HIDDEN %{http_code}\n" --max-time 30 "$SITE/api/chat/hidden" >> "$OUT"
curl -s -o /dev/null -w "SECURITY_EVENTS %{http_code}\n" --max-time 30 "$SITE/api/platform/security/chat-events" >> "$OUT"
curl -s -o /dev/null -w "PUPIL_FOLDERS %{http_code}\n" --max-time 30 "$SITE/api/platform/security/pupil-folders" >> "$OUT"
curl -s -o /dev/null -w "PLANS %{http_code}\n" --max-time 30 "$SITE/api/public/plans" >> "$OUT"
# The emoji served from our own server (Apple devices use their own; everyone else these WebP files).
curl -s -o /dev/null -w "EMOJI_INDEX %{http_code}\n" --max-time 30 "$SITE/emoji/index.json" >> "$OUT"
curl -s -o /dev/null -w "APPLY %{http_code}\n" --max-time 30 "$SITE/apply" >> "$OUT"
log "INDEX $(curl -s --max-time 30 "$SITE/" | grep -o 'assets/index-[A-Za-z0-9_-]*\.js' | head -1)"
log "DIST $(ls ~/28-maktab/28-maktab/web/dist/assets | grep -o '^index-[A-Za-z0-9_-]*\.js' | head -1)"
log "EMOJI_FILES $(ls ~/28-maktab/28-maktab/web/dist/emoji 2>/dev/null | grep -c '\.webp$')"
log "BACKUP $BK"
log "END $(date +%H:%M:%S)"
log TAMOM
