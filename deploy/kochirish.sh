#!/usr/bin/env bash
# 28-MAKTAB — kompyuterdagi ma’lumotlarni (baza + yuklangan fayllar) shu serverga ko‘chirish.
#
#  1) Kompyuterda:  npm run backup            → data/backups/maktab28-YYYYMMDD-HHMMSS.{dump,files.tgz,json}
#  2) Uch faylni serverga yuboring (masalan, /root/zaxira/ papkasiga — docs/VPS.md)
#  3) Serverda, 28-maktab papkasida:  bash deploy/kochirish.sh /root/zaxira/maktab28-YYYYMMDD-HHMMSS.json
#
# Nima qiladi: nusxani YANGI bazaga tiklaydi va jadvallardagi qatorlar sonini nusxadagi bilan solishtiradi;
# fayllarni sayt papkasiga qo‘shadi; so‘ng tiklangan baza asosiy bo‘ladi. Serverdagi oldingi baza
# o‘chirilmaydi — «maktab28_eski_…» nomi bilan qoladi. Sayt qayta ishga tushganda migratsiyalar va
# ilova roli huquqlari o‘zi qo‘llanadi. Parollar hech qayerga chiqarilmaydi.
#   --ha   so‘ramasdan davom etish
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
ok() { printf '  \033[32m✓\033[0m %s\n' "$*"; }
die() {
  printf '\n\033[31m✗ %s\033[0m\n' "$*" >&2
  exit 1
}

yes=0
manifest=''
for a in "$@"; do
  case $a in
    --ha) yes=1 ;;
    -*) die "Noma’lum parametr: $a" ;;
    *) manifest=$a ;;
  esac
done
[ -n "$manifest" ] || die "Foydalanish: bash deploy/kochirish.sh /root/zaxira/maktab28-YYYYMMDD-HHMMSS.json"
[ -f docker-compose.yml ] || die "Buyruqni 28-maktab papkasida bajaring."
[ -f .env ] || die ".env yo‘q — avval: bash deploy/ornatish.sh"
[ -f "$manifest" ] || die "Fayl topilmadi: $manifest"

name=$(basename "$manifest")
stamp=$(printf '%s' "$name" | sed -n 's/^maktab28-\([0-9]\{8\}-[0-9]\{6\}\)\.json$/\1/p')
[ -n "$stamp" ] || die "Manifest nomi maktab28-YYYYMMDD-HHMMSS.json ko‘rinishida bo‘lsin: $name"
dir=$(cd "$(dirname "$manifest")" && pwd)
dump="$dir/maktab28-$stamp.dump"
files="$dir/maktab28-$stamp.files.tgz"
[ -f "$dump" ] || die "Baza nusxasi topilmadi: $dump (uchala fayl bitta papkada bo‘lsin)"
has_files=0
if grep -q '"files": *{' "$manifest"; then
  [ -f "$files" ] || die "Fayllar arxivi topilmadi: $files"
  has_files=1
fi

docker compose ps --status running --services 2>/dev/null | grep -qx site || die "Sayt ishlamayapti — avval: bash deploy/ornatish.sh"

say "Ko‘chirish: $stamp"
echo "  Serverdagi hozirgi baza «maktab28_eski_…» nomi bilan saqlanib qoladi (o‘chirilmaydi),"
echo "  kompyuterdan kelgan ma’lumotlar asosiy bo‘ladi. Sayt va botlar 1–3 daqiqa to‘xtaydi."
if [ "$yes" -ne 1 ]; then
  read -rp "  Davom etilsinmi? (ha/yo‘q): " answer </dev/tty || answer=''
  [ "$answer" = "ha" ] || die "To‘xtatildi — hech narsa o‘zgarmadi."
fi

psql_db() { docker compose exec -T db psql -v ON_ERROR_STOP=1 -X -q -t -A -U maktab28 -d postgres "$@"; }
work=maktab28_kochirilgan

say "1/5 Nusxa fayllari saytga"
docker compose exec -T -u root site sh -c 'mkdir -p /app/data/backups && chown node:node /app/data/backups'
docker compose cp "$manifest" "site:/app/data/backups/maktab28-$stamp.json" >/dev/null
docker compose cp "$dump" "site:/app/data/backups/maktab28-$stamp.dump" >/dev/null
if [ "$has_files" -eq 1 ]; then docker compose cp "$files" "site:/app/data/backups/maktab28-$stamp.files.tgz" >/dev/null; fi
docker compose exec -T -u root site sh -c "chown node:node /app/data/backups/maktab28-$stamp.* && chmod 640 /app/data/backups/maktab28-$stamp.*"
ok "fayllar /app/data/backups da"

say "2/5 Yangi bazaga tiklash va tekshirish"
docker compose stop bot >/dev/null
if [ "$(psql_db -c "select count(*) from pg_database where datname = '$work'")" != "0" ]; then
  # A copy left by an earlier attempt that did not finish: it is not the live database.
  psql_db -c "drop database \"$work\" with (force)" >/dev/null
  ok "oldingi tugallanmagan urinishdagi «$work» olib tashlandi"
fi
docker compose exec -T site sh -c "rm -rf /app/data/uploads-kochirilgan"
files_arg=''
if [ "$has_files" -eq 1 ]; then files_arg='--files-into /app/data/uploads-kochirilgan'; fi
# shellcheck disable=SC2086 # files_arg is two words on purpose
docker compose exec -T site node packages/core/dist/scripts/backup.js --restore "$stamp" --into "$work" $files_arg

if [ "$has_files" -eq 1 ]; then
  say "3/5 Yuklangan fayllar"
  docker compose exec -T site sh -c 'cp -a /app/data/uploads-kochirilgan/. /app/data/uploads/ && rm -rf /app/data/uploads-kochirilgan'
  ok "fayllar sayt papkasiga qo‘shildi"
else
  say "3/5 Yuklangan fayllar — nusxada yo‘q"
fi

say "4/5 Tiklangan baza asosiy bo‘ladi"
docker compose stop site bot >/dev/null
old="maktab28_eski_$(date +%Y%m%d_%H%M%S)"
psql_db <<SQL >/dev/null
select pg_terminate_backend(pid) from pg_stat_activity where datname in ('maktab28', '$work') and pid <> pg_backend_pid();
alter database maktab28 rename to "$old";
alter database "$work" rename to maktab28;
SQL
ok "oldingi baza: $old (o‘chirilmadi)"

say "5/5 Ishga tushirish"
docker compose up -d >/dev/null
for i in $(seq 1 60); do
  if docker compose exec -T site wget -qO- http://127.0.0.1:4000/api/health >/dev/null 2>&1; then break; fi
  [ "$i" -eq 60 ] && die "Sayt javob bermadi: docker compose logs site. Qaytarish: bazalar nomini almashtiring ($old → maktab28)."
  sleep 5
done
ok "sayt ishlayapti — kompyuterdagi login va parollaringiz bilan kiring"
echo
echo "Oldingi baza kerak bo‘lmasa (hammasi joyida ekaniga ishonch hosil qilgach):"
echo "  docker compose exec db dropdb -U maktab28 $old"
