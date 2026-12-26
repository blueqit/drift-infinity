// Infinity Drift app icon as SVG (rendered to PNGs by tools/make_icons.mjs).
// A blue sports car drifting through a curved road bend: tyre smoke, skid marks,
// road edge lines and centre dashes on a deep blue background. No symbols/logos.
// opts.safe: content scale (maskable icons keep everything inside the 80% safe circle)
export function iconSVG({ safe = 1, round = false } = {}) {
  const S = 1024, c = S / 2;
  // road centreline: a circular right-hand bend (centre lower-right), travelling clockwise on screen
  const RR = 760, AC = (232 * Math.PI) / 180, RC = [c - 10 - RR * Math.cos(AC), c - 30 - RR * Math.sin(AC)], A0 = (165 * Math.PI) / 180, A1 = (315 * Math.PI) / 180;
  const ang = (t) => A0 + (A1 - A0) * t;
  const bez = (t) => [RC[0] + RR * Math.cos(ang(t)), RC[1] + RR * Math.sin(ang(t))];
  const tan = (t) => [-Math.sin(ang(t)), Math.cos(ang(t))];
  // off(t, o): o > 0 = towards the outside of the bend
  const off = (t, o) => { const a = ang(t); return [RC[0] + (RR + o) * Math.cos(a), RC[1] + (RR + o) * Math.sin(a)]; };
  const pathOff = (o, t0 = 0, t1 = 1, n = 120) => { const p = []; for (let i = 0; i <= n; i++) p.push(off(t0 + ((t1 - t0) * i) / n, o)); return 'M' + p.map((q) => q.map((v) => v.toFixed(1)).join(',')).join('L'); };
  const ROAD = 300; // road width px
  // car at the apex of the bend (icon centre), sliding wide, nose turned into the bend
  const tCar = (Math.atan2(c - RC[1], c - RC[0]) + 2 * Math.PI - A0) / (A1 - A0);
  const [cx0, cy0] = off(tCar, 25), [tx, ty] = tan(tCar), a0 = ang(tCar);
  const drift = (32 * Math.PI) / 180; // heading rotated towards the bend centre
  const hx = Math.cos(drift) * tx - Math.sin(drift) * Math.cos(a0), hy = Math.cos(drift) * ty - Math.sin(drift) * Math.sin(a0);
  const rot = (Math.atan2(hx, -hy) * 180) / Math.PI; // car art points up (-y)
  const K = 0.74; // car scale
  const loc = (lx, ly) => { const r = (rot * Math.PI) / 180; return [cx0 + K * (lx * Math.cos(r) - ly * Math.sin(r)), cy0 + K * (lx * Math.sin(r) + ly * Math.cos(r))]; };
  // skid marks: from each rear tyre back along the bend, fading out
  let skids = '';
  for (const wx of [-95, 95]) {
    const [rx, ry] = loc(wx, 112);
    const o = Math.hypot(rx - RC[0], ry - RC[1]) - RR, ta = (Math.atan2(ry - RC[1], rx - RC[0]) + 2 * Math.PI - A0) / (A1 - A0);
    let prev = [rx, ry];
    for (let i = 1; i <= 40; i++) {
      const q = off(ta - i * 0.009, o - i * 2.2);
      skids += `<path d="M${prev[0].toFixed(1)},${prev[1].toFixed(1)}L${q[0].toFixed(1)},${q[1].toFixed(1)}" stroke="#03050a" stroke-width="22" stroke-linecap="butt" opacity="${(0.85 * (1 - i / 41)).toFixed(2)}"/>`;
      prev = q;
    }
  }
  // smoke: dense at the rear tyres, billowing back and out along the road
  let puffs = '', near = '';
  const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  for (const wx of [-100, 100]) for (let k = 0; k < 5; k++) { const [x, y] = loc(wx + (rnd() - 0.5) * 30, 120 + k * 26); near += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(26 + k * 8).toFixed(1)}" fill="url(#smoke)" opacity="0.8"/>`; }
  for (let k = 0; k < 26; k++) {
    const f = k / 25, t = tCar - 0.04 - f * 0.3, [px, py] = off(t, 70 + f * 70 + (rnd() - 0.5) * 120);
    const r = 40 + f * 85 + rnd() * 24, oy = -f * 50;
    const o = (0.92 - f * 0.6) * (0.75 + rnd() * 0.25);
    puffs += `<circle cx="${px.toFixed(1)}" cy="${(py + oy).toFixed(1)}" r="${r.toFixed(1)}" fill="url(#smoke)" opacity="${o.toFixed(2)}"/>`;
  }
  // speed streaks in the background
  let streaks = '';
  for (let k = 0; k < 9; k++) { const y = 80 + k * 105 + (rnd() - 0.5) * 40, x = (rnd() * 0.6) * S, l = 140 + rnd() * 220; streaks += `<path d="M${x.toFixed(0)},${y.toFixed(0)} l${l.toFixed(0)},${(-l * 0.18).toFixed(0)}" stroke="#4f95ff" stroke-width="${(3 + rnd() * 4).toFixed(1)}" opacity="${(0.12 + rnd() * 0.16).toFixed(2)}" stroke-linecap="round"/>`; }
  const car = `
  <g transform="translate(${cx0.toFixed(1)} ${cy0.toFixed(1)}) rotate(${rot.toFixed(1)}) scale(${K})">
    <ellipse cx="0" cy="8" rx="128" ry="210" fill="#000" opacity="0.55" filter="url(#soft)"/>
    <rect x="-114" y="-150" width="40" height="78" rx="12" fill="#0b0e14" transform="rotate(-14 -94 -111)"/><rect x="74" y="-150" width="40" height="78" rx="12" fill="#0b0e14" transform="rotate(-14 94 -111)"/>
    <rect x="-118" y="70" width="46" height="86" rx="12" fill="#0b0e14"/><rect x="72" y="70" width="46" height="86" rx="12" fill="#0b0e14"/>
    <path d="M-62,-196 C-30,-214 30,-214 62,-196 L92,-130 C100,-100 98,-60 92,-30 L96,60 C104,90 108,150 100,176 C92,198 60,204 0,204 C-60,204 -92,198 -100,176 C-108,150 -104,90 -96,60 L-92,-30 C-98,-60 -100,-100 -92,-130 Z" fill="url(#paint)" stroke="#06205a" stroke-width="6"/>
    <path d="M-16,-200 L16,-200 L20,-70 L-20,-70 Z" fill="#ffffff" opacity="0.9"/>
    <path d="M-70,-66 C-40,-84 40,-84 70,-66 L64,-14 C30,-22 -30,-22 -64,-14 Z" fill="url(#glass)"/>
    <path d="M-64,-12 C-30,-20 30,-20 64,-12 L62,62 C30,56 -30,56 -62,62 Z" fill="#1757d6"/>
    <path d="M-60,66 C-30,60 30,60 60,66 L56,104 C30,98 -30,98 -56,104 Z" fill="url(#glass)" opacity="0.9"/>
    <path d="M-16,-12 L16,-12 L14,60 L-14,60 Z" fill="#ffffff" opacity="0.9"/>
    <rect x="-108" y="166" width="216" height="26" rx="8" fill="#0a1d47"/>
    <rect x="-16" y="186" width="32" height="10" fill="#ffffff" opacity="0.85"/>
    <path d="M-60,-196 L-30,-206 L-26,-192 L-58,-184 Z" fill="#eaf6ff"/><path d="M60,-196 L30,-206 L26,-192 L58,-184 Z" fill="#eaf6ff"/>
    <rect x="-92" y="196" width="56" height="8" rx="4" fill="#ff3348"/><rect x="36" y="196" width="56" height="8" rx="4" fill="#ff3348"/>
    <path d="M-80,-120 C-86,-60 -84,20 -80,120" stroke="#cfe6ff" stroke-width="8" fill="none" opacity="0.6" stroke-linecap="round"/>
  </g>`;
  const k = safe;
  const road = pathOff(0, 0, 1, 160);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
  <defs>
    <radialGradient id="bg" cx="55%" cy="40%" r="80%"><stop offset="0" stop-color="#2a66d9"/><stop offset="0.5" stop-color="#0f2c6a"/><stop offset="1" stop-color="#040916"/></radialGradient>
    <radialGradient id="inner" cx="${((RC[0] - (RR - ROAD / 2)) / S).toFixed(3)}" cy="0.5" r="1"><stop offset="0" stop-color="#0a1a3e"/><stop offset="1" stop-color="#081430"/></radialGradient>
    <radialGradient id="smoke"><stop offset="0" stop-color="#f2f7ff" stop-opacity="0.95"/><stop offset="0.6" stop-color="#bccde8" stop-opacity="0.55"/><stop offset="1" stop-color="#8fa6c8" stop-opacity="0"/></radialGradient>
    <linearGradient id="paint" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1b5fe6"/><stop offset="0.45" stop-color="#47a0ff"/><stop offset="1" stop-color="#0f40a8"/></linearGradient>
    <linearGradient id="glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#a9d8ff"/><stop offset="1" stop-color="#0b1c3c"/></linearGradient>
    <linearGradient id="asphalt" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#151f36"/><stop offset="0.5" stop-color="#24314f"/><stop offset="1" stop-color="#18223a"/></linearGradient>
    <linearGradient id="skidFade" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#000"/><stop offset="0.35" stop-color="#fff"/></linearGradient>
    <mask id="fadeSkid"><rect width="${S}" height="${S}" fill="url(#skidFade)"/></mask>
    <filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="14"/></filter>
    <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="14"/></filter>
    <filter id="blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="9"/></filter>
  </defs>
  <rect width="${S}" height="${S}" ${round ? 'rx="224"' : ''} fill="url(#bg)"/>
  ${round ? '' : streaks}
  <g transform="translate(${c} ${c}) scale(${k}) translate(${-c} ${-c})">
    <path d="${road}" fill="none" stroke="#2f7bff" stroke-width="${ROAD + 40}" opacity="0.35" filter="url(#glow)"/>
    <circle cx="${RC[0].toFixed(1)}" cy="${RC[1].toFixed(1)}" r="${(RR - ROAD / 2).toFixed(1)}" fill="url(#inner)"/>
    <path d="${road}" fill="none" stroke="url(#asphalt)" stroke-width="${ROAD}"/>
    <path d="${pathOff(-ROAD / 2 - 14, 0.25, 0.75)}" fill="none" stroke="#ffffff" stroke-width="26"/>
    <path d="${pathOff(-ROAD / 2 - 14, 0.25, 0.75)}" fill="none" stroke="#1f6fff" stroke-width="26" stroke-dasharray="34 34"/>
    <path d="${pathOff(ROAD / 2 - 16)}" fill="none" stroke="#e8f3ff" stroke-width="10" opacity="0.9"/>
    <path d="${pathOff(-ROAD / 2 + 16)}" fill="none" stroke="#e8f3ff" stroke-width="10" opacity="0.9"/>
    <path d="${pathOff(ROAD / 2 + 4)}" fill="none" stroke="#5aa8ff" stroke-width="8"/>
    <path d="${pathOff(-ROAD / 2 - 4)}" fill="none" stroke="#5aa8ff" stroke-width="8"/>
    <path d="${road}" fill="none" stroke="#9fc9ff" stroke-width="10" stroke-dasharray="46 40" opacity="0.55"/>
    <g filter="url(#blur)" opacity="0.85">${puffs}</g>
    ${skids}
    <g filter="url(#blur)">${near}</g>
    ${car}
  </g>
</svg>`;
}
