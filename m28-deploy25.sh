#!/bin/bash
# v25: ommaviy tariflar va yangiliklar SUPER_ADMIN kirganida ham (platforma rejimi) — asosiy maktabniki; tarjima qilingan
# sahifa (Chrome «Tarjima») React’ni yiqitmaydi; bosh sahifadagi Android kartochkasi /api/public/info’dan (404 so‘rovsiz).
# Tartib: fayllar va baza zaxirasi (FORCE RLS: app.platform=on + --enable-row-security) → 6 fayl → core, server, bot,
# veb yig‘iladi → hammasi o‘tsa sayt va bot qayta ishga tushadi. Yig‘ish yiqilsa: eski fayllar tiklanadi va qayta yig‘iladi.
set -u
export PATH=/opt/alt/alt-nodejs22/root/usr/bin:$PATH
ZIP=~/m28-yangilanish-25.zip
OUT=~/m28-deploy25.log
BK=~/m28-before25-$(date +%Y%m%d-%H%M%S)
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

# Database copy. Tables are FORCE RLS since 0044: the platform setting and --enable-row-security, as the app's backups.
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
unset DBURL DBPW
# Under FORCE RLS a dump without the platform setting would be silently near-empty: compare with the v24 copy.
PREV=$(ls -1t ~/m28-before24-*.dump 2>/dev/null | head -1)
if [ -n "$PREV" ] && [ "$(stat -c %s "$BK.dump")" -lt $(( $(stat -c %s "$PREV") * 8 / 10 )) ]; then
  log "DB_BACKUP FAIL (too small: $(stat -c %s "$BK.dump") vs $(stat -c %s "$PREV"))"; log TAMOM; exit 1
fi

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
curl -s -o /dev/null -w "SITE %{http_code}\n" --max-time 120 "$SITE/api/health" >> "$OUT"
curl -s -o /dev/null -w "BOT %{http_code}\n" --max-time 60 "$SITE/api/telegram/webhook/health" >> "$OUT"
curl -s -o /dev/null -w "DOCTOR %{http_code}\n" --max-time 30 "$SITE/api/platform/doctor" >> "$OUT"
curl -s -o /dev/null -w "IPHONE %{http_code}\n" --max-time 30 "$SITE/api/public/app/iphone.mobileconfig" >> "$OUT"
log "PLATFORM_FIELD $(curl -s --max-time 30 "$SITE/api/public/info" | grep -c '"platform"')"
log "APPS_FIELD $(curl -s --max-time 30 "$SITE/api/public/info" | grep -c '"apps"')"
curl -s -o /dev/null -w "PLANS %{http_code}\n" --max-time 30 "$SITE/api/public/plans" >> "$OUT"
log "INDEX $(curl -s --max-time 30 "$SITE/" | grep -o 'assets/index-[A-Za-z0-9_-]*\.js' | head -1)"
log "DIST $(ls ~/28-maktab/28-maktab/web/dist/assets | grep -o '^index-[A-Za-z0-9_-]*\.js' | head -1)"
log "BACKUP $BK"
log "END $(date +%H:%M:%S)"
log TAMOM
