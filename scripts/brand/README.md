# 28-MAKTAB logotipi (3D)

Ilova belgisi, sayt belgilari va Telegram botlar rasmlari — bitta 3D sahnadan (Three.js): oltin qalqon, ko‘k emal,
«28» medali (bo‘rtma raqamlar), ochiq kitob va bitiruvchi qalpoqchasi. Saytdagi 3D gerb (`web/src/three/crestScene.js`)
bilan bir xil.

Qayta yaratish (repozitoriy ildizida):

```bash
npm i --no-save --prefix /tmp/brand opentype.js@1
OPENTYPE=/tmp/brand/node_modules/opentype.js/dist/opentype.module.js PLAYWRIGHT_MODULE=$(npm root -g)/playwright/index.mjs \
  node scripts/brand/render-icon.mjs /tmp/brand/crest.png
python3 scripts/brand/compose-icons.py /tmp/brand/crest.png /tmp/brand/out
```

`/tmp/brand/out` dagi fayllar qayerga ko‘chiriladi:

| Fayl | Joyi |
|---|---|
| `icon.png`, `adaptive-icon.png`, `adaptive-bg.png`, `adaptive-monochrome.png`, `splash-icon.png` | `mobile/assets/` |
| `favicon-48.png` | `mobile/assets/favicon.png` |
| `favicon-32.png`, `icon-192.png`, `icon-512.png`, `maskable-512.png`, `apple-touch-icon.png` | `web/public/icons/` |
| `icon.svg` | `web/public/icon.svg` |
| `crest-3d.png` | `bot/assets/brand/` (so‘ng `node bot/scripts/telegram-assets.mjs`) |

Shrift: Poppins Bold (SIL Open Font License).
