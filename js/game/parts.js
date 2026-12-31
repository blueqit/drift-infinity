// Garage parts (v4): the catalogue of visual + mechanical upgrades per vehicle
// type, their labels (fa/en) and how each changes the physics parameters.
// A tune object carries `parts` ({slot: option}); missing slots are 'stock'.
// The geometry for each option lives in js/render/partsGeo.js.

// slot -> options per vehicle (first = stock). Only sensible combinations.
const ALL = (o) => ({ supercar: o, rally: o, muscle: o, suv: o, coupe: o, sedan: o, hatch: o, pickup: o, gt: o });
export const PART_SLOTS = {
  engine: {
    supercar: ['stock', 'v8', 'v12', 'flat6'],
    rally: ['stock', 'i5', 'v6'],
    muscle: ['stock', 'bigv8', 'i6'],
    suv: ['stock', 'v8', 'diesel'],
    coupe: ['stock', 'i4', 'v8', 'rotary'],
    sedan: ['stock', 'v8', 'i4'],
    hatch: ['stock', 'i5', 'i3'],
    pickup: ['stock', 'v6t', 'diesel'],
    gt: ['stock', 'v8', 'v6t'],
    truck: ['stock', 'v8d'],
  },
  turbo: { supercar: ['stock', 'none', 'big'], rally: ['stock', 'none', 'big'], muscle: ['stock', 'turbo', 'big'], suv: ['stock', 'none', 'big'], coupe: ['stock', 'none', 'big'], sedan: ['stock', 'none', 'big'], hatch: ['stock', 'none', 'big'], pickup: ['stock', 'turbo', 'big'], gt: ['stock', 'turbo', 'big'], truck: ['stock', 'big'] },
  spoiler: { ...ALL(['stock', 'none', 'lip', 'wing', 'gt']), truck: ['stock', 'none'] },
  hood: { ...ALL(['stock', 'vent', 'scoop']) },
  carbon: { ...ALL(['none', 'hood', 'full']) },
  body: { ...ALL(['stock', 'wide']) },
  front: { supercar: ['stock', 'splitter', 'race'], rally: ['stock', 'splitter', 'race'], muscle: ['stock', 'splitter', 'race'], suv: ['stock', 'bull'], coupe: ['stock', 'splitter', 'race'], sedan: ['stock', 'splitter', 'race'], hatch: ['stock', 'splitter', 'race'], pickup: ['stock', 'bull'], gt: ['stock', 'splitter', 'race'], truck: ['stock', 'bull'] },
  rear: { ...ALL(['stock', 'diffuser']) },
  roof: { supercar: ['stock', 'scoop'], rally: ['stock', 'none', 'rack'], muscle: ['stock', 'scoop', 'rack'], suv: ['stock', 'rack', 'lightbar'], coupe: ['stock', 'scoop'], sedan: ['stock', 'rack'], hatch: ['stock', 'scoop', 'rack'], pickup: ['stock', 'rack', 'lightbar'], gt: ['stock', 'scoop'], truck: ['stock', 'lightbar'] },
  rim: { ...ALL(['stock', 'five', 'mesh', 'split', 'dish', 'steel']), truck: ['stock', 'alloy'] },
  rimSize: { ...ALL(['stock', 'p1', 'p2', 'm1']) },
  tyre: { ...ALL(['stock', 'wide', 'extra']), truck: ['stock'] },
  finish: { ...ALL(['stock', 'gloss', 'metallic', 'matte', 'satin', 'pearl']), truck: ['stock', 'gloss', 'metallic', 'matte'] },
  // v6
  intake: { ...ALL(['stock', 'cold', 'pods']), truck: ['stock', 'cold'] },
  exhaust: { ...ALL(['stock', 'dual', 'quad', 'side', 'titanium']), truck: ['stock', 'twin'] },
  brakes: { ...ALL(['stock', 'sport', 'bbk']), truck: ['stock', 'sport'] },
  suspension: { ...ALL(['stock', 'sport', 'track', 'lifted']), truck: ['stock', 'lowered', 'lifted'] },
  tint: { ...ALL(['stock', 'light', 'dark', 'limo']), truck: ['stock', 'light', 'dark', 'limo'] },
  livery: { ...ALL(['stock', 'none', 'stripes', 'rally', 'twotone', 'side']), truck: ['stock', 'none', 'stripes', 'twotone', 'side'] },
};
export const SLOT_ORDER = ['engine', 'intake', 'turbo', 'exhaust', 'spoiler', 'hood', 'carbon', 'body', 'front', 'rear', 'roof', 'rim', 'rimSize', 'tyre', 'brakes', 'suspension', 'finish', 'tint', 'livery'];
// v6 garage: categories (what the camera frames) -> slots shown in that category
export const CATEGORIES = [
  { id: 'paint', slots: ['finish'], color: 'paint', cam: 'side3q' },
  { id: 'livery', slots: ['livery'], color: 'livColor', cam: 'side' },
  { id: 'wheels', slots: ['rim', 'rimSize'], cam: 'wheel' },
  { id: 'tyres', slots: ['tyre'], cam: 'wheel' },
  { id: 'brakes', slots: ['brakes'], color: 'caliper', cam: 'brake' },
  { id: 'suspension', slots: ['suspension'], cam: 'low' },
  { id: 'engine', slots: ['engine', 'intake'], cam: 'engine' },
  { id: 'turbo', slots: ['turbo'], cam: 'engine' },
  { id: 'exhaust', slots: ['exhaust'], cam: 'rear' },
  { id: 'aero', slots: ['spoiler', 'front', 'rear', 'body'], cam: 'rear3q' },
  { id: 'bodywork', slots: ['hood', 'carbon', 'roof'], cam: 'top' },
  { id: 'tint', slots: ['tint'], cam: 'glass' },
  { id: 'tuning', slots: [], cam: 'side3q', tune: true },
];
export const CALIPER_COLORS = ['#1f6bff', '#d8202a', '#f5c400', '#0d0e12', '#e8edf5', '#ff7a00', '#0e8a5f', '#8a3cff'];
export const LIVERY_COLORS = ['#f2f4f7', '#0d0e12', '#1f5fff', '#d8202a', '#f5c400', '#ff7a1a', '#0e8a5f', '#7f8790'];

export function slotsFor(id) { return SLOT_ORDER.filter((s) => PART_SLOTS[s][id] && PART_SLOTS[s][id].length > 1); }
export function optionsFor(slot, id) { return (PART_SLOTS[slot] && PART_SLOTS[slot][id]) || ['stock']; }
// sanitised parts for a vehicle (unknown slots/options dropped -> stock)
export function partsOf(tune) {
  const id = tune.vehicle || 'supercar', src = tune.parts || {}, out = {};
  for (const s of SLOT_ORDER) { const o = optionsFor(s, id); out[s] = o.includes(src[s]) ? src[s] : o[0]; }
  return out;
}

// labels
export const PART_LABELS = {
  en: {
    engine: 'Engine', turbo: 'Turbo', spoiler: 'Spoiler', hood: 'Bonnet', carbon: 'Carbon fibre', body: 'Body / fenders', front: 'Front bumper', rear: 'Rear bumper', roof: 'Roof', rim: 'Rims', rimSize: 'Rim size', tyre: 'Tyres', finish: 'Paint finish',
    stock: 'Stock', none: 'None', v8: 'V8', v12: 'V12', flat6: 'Flat-6', i5: 'Inline-5', v6: 'V6', bigv8: 'Big-block V8', i6: 'Inline-6', i4: 'Inline-4', i3: 'Inline-3', v6t: 'Twin-turbo V6', rotary: 'Twin rotor', diesel: 'Diesel I6', v8d: 'Diesel V8',
    turboOpt: 'Turbo', big: 'Big turbo', lip: 'Ducktail lip', wing: 'Wing', gt: 'GT wing', vent: 'Vented', scoop: 'Scoop', hoodC: 'Bonnet', full: 'Bonnet + roof + aero',
    wide: 'Wide body', splitter: 'Splitter', race: 'Race (splitter + canards)', bull: 'Bull bar', diffuser: 'Diffuser', rack: 'Roof rack', lightbar: 'Light bar',
    five: '5-spoke', mesh: 'Mesh', split: 'Split-spoke', dish: 'Deep dish', steel: 'Steel', alloy: 'Alloy', p1: '+1 inch', p2: '+2 inch', m1: '−1 inch', extra: 'Extra wide', wideT: 'Wide',
    gloss: 'Gloss', metallic: 'Metallic', matte: 'Matte', satin: 'Satin', pearl: 'Pearl',
    intake: 'Intake', exhaust: 'Exhaust', brakes: 'Brakes', suspension: 'Suspension', tint: 'Window tint', livery: 'Livery',
    cold: 'Cold-air box', pods: 'Pod filters', dual: 'Dual', quad: 'Quad', side: 'Side exit', titanium: 'Burnt titanium', twin: 'Twin stacks',
    sport: 'Sport', bbk: 'Big brake kit', track: 'Track (low)', lifted: 'Lifted', lowered: 'Lowered', light: 'Light', dark: 'Dark', limo: 'Limo',
    stripes: 'Racing stripes', rally: 'Rally bands', twotone: 'Two-tone', sideL: 'Side stripe',
    paint: 'Paint', wheels: 'Wheels', tyres: 'Tyres', engineC: 'Engine', aero: 'Aero', bodywork: 'Body', tuning: 'Tuning', caliper: 'Caliper colour', livColor: 'Livery colour', colour: 'Colour',
    partsTitle: 'Parts', perfTitle: 'Performance', power: 'Power', torque: 'Torque', weight: 'Weight', downforce: 'Downforce', grip: 'Grip', hp: 'hp', dragHint: 'Drag to rotate',
  },
  fa: {
    engine: 'موتور', turbo: 'توربو', spoiler: 'اسپویلر', hood: 'کاپوت', carbon: 'فیبر کربن', body: 'بدنه / گلگیر', front: 'سپر جلو', rear: 'سپر عقب', roof: 'سقف', rim: 'رینگ', rimSize: 'اندازهٔ رینگ', tyre: 'لاستیک', finish: 'پوشش رنگ',
    stock: 'کارخانه', none: 'هیچ', v8: 'V8', v12: 'V12', flat6: 'تخت ۶', i5: '۵ سیلندر خطی', v6: 'V6', bigv8: 'V8 بزرگ', i6: '۶ سیلندر خطی', i4: '۴ سیلندر خطی', i3: '۳ سیلندر خطی', v6t: 'V6 دوتوربو', rotary: 'روتاری دوروتور', diesel: 'دیزل ۶ سیلندر', v8d: 'دیزل V8',
    turboOpt: 'توربو', big: 'توربوی بزرگ', lip: 'لبهٔ اردکی', wing: 'بال', gt: 'بال GT', vent: 'دریچه‌دار', scoop: 'هواگیر', hoodC: 'کاپوت', full: 'کاپوت + سقف + آیرودینامیک',
    wide: 'بدنهٔ پهن', splitter: 'اسپلیتر', race: 'مسابقه‌ای (اسپلیتر + کانارد)', bull: 'گاوگیر', diffuser: 'دیفیوزر', rack: 'باربند', lightbar: 'نوار چراغ',
    five: '۵ پره', mesh: 'توری', split: 'پره دوشاخه', dish: 'گود', steel: 'فولادی', alloy: 'آلومینیومی', p1: '+۱ اینچ', p2: '+۲ اینچ', m1: '−۱ اینچ', extra: 'خیلی پهن', wideT: 'پهن',
    gloss: 'براق', metallic: 'متالیک', matte: 'مات', satin: 'ساتن', pearl: 'صدفی',
    intake: 'هواکش', exhaust: 'اگزوز', brakes: 'ترمز', suspension: 'جلوبندی و فنر', tint: 'دودی شیشه', livery: 'طرح بدنه',
    cold: 'هواکش سرد', pods: 'فیلتر قارچی', dual: 'دوقلو', quad: 'چهارقلو', side: 'خروجی بغل', titanium: 'تیتانیوم سوخته', twin: 'دودکش دوقلو',
    sport: 'اسپرت', bbk: 'ترمز بزرگ', track: 'پیست (خیلی کوتاه)', lifted: 'بلند', lowered: 'کوتاه', light: 'کم', dark: 'تیره', limo: 'لیموزینی',
    stripes: 'نوار مسابقه', rally: 'نوار رالی', twotone: 'دو رنگ', sideL: 'نوار بغل',
    paint: 'رنگ', wheels: 'رینگ', tyres: 'لاستیک', engineC: 'موتور', aero: 'آیرودینامیک', bodywork: 'بدنه', tuning: 'تنظیمات فنی', caliper: 'رنگ کالیپر', livColor: 'رنگ طرح', colour: 'رنگ',
    partsTitle: 'قطعات', perfTitle: 'عملکرد', power: 'قدرت', torque: 'گشتاور', weight: 'وزن', downforce: 'نیروی رو به پایین', grip: 'چسبندگی', hp: 'اسب بخار', dragHint: 'برای چرخاندن بکشید',
  },
};
// option label key: some option ids share a word with a slot label
export function optionLabel(lang, slot, opt) {
  const L = PART_LABELS[lang] || PART_LABELS.en;
  const key = slot === 'turbo' && opt === 'turbo' ? 'turboOpt' : slot === 'carbon' && opt === 'hood' ? 'hoodC' : slot === 'tyre' && opt === 'wide' ? 'wideT' : slot === 'livery' && opt === 'side' ? 'sideL' : opt;
  return L[key] ?? PART_LABELS.en[key] ?? opt;
}

// ---------------------------------------------------------------- physics
// engine character: torque scale over the rev range (low, high), redline
// shift, mass delta (kg), audio profile (cylinders, darkness, burble)
export const ENGINES = {
  supercar: { stock: { lo: 1, hi: 1, red: 0, kg: 0, cyl: 10, lp: 1.1, burble: 0.8 }, v8: { lo: 1.12, hi: 0.96, red: -500, kg: 10, cyl: 8, lp: 0.85, burble: 1.6 }, v12: { lo: 1.02, hi: 1.12, red: 500, kg: 45, cyl: 12, lp: 1.25, burble: 0.6 }, flat6: { lo: 0.86, hi: 0.95, red: 700, kg: -35, cyl: 6, lp: 1.2, burble: 1.0 } },
  rally: { stock: { lo: 1, hi: 1, red: 0, kg: 0, cyl: 4, lp: 1.0, burble: 0.9 }, i5: { lo: 1.1, hi: 1.04, red: -200, kg: 18, cyl: 5, lp: 0.95, burble: 1.3 }, v6: { lo: 1.12, hi: 1.14, red: -300, kg: 40, cyl: 6, lp: 0.9, burble: 1.1 } },
  muscle: { stock: { lo: 1, hi: 1, red: 0, kg: 0, cyl: 8, lp: 0.7, burble: 2.0 }, bigv8: { lo: 1.18, hi: 1.08, red: -300, kg: 45, cyl: 8, lp: 0.6, burble: 2.6 }, i6: { lo: 0.88, hi: 0.94, red: 500, kg: -40, cyl: 6, lp: 0.95, burble: 1.0 } },
  suv: { stock: { lo: 1, hi: 1, red: 0, kg: 0, cyl: 6, lp: 0.8, burble: 1.0 }, v8: { lo: 1.14, hi: 1.12, red: 0, kg: 45, cyl: 8, lp: 0.7, burble: 1.8 }, diesel: { lo: 1.28, hi: 0.82, red: -1300, kg: 60, cyl: 6, lp: 0.5, burble: 1.4, pops: false } },
  coupe: { stock: { lo: 1, hi: 1, red: 0, kg: 0, cyl: 6, lp: 1.0, burble: 1.0 }, i4: { lo: 0.9, hi: 1.02, red: 300, kg: -25, cyl: 4, lp: 1.1, burble: 1.2 }, v8: { lo: 1.2, hi: 1.06, red: -600, kg: 40, cyl: 8, lp: 0.75, burble: 2.0 }, rotary: { lo: 0.8, hi: 1.12, red: 1300, kg: -35, cyl: 3, lp: 1.3, burble: 1.6 } },
  sedan: { stock: { lo: 1, hi: 1, red: 0, kg: 0, cyl: 6, lp: 0.95, burble: 1.0 }, v8: { lo: 1.1, hi: 1.12, red: 300, kg: 45, cyl: 8, lp: 0.75, burble: 1.8 }, i4: { lo: 0.78, hi: 0.8, red: 0, kg: -40, cyl: 4, lp: 1.05, burble: 0.9 } },
  hatch: { stock: { lo: 1, hi: 1, red: 0, kg: 0, cyl: 4, lp: 1.05, burble: 1.0 }, i5: { lo: 1.1, hi: 1.08, red: -100, kg: 22, cyl: 5, lp: 0.95, burble: 1.4 }, i3: { lo: 0.86, hi: 0.84, red: 300, kg: -20, cyl: 3, lp: 1.1, burble: 1.2 } },
  pickup: { stock: { lo: 1, hi: 1, red: 0, kg: 0, cyl: 8, lp: 0.7, burble: 1.9 }, v6t: { lo: 1.02, hi: 0.92, red: 0, kg: -40, cyl: 6, lp: 0.85, burble: 1.0 }, diesel: { lo: 1.3, hi: 0.8, red: -1400, kg: 110, cyl: 6, lp: 0.5, burble: 1.4, pops: false } },
  gt: { stock: { lo: 1, hi: 1, red: 0, kg: 0, cyl: 12, lp: 1.2, burble: 0.7 }, v8: { lo: 1.1, hi: 0.92, red: -900, kg: -35, cyl: 8, lp: 0.85, burble: 1.7 }, v6t: { lo: 1.05, hi: 0.86, red: -1000, kg: -50, cyl: 6, lp: 0.95, burble: 1.0 } },
  truck: { stock: { lo: 1, hi: 1, red: 0, kg: 0, cyl: 6, lp: 0.45, burble: 1.6, pops: false }, v8d: { lo: 1.15, hi: 1.12, red: 100, kg: 220, cyl: 8, lp: 0.5, burble: 2.0, pops: false } },
};
// turbo: torque scale at full boost (m) and the share of torque that needs boost (g)
function turboSpec(stockTurbo, opt) {
  if (stockTurbo) return opt === 'none' ? { on: false, m: 0.82, g: 0, lag: 1 } : opt === 'big' ? { on: true, m: 1.2, g: 0.4, lag: 1.35, level: 2 } : { on: true, m: 1, g: 0.26, lag: 1, level: 1 };
  // added to a naturally aspirated engine: boost only adds torque on top of the NA curve
  return opt === 'turbo' ? { on: true, m: 1, g: 0, add: 0.2, lag: 1, level: 1 } : opt === 'big' ? { on: true, m: 1, g: 0, add: 0.36, lag: 1.35, level: 2 } : { on: false, m: 1, g: 0, lag: 1 };
}

// apply parts to a params object made by buildParams (mutates + returns it)
export function applyParts(p, parts, B) {
  const id = p.vehicle;
  const E = (ENGINES[id] || {})[parts.engine] || { lo: 1, hi: 1, red: 0, kg: 0 };
  const T = turboSpec(!!B.turbo, parts.turbo);
  // torque curve: low/high scale blended over the rev range, x stretched to the new redline
  const red0 = B.redline, red = red0 + E.red, sx = red / red0;
  p.torqueCurve = B.torqueCurve.map(([r, tq]) => { const k = Math.min(1, r / red0); return [r * sx, tq * (E.lo + (E.hi - E.lo) * k) * T.m]; });
  p.redline = red; p.limiter = B.limiter + E.red;
  p.turbo = T.on; p.turboGain = T.g; p.turboAdd = T.add || 0; p.turboLag = T.lag; p.turboLevel = T.on ? (T.level || 1) : 0;
  p.engineProfile = E;
  let kg = E.kg + (T.on && !B.turbo ? 14 : 0) + (!T.on && B.turbo ? -12 : 0) + (T.level === 2 ? 6 : 0);
  // aero
  let cl = 0, cd = 0, front = 0;
  const sp = parts.spoiler;
  if (sp === 'none') { cl -= B.clA * 0.35; cd -= 0.02; }
  if (sp === 'lip') { cl += 0.06; cd += 0.01; }
  if (sp === 'wing') { cl += 0.16; cd += 0.04; kg += 6; front -= 0.04; }
  if (sp === 'gt') { cl += 0.32; cd += 0.08; kg += 9; front -= 0.08; }
  if (parts.front === 'splitter') { cl += 0.05; cd += 0.01; front += 0.04; kg += 3; }
  if (parts.front === 'race') { cl += 0.1; cd += 0.025; front += 0.07; kg += 5; }
  if (parts.front === 'bull') { cd += 0.04; kg += id === 'truck' ? 60 : 28; }
  if (parts.rear === 'diffuser') { cl += 0.06; front -= 0.02; kg += 3; }
  if (parts.roof === 'rack') { cd += 0.08; kg += 18; }
  if (parts.roof === 'lightbar') { cd += 0.03; kg += 7; }
  if (parts.roof === 'scoop') { cd += 0.01; kg += 2; }
  if (parts.roof === 'none' && id === 'rally') { cd -= 0.01; kg -= 2; }
  if (parts.hood === 'scoop') { cd += 0.015; }
  // v6: intake / exhaust (a few % torque, sound), brakes (force, unsprung kg), suspension (ride height, springs)
  const ik = parts.intake === 'cold' ? 1.025 : parts.intake === 'pods' ? 1.035 : 1;
  const xk = { dual: 1.015, quad: 1.025, side: 1.03, titanium: 1.035, twin: 1.02 }[parts.exhaust] || 1;
  p.torqueCurve = p.torqueCurve.map(([r, tq]) => [r, tq * ik * xk]);
  kg += parts.exhaust === 'titanium' ? -9 : parts.exhaust === 'quad' ? 4 : 0;
  const bk = parts.brakes === 'sport' ? 1.12 : parts.brakes === 'bbk' ? 1.25 : 1;
  if (p.brakeTorque) p.brakeTorque *= bk;
  p.brakeScale = bk;
  kg += parts.brakes === 'bbk' ? 8 : 0;
  const susp = { sport: [-0.025, 1.15, 1.1], track: [-0.045, 1.32, 1.22], lifted: [0.045, 0.88, 0.92], lowered: [-0.03, 1.12, 1.08] }[parts.suspension];
  p.rideDrop = 0;
  if (susp) {
    p.restLength = Math.max(0.12, p.restLength + susp[0]);
    p.springK = p.springK.map((v) => v * susp[1]);
    p.damperBump *= susp[2]; p.damperRebound *= susp[2];
    p.rideDrop = susp[0];
  }
  if (parts.carbon === 'hood') kg -= 9;
  if (parts.carbon === 'full') kg -= 26;
  p.clA = Math.max(0, B.clA + cl); p.cdA = B.cdA + cd;
  p.aeroFrontShare = Math.min(0.7, Math.max(0.25, B.aeroFrontShare + front));
  // wide body: wider track (+6 cm), a little more mass
  if (parts.body === 'wide') { p.track = B.track + 0.06; kg += 12; for (const m of p.mounts) m[0] = Math.sign(m[0]) * p.track / 2; }
  // tyres + rims: wider = more grip, lower profile = sharper response, bigger rims = heavier wheels
  const tw = parts.tyre === 'wide' ? 1 : parts.tyre === 'extra' ? 2 : 0;
  const inch = parts.rimSize === 'p1' ? 1 : parts.rimSize === 'p2' ? 2 : parts.rimSize === 'm1' ? -1 : 0;
  p.tire.mu = B.mu * (1 + 0.035 * tw);
  p.tire.By *= 1 + 0.035 * inch + 0.02 * tw;
  p.wheelInertia = B.wheelInertia * (1 + 0.05 * inch + 0.05 * tw) * (parts.rim === 'steel' ? 1.12 : parts.rim === 'mesh' || parts.rim === 'split' ? 0.95 : 1);
  kg += tw * 6 + inch * 5 + (parts.rim === 'steel' ? 10 : 0);
  // carbon lowers the CG a touch, a roof rack raises it
  p.cgHeight = B.cgHeight - (parts.carbon === 'full' ? 0.01 : 0) + (parts.roof === 'rack' ? 0.01 : 0) + (p.rideDrop || 0) * 0.9;
  // mass + inertia scale
  const m0 = p.mass, m1 = Math.max(m0 * 0.85, m0 + kg);
  p.mass = m1;
  p.inertia = p.inertia.map((v) => v * m1 / m0);
  p.partsKg = kg;
  return p;
}

// headline numbers for the garage (peak power in hp, peak torque Nm, mass kg)
export function perfSummary(p) {
  let tq = 0, kw = 0;
  const full = 1 + (p.turboAdd || 0); // curve is at full boost (+ an added turbo)
  for (const [r, t] of p.torqueCurve) { tq = Math.max(tq, t * full); kw = Math.max(kw, (t * full * r * 2 * Math.PI) / 60 / 1000); }
  // sample between points too
  const c = p.torqueCurve;
  for (let i = 0; i < c.length - 1; i++) for (let k = 1; k < 8; k++) { const f = k / 8, r = c[i][0] + (c[i + 1][0] - c[i][0]) * f, t = c[i][1] + (c[i + 1][1] - c[i][1]) * f; if (r <= p.limiter) kw = Math.max(kw, (t * full * r * 2 * Math.PI) / 60 / 1000); }
  return { hp: kw * 1.341 * (p.power || 1), torque: tq * (p.power || 1), mass: p.mass, downforce: p.clA, grip: p.tire.mu };
}
