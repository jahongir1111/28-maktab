#!/bin/bash
# v29 = v28 (v27 Global Support Center 0045, GPS aniqligi 0046, arizada barcha davlatlar 0047) + 29-bosqich:
# Premium, to‘lovlar va AI provayderlari faqat platforma egasida (SUPER_ADMIN), bitta platforma kartasi (migratsiya
# 0048: platform_payment_settings, 28-maktab kartasi 16 xonali bo‘lsa o‘zi ko‘chiriladi), pulni qaytarish. Hammasi
# faqat qo‘shuvchi; server ishga tushganda bajariladi. v27 va v28 ishga tushirilmagan edi — bu ZIP ularni ham o‘z
# ichiga oladi. Karta raqami logga yozilmaydi (faqat «bor/yo‘q»).
# Tartib: fayllar va baza zaxirasi (FORCE RLS: app.platform=on + --enable-row-security, o‘qilishi tekshiriladi) →
# fayllar → core, server, bot, veb yig‘iladi → hammasi o‘tsa qayta ishga tushadi → migratsiyalar va API tekshiruvi.
# Yig‘ish yiqilsa: eski fayllar tiklanadi va qayta yig‘iladi (sayt eski versiyada qoladi). Ma’lumot o‘chirilmaydi.
set -u
export PATH=/opt/alt/alt-nodejs22/root/usr/bin:$PATH
ZIP=~/m28-yangilanish-29.zip
OUT=~/m28-deploy29.log
BK=~/m28-before29-$(date +%Y%m%d-%H%M%S)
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
PREV=$(ls -1t ~/m28-before2*.dump 2>/dev/null | grep -v "^$BK" | head -1)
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
# The first request starts the app; the migrations (0045–0048) run before it answers.
curl -s -o /dev/null -w "SITE %{http_code}\n" --max-time 180 "$SITE/api/health" >> "$OUT"
Q() { PGPASSWORD="$DBPW" PGOPTIONS='-c app.platform=on' psql "$DBURL" -tAc "$1" 2>/dev/null; }
for i in 1 2 3 4 5 6 7 8; do
  T=$(Q "select (select count(*) from information_schema.columns where table_schema='public' and ((table_name='location_shares' and column_name='gps_state') or (table_name='school_applications' and column_name='country_code'))) = 2 and to_regclass('public.support_tickets') is not null and to_regclass('public.platform_payment_settings') is not null")
  [ "$T" = "t" ] && break
  sleep 5
done
log "NEW_SCHEMA ${T:-?}"
log "SUPPORT_FORCED $(Q "select string_agg(relname || '=' || relrowsecurity || '/' || relforcerowsecurity, ' ') from pg_class where relname in ('support_tickets','support_messages')")"
log "APPLICATIONS_COUNTRY $(Q "select 'UZ=' || count(*) filter (where country_code = 'UZ') || ' bosh=' || count(*) filter (where country_code is null) || ' jami=' || count(*) from school_applications")"
# The platform card: only whether it is set and switched on — never the number.
log "PLATFORM_CARD $(Q "select 'rows=' || count(*) || ' set=' || coalesce(bool_or(payment_card_number is not null)::text, 'f') || ' on=' || coalesce(bool_or(manual_payments_enabled)::text, 'f') from platform_payment_settings")"
log "SCHOOL28_CARD_WAS $(Q "select coalesce(bool_or(payment_card_number is not null)::text, 'f') from school_settings where school_id = '00000000-0000-4000-8000-000000000028'")"
log "MIGRATIONS_AFTER $(Q "select count(*) from drizzle.__drizzle_migrations" || echo '?')"
unset DBURL DBPW
curl -s -o /dev/null -w "BOT %{http_code}\n" --max-time 60 "$SITE/api/telegram/webhook/health" >> "$OUT"
curl -s -o /dev/null -w "DOCTOR %{http_code}\n" --max-time 30 "$SITE/api/platform/doctor" >> "$OUT"
curl -s -o /dev/null -w "SUPPORT_USER %{http_code}\n" --max-time 30 "$SITE/api/support/unread" >> "$OUT"
curl -s -o /dev/null -w "SUPPORT_OWNER %{http_code}\n" --max-time 30 "$SITE/api/platform/support/unread" >> "$OUT"
# The phone's GPS-status route: without a share token it must answer 401 (proves the route is live; nothing is written).
curl -s -o /dev/null -w "GPS_STATUS %{http_code}\n" --max-time 30 -X POST -H 'content-type: application/json' --data '{"gps":"off"}' "$SITE/api/location/push/status" >> "$OUT"
curl -s -o /dev/null -w "PLANS %{http_code}\n" --max-time 30 "$SITE/api/public/plans" >> "$OUT"
# Owner-only routes answer 401 without a session (they exist); the director's old ones are gone.
curl -s -o /dev/null -w "PAYSET_OWNER %{http_code}\n" --max-time 30 "$SITE/api/platform/payment-settings" >> "$OUT"
curl -s -o /dev/null -w "AI_OWNER %{http_code}\n" --max-time 30 "$SITE/api/platform/ai" >> "$OUT"
curl -s -o /dev/null -w "PAYSET_OLD %{http_code}\n" --max-time 30 "$SITE/api/admin/payment-settings" >> "$OUT"
curl -s -o /dev/null -w "APPLY %{http_code}\n" --max-time 30 "$SITE/apply" >> "$OUT"
curl -s -o /dev/null -w "FLAGS_FONT %{http_code}\n" --max-time 30 "$SITE/fonts/TwemojiCountryFlags.woff2" >> "$OUT"
log "INDEX $(curl -s --max-time 30 "$SITE/" | grep -o 'assets/index-[A-Za-z0-9_-]*\.js' | head -1)"
log "DIST $(ls ~/28-maktab/28-maktab/web/dist/assets | grep -o '^index-[A-Za-z0-9_-]*\.js' | head -1)"
log "CHUNKS support=$(ls ~/28-maktab/28-maktab/web/dist/assets | grep -c '^SupportCenter-') country=$(ls ~/28-maktab/28-maktab/web/dist/assets | grep -c '^CountryPicker-')"
log "BACKUP $BK"
log "END $(date +%H:%M:%S)"
log TAMOM
