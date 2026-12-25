# Drift Infinity · دریفت بی‌نهایت

An endless, seeded, procedural mountain road with a real vehicle-dynamics model. Pure static Three.js, no build step, installable as an app and fully playable offline.

▶ **Play:** https://blueqit.github.io/drift-infinity/

## Features
- **Infinite world**: seeded road, terrain and five biomes (forest, mountain, desert, coast, city) streamed in chunks and disposed behind you. The same seed always gives the same road.
- **Physics**: 4-wheel rigid body at 120–240 Hz with tyre slip, suspension, load transfer, differentials (open/LSD/locked), RWD/AWD/FWD, ABS/TCS/ESC, manual or automatic gearbox, clutch and handbrake drifting.
- **Cameras**: cockpit (animated tach, speedo in km/h or mph, gear LCD, shift lights, odometer, fuel/temp, rotating steering wheel, live mirror), chase, hood and orbit/photo.
- **Modes**: Drift (combos, multipliers, best score), Time Attack (checkpoints, time bonus, best distance), Free Roam. Bests are saved in localStorage.
- **Effects**: tyre smoke, skid marks, dawn/day/sunset/night or a full day cycle with headlights at night, wet weather, bloom and post-processing. Quality presets are auto-detected on mobile.
- **Audio**: procedural Web Audio engine, turbo and tyre sounds, unlocked on the first tap (works on iOS).
- **Controls**: keyboard (rebindable), gamepad (with rumble), touch (on-screen wheel, tilt or buttons, analog pedals, handbrake, shift).
- **UI**: animated menu, pause, HUD, garage/car tuning and settings (graphics, audio, controls, gameplay, world seed). Full English and Persian (RTL) support. All settings are saved.

## Controls
| Action | Keyboard | Gamepad |
|---|---|---|
| Throttle / brake (hold brake = reverse) | W / S, ↑ / ↓ | RT / LT |
| Steer | A / D, ← / → | Left stick |
| Handbrake | Space | A |
| Shift up / down | E / Q | RB / LB |
| Clutch | X | B |
| Camera | C | Y |
| Reset car | R | X |
| Look back · Lights | B · L | L3 · — |
| Pause | Esc / P | Start |

On touch screens, steer with the wheel at bottom-left (or tilt, or buttons; choose in Settings → Controls). The pedals and handbrake are at bottom-right.

## Install as an app
- **iPhone/iPad (Safari)**: Share → *Add to Home Screen*.
- **Android (Chrome)**: menu ⋮ → *Install app* / *Add to Home screen*.
- **Desktop (Chrome/Edge)**: click the install icon in the address bar, or use the *Install app* button in the menu.

After the first load, everything is cached by the service worker and the game runs offline.

## Development
Serve the folder with any static server, for example `python3 -m http.server`, then open `/`. After changing any file, run `node tools/build-sw.mjs`. This regenerates `sw.js` with a new precache list and cache version. Tests live in `tests/`: `node tests/physics.test.mjs`, `world.test.mjs` and `drive.test.mjs` run in Node; the rest use Playwright.

## Credits
- [three.js](https://threejs.org) r188, MIT License.
- [Vazirmatn](https://github.com/rastikerdar/vazirmatn) by Saber Rastikerdar, SIL Open Font License 1.1 (see `fonts/OFL-Vazirmatn.txt`).
- Some rendering and presentation ideas (procedural terrain shading, cockpit/HUD approach) were inspired by [fuji-drift](https://github.com/diffusionstudio/fuji-drift) by Diffusion Studio Inc., MIT License. No code or assets were copied.
- All models, textures and sounds are generated procedurally in code.

---

<div dir="rtl">

# دریفت بی‌نهایت

جاده‌ی کوهستانی بی‌پایان و رویه‌ای با فیزیک واقعی خودرو. ساخته‌شده با Three.js، بدون مرحله‌ی build، قابل نصب و کاملاً آفلاین.

▶ **بازی:** https://blueqit.github.io/drift-infinity/

## ویژگی‌ها
- **دنیای بی‌پایان**: جاده، زمین و پنج اقلیم (جنگل، کوهستان، کویر، ساحل، شهر) بر اساس «بذر جهان». هر بذر همیشه همان جاده را می‌سازد.
- **فیزیک**: لغزش تایر، تعلیق، انتقال وزن، دیفرانسیل‌ها، دیفرانسیل عقب/چهارچرخ/جلو، ABS/TCS/ESC، گیربکس دستی و خودکار، کلاچ و دریفت با ترمز دستی.
- **دوربین‌ها**: کابین (دورسنج، سرعت‌سنج km/h یا mph، دنده، چراغ تعویض دنده، کیلومترشمار، بنزین/دما، فرمان چرخان، آینه)، تعقیب، کاپوت و چرخشی.
- **حالت‌ها**: دریفت (کمبو و رکورد)، تایم اتک (ایستگاه بازرسی و زمان اضافه)، رانندگی آزاد. رکوردها ذخیره می‌شوند.
- **جلوه‌ها**: دود و رد لاستیک، طلوع/روز/غروب/شب یا چرخه‌ی کامل با چراغ جلو، جاده‌ی خیس، تنظیمات کیفیت با تشخیص خودکار موبایل.
- **صدا**: صدای موتور، توربو و تایر با Web Audio (سازگار با iOS).
- **کنترل**: کیبورد (قابل تغییر)، دسته‌ی بازی، لمسی (فرمان، شیب گوشی یا دکمه؛ پدال‌ها، ترمز دستی، تعویض دنده).
- **رابط کاربری**: منو، توقف، HUD، گاراژ و تنظیم خودرو، تنظیمات کامل، فارسی راست‌به‌چپ و انگلیسی.

## کنترل‌ها
W/S گاز و ترمز (نگه‌داشتن ترمز = دنده‌عقب) · A/D فرمان · Space ترمز دستی · E/Q تعویض دنده · X کلاچ · C دوربین · R بازنشانی · B نگاه به عقب · L چراغ · Esc توقف.
در گوشی، فرمان پایین چپ و پدال‌ها پایین راست هستند.

## نصب به‌عنوان اپ
- **آیفون (Safari)**: دکمه‌ی اشتراک ← *Add to Home Screen*
- **اندروید (Chrome)**: منوی ⋮ ← *Install app*
- **دسکتاپ (Chrome/Edge)**: آیکون نصب در نوار آدرس یا دکمه‌ی «نصب برنامه» در منو

بعد از اولین بارگذاری، بازی بدون اینترنت هم اجرا می‌شود.

## سپاس
three.js (MIT) · فونت وزیرمتن از صابر راستی‌کردار (OFL 1.1) · ایده‌هایی از fuji-drift (MIT، Diffusion Studio)

</div>
