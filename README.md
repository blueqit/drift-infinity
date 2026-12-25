<div dir="rtl">

# دریفت بی‌نهایت · Drift Infinity

یک دنیای بی‌پایان برای رانندگی و دریفت، با فیزیک واقعی خودرو، آب‌وهوای زنده و چرخه‌ی شب‌وروز. همه‌چیز با Three.js و بدون مرحله‌ی build ساخته شده است. بازی را می‌شود مثل یک اپ نصب کرد و کاملاً آفلاین اجرا کرد.

▶ **بازی:** https://blueqit.github.io/drift-infinity/

**ساخته شده توسط @blueqit**

## ویژگی‌ها
- **دنیای بی‌پایان و ترکیبی**: جاده، زمین و پنج اقلیم (جنگل انبوه، گردنه‌ی کوهستانی، جاده‌ی خاکی کویری، کنار دریاچه، چمنزار) پشت‌سرهم و نامنظم عوض می‌شوند. همه‌چیز از روی «بذر جهان» ساخته می‌شود و هر بذر همیشه همان جاده را می‌سازد. بخش‌هایی که پشت سر می‌مانند از حافظه پاک می‌شوند.
- **آب‌وهوا**: شش حالت (صاف، ابری، باران، طوفان با رعدوبرق، مه، برف). جاده خیس یا برفی می‌شود و چسبندگی تایرها هم تغییر می‌کند.
- **شب‌وروز**: طلوع، روز، غروب، شب یا چرخه‌ی کامل. آسمان فیزیکی دارد، با ماه، ستاره‌ها و ابرها. بازتاب روی آب هم هست.
- **فیزیک**: بدنه‌ی صلب با چهار چرخ (۱۲۰ تا ۲۴۰ هرتز)، لغزش تایر، تعلیق، انتقال وزن، دیفرانسیل (باز/LSD/قفل)، ABS، TCS، ESC، گیربکس دستی یا خودکار، کلاچ و دریفت با ترمز دستی. آسفالت، شانه‌ی شنی، جاده‌ی خاکی، خیسی و برف هر کدام چسبندگی خودشان را دارند.
- **خودرو**: مدل جدید با کابین کامل: داشبورد، نمایشگر، آینه‌ی زنده، فرمان چرخان و برف‌پاک‌کن‌هایی که واقعاً قطره‌ها را پاک می‌کنند. چراغ‌ها (خاموش/نزدیک/دور)، راهنما، فلاشر و بوق هم دارد.
- **حالت‌ها**: رانندگی آزاد (رکورد مسافت) و دریفت (امتیاز، کمبو، ضریب و رکورد).
- **صدا**: صدای موتور، توربو، تایر و صداهای طبیعت (باد، پرنده، آب، باران، رعد). همه با Web Audio ساخته می‌شوند و روی iOS با اولین لمس فعال می‌شوند.
- **رابط کاربری**: فارسی (راست‌به‌چپ) و انگلیسی، با تم آبی، منو، توقف، گاراژ و تنظیم خودرو، تنظیمات کامل، حالت عکاسی و نقشه‌ی کوچک. همه‌ی تنظیمات ذخیره می‌شوند.
- **کیفیت گرافیک**: چهار پیش‌تنظیم (کم، متوسط، زیاد، فوق‌العاده) که خودکار انتخاب می‌شوند، با رزولوشن پویا.

## کنترل‌ها
### کیبورد (دسکتاپ)
| کار | کلید |
|---|---|
| گاز / ترمز (نگه‌داشتن ترمز = دنده‌عقب) | W / S یا ↑ / ↓ |
| فرمان | A / D یا ← / → |
| ترمز دستی | Space |
| دنده بالا / پایین | E / Q |
| کلاچ | K |
| دوربین (کابین، تعقیب، کاپوت، چرخشی) | C |
| بازنشانی خودرو | R |
| نگاه به عقب | B |
| چراغ‌ها (خاموش/نزدیک/دور) | L |
| راهنمای چپ / راست | Z / X |
| فلاشر | V |
| برف‌پاک‌کن (خودکار/آهسته/تند/خاموش) | J |
| بوق | H |
| حالت عکاسی · نقشه | F · M |
| توقف | Esc / P |

دسته‌ی بازی هم پشتیبانی می‌شود: RT گاز، LT ترمز، استیک چپ فرمان، A ترمز دستی، RB/LB دنده، Y دوربین، R3 بوق، Start توقف.

### گوشی و تبلت (لمسی)
- **فرمان**: دکمه‌های ◀ ▶ پایین سمت چپ. ◀ همیشه به چپ می‌پیچد، حتی در زبان فارسی. در تنظیمات ← کنترل‌ها می‌توانید فرمان دایره‌ای یا شیب گوشی را هم انتخاب کنید.
- **پدال‌ها**: ترمز و گاز پایین سمت راست. هرچه پایین‌تر روی پدال فشار دهید، فشار بیشتر است. **HB** ترمز دستی است و ▲▼ تعویض دنده (در گیربکس دستی).
- **نوار آیکون پایین**: چراغ، راهنمای چپ، فلاشر، راهنمای راست، برف‌پاک‌کن و بوق.
- **بالا سمت راست**: عکس، دوربین و توقف.
- بازی برای حالت افقی طراحی شده است. در حالت عمودی پیام چرخاندن گوشی نمایش داده می‌شود. فاصله‌ی ناچ و نوار خانه‌ی آیفون رعایت شده است.

## نصب به‌عنوان اپ (PWA) و اجرای آفلاین
- **آیفون/آیپد (Safari)**: دکمه‌ی اشتراک ← *Add to Home Screen*
- **اندروید (Chrome)**: منوی ⋮ ← *Install app* یا *Add to Home screen*
- **دسکتاپ (Chrome/Edge)**: آیکون نصب در نوار آدرس، یا دکمه‌ی «نصب برنامه» در منو

بعد از اولین بارگذاری، همه‌ی فایل‌ها در service worker ذخیره می‌شوند. وقتی پایین منو «آمادهٔ بازی آفلاین» نوشته شد، بازی بدون اینترنت هم کامل اجرا می‌شود.

## سپاس و مجوزها
- طراحی و توسعه: **@blueqit**
- [three.js](https://threejs.org) نسخه‌ی r188، مجوز MIT
- فونت [وزیرمتن](https://github.com/rastikerdar/vazirmatn) از صابر راستی‌کردار، مجوز SIL Open Font License 1.1 (فایل `fonts/OFL-Vazirmatn.txt`)
- برخی ایده‌های نمایشی از [fuji-drift](https://github.com/diffusionstudio/fuji-drift) (MIT) الهام گرفته شده‌اند. هیچ کد یا فایلی از آن کپی نشده است.
- همه‌ی مدل‌ها، بافت‌ها و صداها با کد و به‌صورت رویه‌ای ساخته می‌شوند.

</div>

---

# Drift Infinity · دریفت بی‌نهایت

An endless open world to drive and drift in, with real vehicle physics, live weather and a day/night cycle. It is pure static Three.js with no build step. You can install it as an app and play it fully offline.

▶ **Play:** https://blueqit.github.io/drift-infinity/

**Made by @blueqit**

## Features
- **Infinite mixed world**: the road, terrain and five biomes (dense forest, mountain pass, desert dirt track, lakeside, meadows) change at irregular intervals. Everything comes from a world seed, so the same seed always builds the same road. Chunks behind you are freed from memory.
- **Weather**: six states (clear, cloudy, rain, storm with lightning, fog, snow). The road gets wet or snowy, and tyre grip changes with it.
- **Day and night**: dawn, day, sunset, night or a full cycle. The physical sky has a moon with phases, stars and clouds, plus water reflections.
- **Physics**: a 4-wheel rigid body running at 120–240 Hz, with tyre slip, suspension, load transfer, differentials (open/LSD/locked), ABS/TCS/ESC, a manual or automatic gearbox, clutch and handbrake drifting. Asphalt, gravel shoulder, dirt, wet roads and snow each have their own grip.
- **Car**: a new model with a full cockpit: dashboard and display, live mirror, rotating wheel, and wipers that actually clear the rain. It also has lights (off/low/high), indicators, hazards and a horn.
- **Modes**: Free Drive (best distance) and Drift (score, combos, multiplier, best score).
- **Audio**: procedural Web Audio for the engine, turbo and tyres, plus nature ambience (wind, birds, water, rain, thunder). Audio unlocks on the first tap on iOS.
- **UI**: Persian (RTL) and English with a blue theme. It includes the menu, pause, garage and tuning, full settings, photo mode and a minimap. All settings are saved.
- **Graphics quality**: four presets (Low, Medium, High, Ultra), picked automatically, with dynamic resolution.

## Controls
### Keyboard (desktop)
| Action | Key |
|---|---|
| Throttle / brake (hold brake = reverse) | W / S or ↑ / ↓ |
| Steer | A / D or ← / → |
| Handbrake | Space |
| Shift up / down | E / Q |
| Clutch | K |
| Camera (cockpit, chase, hood, orbit) | C |
| Reset car | R |
| Look back | B |
| Lights (off/low/high) | L |
| Left / right indicator | Z / X |
| Hazards | V |
| Wipers (auto/slow/fast/off) | J |
| Horn | H |
| Photo mode · Minimap | F · M |
| Pause | Esc / P |

Gamepads work too: RT throttle, LT brake, left stick steer, A handbrake, RB/LB shift, Y camera, R3 horn, Start pause.

### Phone and tablet (touch)
- **Steering**: the ◀ ▶ buttons at the bottom left. ◀ always steers left, in Persian too. You can switch to an on-screen wheel or tilt steering in Settings → Controls.
- **Pedals**: brake and gas at the bottom right. Pressing lower on a pedal pushes it harder. **HB** is the handbrake, and ▲▼ shift gears (manual gearbox).
- **Bottom icon bar**: lights, left indicator, hazards, right indicator, wipers and horn.
- **Top right**: photo, camera and pause.
- The game is made for landscape. Portrait shows a rotate prompt. The UI respects the iPhone notch and home-indicator safe areas.

## Install as an app (PWA) and play offline
- **iPhone/iPad (Safari)**: Share → *Add to Home Screen*.
- **Android (Chrome)**: menu ⋮ → *Install app* / *Add to Home screen*.
- **Desktop (Chrome/Edge)**: the install icon in the address bar, or the *Install app* button in the menu.

After the first load, the service worker caches every file. Once the menu footer says "Ready to play offline", the game runs fully without a connection.

## Development
Serve the folder with any static server (for example `python3 -m http.server`) and open it. After changing any file, run `node tools/build-sw.mjs` to regenerate `sw.js` with a new precache list and cache version.

Tests live in `tests/`:
- In Node: `physics.test.mjs`, `world.test.mjs` and `drive.test.mjs`.
- In Playwright: `smoke.mjs`, `e2e_drive.mjs` (long drive, memory, FPS), `e2e_offline.mjs`, `features.mjs` and `devices.mjs` (desktop and phone, fa and en; `run_devices.sh` runs the whole matrix). `shot.mjs` renders the release screenshots.

## Credits and licences
- Design and development: **@blueqit**
- [three.js](https://threejs.org) r188, MIT License.
- [Vazirmatn](https://github.com/rastikerdar/vazirmatn) by Saber Rastikerdar, SIL Open Font License 1.1 (see `fonts/OFL-Vazirmatn.txt`).
- Some presentation ideas were inspired by [fuji-drift](https://github.com/diffusionstudio/fuji-drift) by Diffusion Studio Inc. (MIT). No code or assets were copied.
- All models, textures and sounds are generated procedurally in code.
