#!/bin/bash
# v24: 19–24-bosqich — ko‘p maktab umumiy hostingda (FORCE RLS, migratsiya 0044), bosh sahifada «28-Global Maktab»,
# Boshqaruv markazi, AI System Doctor, iPhone o‘rnatish fayli, Android/iPhone kartochkalari.
# Tartib: fayllar va baza zaxirasi → yangi fayllar → core, server, bot, veb yig‘iladi → hammasi o‘tsa sayt va bot qayta
# ishga tushadi (0042–0044 migratsiyalari server ishga tushganda bajariladi). Bitta yig‘ish yiqilsa: eski fayllar
# tiklanadi, yangi qo‘shilganlari olib tashlanadi, eski versiya qayta yig‘iladi va hech narsa qayta ishga tushmaydi.
set -u
export PATH=/opt/alt/alt-nodejs22/root/usr/bin:$PATH
ZIP=~/m28-yangilanish-24.zip
OUT=~/m28-deploy24.log
BK=~/m28-before24-$(date +%Y%m%d-%H%M%S)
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

# Database copy before the migrations (until 0044 the owner still reads every row).
cd ~/28-maktab/28-maktab || { log "NO_APP_DIR"; log TAMOM; exit 1; }
# .env has Windows line endings (CRLF): strip \r, and pass PGPASSWORD from .env the way the app does.
DBURL=$(grep -E '^DATABASE_URL=' .env | head -1 | cut -d= -f2- | tr -d '\r' | sed -e "s/^[\"']//" -e "s/[\"']$//")
DBPW=$(grep -E '^PGPASSWORD=' .env | head -1 | cut -d= -f2- | tr -d '\r' | sed -e "s/^[\"']//" -e "s/[\"']$//")
if [ -z "$DBURL" ]; then log "DB_BACKUP FAIL (no DATABASE_URL)"; log TAMOM; exit 1; fi
if ! command -v pg_dump > /dev/null; then log "DB_BACKUP FAIL (no pg_dump)"; log TAMOM; exit 1; fi
if PGPASSWORD="$DBPW" pg_dump --format=custom --no-owner --no-privileges --dbname="$DBURL" -f "$BK.dump" 2> "$BK.dump.err" \
   && pg_restore --list "$BK.dump" > "$BK.dump.toc" 2>> "$BK.dump.err" \
   && pg_restore --file=/dev/null "$BK.dump" 2>> "$BK.dump.err"; then
  log "DB_BACKUP ok $(stat -c %s "$BK.dump") toc=$(grep -c 'TABLE DATA' "$BK.dump.toc") $(pg_dump --version | head -1)"
else
  log "DB_BACKUP FAIL $(tail -c 400 "$BK.dump.err" | tr '\n' ' ')"
  log TAMOM
  exit 1
fi
unset DBURL DBPW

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
log "INDEX $(curl -s --max-time 30 "$SITE/" | grep -o 'assets/index-[A-Za-z0-9_-]*\.js' | head -1)"
log "DIST $(ls ~/28-maktab/28-maktab/web/dist/assets | grep -o '^index-[A-Za-z0-9_-]*\.js' | head -1)"
log "BACKUP $BK"
log "END $(date +%H:%M:%S)"
log TAMOM
