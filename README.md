# J.A.R.V.I.S. v2 — Android APK Loyihasi

Ushbu papka [jarvis-os](../jarvis-os) ilovasini haqiqiy **`.apk`** faylga aylantirish uchun tayyor **Android WebView + GitHub Actions** loyihasidir.

## Telefondan turib tayyor `JARVIS.apk` olish (oddiy qadamlar)

1. **GitHub.com** saytida (yoki ilovasida) bepul akkaunt oching va **New repository** tugmasini bosing (masalan: `jarvis-app`).
2. **Chrome brauzerda** `jarvis-android` ichidagi **barcha fayl va papkalarni** (shu jumladan `.github/workflows/build-apk.yml` ni!) o'sha repozitoriyga yuklang (`Upload files` yoki `git push`).
3. Repozitoriyning **Actions** bo'limiga kiring — **«Build JARVIS APK»** avtomatik ishga tushadi (2–3 daqiqa kutasiz).
4. Yashil belgi ✅ chiqqach, ustiga bosing → pastda **Artifacts** bo'limidan **`JARVIS-v2-APK`** ni yuklab oling.
5. Ichidagi `app-debug.apk` faylini telefoningizga o'rnating!

## Nimalar qo'llab-quvvatlanadi
- To'liq ekranli qorong'i obsidian HUD (`#050911`) va Arc Reactor adaptive ikonka
- `localStorage` (barcha `jarvis_state_v2` ma'lumotlari, xotira, vazifa, makros va analitika saqlanadi)
- Mikrofon ruxsati (`RECORD_AUDIO` — ovozli buyruqlar uchun)
- Fayl tanlagich (JSON/CSV import-eksport uchun)
- Xavfsiz tashqi havolalar (`https://`, `tg://`, `mailto:`, `tel:`)
- Orqaga qaytish tugmasi (`OnBackPressedCallback`)
