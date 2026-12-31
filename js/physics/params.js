// Vehicle parameters and tuning. Five fictional vehicles (no real brands):
// supercar (main), truck, rally, muscle, suv. A tune object carries its
// vehicle id; DEFAULT_TUNE is the supercar.
import { applyParts, partsOf } from '../game/parts.js';
export const DEFAULT_TUNE = {
  vehicle: 'supercar',
  power: 1.0, // engine torque multiplier
  drivetrain: 'RWD', // RWD | AWD | FWD
  diff: 'LSD', // OPEN | LSD | LOCKED
  lsdLock: 0.45,
  gripFront: 1.0,
  gripRear: 1.06,
  pressureFront: 2.2, // bar
  pressureRear: 2.1,
  camberFront: -2.5, // degrees
  camberRear: -1.0,
  springFront: 1.0, // stiffness multipliers
  springRear: 1.0,
  damper: 1.0,
  arbFront: 1.0,
  arbRear: 0.8,
  brakeBias: 0.62, // front share
  brakeForce: 1.0,
  steerLock: 42, // degrees
  finalDrive: 3.9,
  gear1: 3.36, gear2: 2.21, gear3: 1.6, gear4: 1.24, gear5: 1.02, gear6: 0.84,
  paint: '#1846d6',
  parts: {}, // v4 garage parts {slot: option}; missing = stock
};
export const VEHICLE_IDS = ['supercar', 'truck', 'rally', 'muscle', 'suv', 'coupe', 'sedan', 'hatch', 'pickup', 'gt'];

// per-vehicle defaults (merged over DEFAULT_TUNE)
const TUNE_OVR = {
  supercar: {},
  truck: { drivetrain: 'RWD', diff: 'LSD', lsdLock: 0.35, gripFront: 1.0, gripRear: 1.0, pressureFront: 2.2, pressureRear: 2.2, camberFront: -0.5, camberRear: 0, arbRear: 1.0, brakeBias: 0.55, steerLock: 40, finalDrive: 4.1,
    gear1: 6.2, gear2: 3.9, gear3: 2.6, gear4: 1.8, gear5: 1.32, gear6: 1.0, paint: '#c8d2e0' },
  rally: { drivetrain: 'AWD', diff: 'LSD', lsdLock: 0.55, gripFront: 1.0, gripRear: 1.0, camberFront: -2.0, camberRear: -1.5, springFront: 0.9, springRear: 0.9, arbRear: 0.9, brakeBias: 0.6, steerLock: 46, finalDrive: 4.4,
    gear1: 3.2, gear2: 2.25, gear3: 1.72, gear4: 1.38, gear5: 1.13, gear6: 0.95, paint: '#f2f4f7' },
  muscle: { drivetrain: 'RWD', diff: 'LSD', lsdLock: 0.5, gripFront: 0.97, gripRear: 0.98, camberFront: -1.5, camberRear: 0, springFront: 0.85, springRear: 0.85, damper: 0.9, arbRear: 0.7, brakeBias: 0.6, steerLock: 40, finalDrive: 3.55,
    gear1: 2.97, gear2: 2.07, gear3: 1.43, gear4: 1.0, gear5: 0.84, gear6: 0.62, paint: '#b3121f' },
  suv: { drivetrain: 'AWD', diff: 'LSD', lsdLock: 0.4, gripFront: 0.97, gripRear: 0.97, camberFront: -0.8, camberRear: -0.5, springFront: 0.9, springRear: 0.9, arbRear: 1.0, brakeBias: 0.6, steerLock: 38, finalDrive: 3.9,
    gear1: 4.0, gear2: 2.5, gear3: 1.65, gear4: 1.25, gear5: 1.0, gear6: 0.8, paint: '#2f4a3a' },
  // v6.3: compact drift coupe - eager turbo six, lots of lock, rear-biased grip
  coupe: { drivetrain: 'RWD', diff: 'LSD', lsdLock: 0.6, gripFront: 1.02, gripRear: 0.98, camberFront: -3.0, camberRear: -1.0, springFront: 1.05, springRear: 0.95, arbFront: 1.1, arbRear: 0.75, brakeBias: 0.64, steerLock: 52, finalDrive: 4.1,
    gear1: 3.6, gear2: 2.2, gear3: 1.55, gear4: 1.2, gear5: 1.0, gear6: 0.82, paint: '#f2f4f7' },
  // v6.3: four-door sports saloon - twin-turbo six, planted, long wheelbase
  sedan: { drivetrain: 'RWD', diff: 'LSD', lsdLock: 0.42, gripFront: 1.0, gripRear: 1.04, camberFront: -1.8, camberRear: -1.2, springFront: 1.0, springRear: 1.0, arbRear: 0.85, brakeBias: 0.6, steerLock: 40, finalDrive: 3.46,
    gear1: 4.1, gear2: 2.6, gear3: 1.8, gear4: 1.35, gear5: 1.0, gear6: 0.79, paint: '#1d2b45' },
  // v6.3: front-drive hot hatch - short, light, a front LSD that pulls it out of corners
  hatch: { drivetrain: 'FWD', diff: 'LSD', lsdLock: 0.35, gripFront: 1.04, gripRear: 0.98, camberFront: -1.5, camberRear: -1.0, springFront: 1.0, springRear: 1.1, arbFront: 0.9, arbRear: 1.25, brakeBias: 0.66, steerLock: 42, finalDrive: 3.9,
    gear1: 3.5, gear2: 2.1, gear3: 1.5, gear4: 1.17, gear5: 0.95, gear6: 0.79, paint: '#d8202a' },
  // v6.3: full-size 4x4 pickup - big V8, long travel, heavy but willing
  pickup: { drivetrain: 'AWD', diff: 'LSD', lsdLock: 0.45, gripFront: 0.97, gripRear: 0.97, pressureFront: 2.4, pressureRear: 2.4, camberFront: -0.5, camberRear: 0, springFront: 0.9, springRear: 0.9, arbRear: 1.0, brakeBias: 0.6, steerLock: 38, finalDrive: 3.73,
    gear1: 4.2, gear2: 2.6, gear3: 1.7, gear4: 1.25, gear5: 1.0, gear6: 0.78, paint: '#3b4048' },
  // v6.3: front-engine grand tourer - naturally aspirated V12, long legs, stable at speed
  gt: { drivetrain: 'RWD', diff: 'LSD', lsdLock: 0.45, gripFront: 1.02, gripRear: 1.06, camberFront: -2.2, camberRear: -1.4, springFront: 1.0, springRear: 1.0, arbRear: 0.85, brakeBias: 0.6, steerLock: 40, finalDrive: 3.6,
    gear1: 3.3, gear2: 2.2, gear3: 1.6, gear4: 1.24, gear5: 1.0, gear6: 0.8, paint: '#0e5a3f' },
};
export function defaultTune(id = 'supercar') { return { ...DEFAULT_TUNE, ...(TUNE_OVR[id] || {}), parts: {}, vehicle: TUNE_OVR[id] ? id : 'supercar' }; }

export const TUNE_RANGES = {
  power: [0.5, 1.6, 0.05],
  lsdLock: [0, 1, 0.05],
  gripFront: [0.7, 1.3, 0.01],
  gripRear: [0.7, 1.3, 0.01],
  pressureFront: [1.6, 2.8, 0.05],
  pressureRear: [1.6, 2.8, 0.05],
  camberFront: [-6, 1, 0.25],
  camberRear: [-4, 1, 0.25],
  springFront: [0.6, 1.8, 0.05],
  springRear: [0.6, 1.8, 0.05],
  damper: [0.6, 1.6, 0.05],
  arbFront: [0, 2, 0.05],
  arbRear: [0, 2, 0.05],
  brakeBias: [0.45, 0.8, 0.01],
  brakeForce: [0.6, 1.4, 0.05],
  steerLock: [30, 60, 1],
  finalDrive: [2.8, 5.0, 0.05],
  gear1: [2.5, 4.2, 0.01], gear2: [1.6, 2.8, 0.01], gear3: [1.2, 2.0, 0.01],
  gear4: [0.95, 1.6, 0.01], gear5: [0.8, 1.3, 0.01], gear6: [0.6, 1.1, 0.01],
};

// Engine torque curve of the supercar (rpm, Nm at full boost)
export const TORQUE_CURVE = [
  [0, 200], [1000, 270], [2000, 360], [3000, 425], [4000, 470], [5000, 478],
  [6000, 458], [7000, 408], [7600, 372], [8200, 300],
];

// Chassis / engine base per vehicle. Static wheel loads, ride heights and
// the visual models (js/render/vehicles.js) are derived from these numbers,
// so a wheel is always drawn where the physics puts it.
//   len/width/height: body size (m); mountY: suspension mount above the CG;
//   gripLoose: grip multiplier off asphalt (gravel, dirt, grass, sand);
//   gripSnow: multiplier at full snow cover.
export const VEHICLE_BASE = {
  supercar: {
    mass: 1340, inertia: [2350, 2550, 620], wheelbase: 2.6, track: 1.56, cgToFront: 1.27, cgHeight: 0.48,
    wheelRadius: 0.335, wheelInertia: 1.25, restLength: 0.34, maxTravel: 0.22, mountY: 0.1,
    springK: [46000, 42000], damperBump: 3200, damperRebound: 4600, arb: [26000, 26000],
    mu: 1.08, Fz0: 3400, cdA: 0.74, clA: 0.32, aeroFrontShare: 0.45,
    torqueCurve: TORQUE_CURVE, idleRpm: 900, redline: 7800, limiter: 8000, engineInertia: 0.22, engineBrake: 0.032, turbo: true, clutchMaxTorque: 720,
    reverseRatio: 3.3, brakeTorque: 9000, handbrakeTorque: 3200, ackermann: 0.12, gripLoose: 1.0, gripSnow: 1.0,
    size: { len: 4.48, width: 1.98, height: 1.12, ground: -0.5 },
  },
  truck: {
    mass: 7800, inertia: [30000, 32000, 9500], wheelbase: 3.9, track: 2.04, cgToFront: 1.75, cgHeight: 1.1,
    wheelRadius: 0.52, wheelInertia: 18, restLength: 0.42, maxTravel: 0.2, mountY: -0.26,
    springK: [205000, 170000], arb: [110000, 95000],
    mu: 0.95, Fz0: 19000, cdA: 5.0, clA: 0, aeroFrontShare: 0.5,
    torqueCurve: [[0, 800], [800, 1500], [1100, 2050], [1400, 2150], [1700, 2000], [2000, 1750], [2300, 1430], [2600, 1000]],
    idleRpm: 600, redline: 2300, limiter: 2450, engineInertia: 2.6, engineBrake: 0.5, turbo: true, clutchMaxTorque: 3600,
    reverseRatio: 6.0, brakeTorque: 34000, handbrakeTorque: 9000, ackermann: 0.1, gripLoose: 1.02, gripSnow: 1.05,
    size: { len: 6.3, width: 2.5, height: 3.05, ground: -1.1 },
  },
  rally: {
    mass: 1230, inertia: [1850, 2000, 560], wheelbase: 2.5, track: 1.52, cgToFront: 1.05, cgHeight: 0.47,
    wheelRadius: 0.32, wheelInertia: 1.1, restLength: 0.36, maxTravel: 0.26, mountY: 0.12,
    springK: [38000, 34000], arb: [20000, 18000],
    mu: 1.02, Fz0: 3000, cdA: 0.78, clA: 0.15, aeroFrontShare: 0.5,
    torqueCurve: [[0, 180], [1500, 260], [2500, 380], [3500, 420], [4500, 425], [5500, 400], [6500, 350], [7200, 300], [7800, 240]],
    idleRpm: 1000, redline: 7200, limiter: 7500, engineInertia: 0.18, engineBrake: 0.03, turbo: true, clutchMaxTorque: 650,
    reverseRatio: 3.2, brakeTorque: 8200, handbrakeTorque: 3600, ackermann: 0.14, gripLoose: 1.24, gripSnow: 1.22,
    size: { len: 4.05, width: 1.82, height: 1.42, ground: -0.47 },
  },
  muscle: {
    mass: 1650, inertia: [2900, 3150, 700], wheelbase: 2.8, track: 1.6, cgToFront: 1.29, cgHeight: 0.52,
    wheelRadius: 0.34, wheelInertia: 1.4, restLength: 0.36, maxTravel: 0.22, mountY: 0.1,
    springK: [42000, 38000], arb: [24000, 16000],
    mu: 1.0, Fz0: 4000, cdA: 0.95, clA: 0.05, aeroFrontShare: 0.5,
    torqueCurve: [[0, 330], [1000, 420], [2000, 500], [3000, 540], [4000, 545], [4600, 535], [5400, 495], [6000, 440], [6600, 380]],
    idleRpm: 750, redline: 6000, limiter: 6300, engineInertia: 0.3, engineBrake: 0.04, turbo: false, clutchMaxTorque: 900,
    reverseRatio: 3.0, brakeTorque: 9500, handbrakeTorque: 3400, ackermann: 0.1, gripLoose: 0.97, gripSnow: 0.95,
    size: { len: 4.85, width: 1.95, height: 1.3, ground: -0.5 },
  },
  suv: {
    mass: 2100, inertia: [4100, 4400, 1250], wheelbase: 2.85, track: 1.66, cgToFront: 1.37, cgHeight: 0.72,
    wheelRadius: 0.39, wheelInertia: 2.2, restLength: 0.42, maxTravel: 0.28, mountY: 0.0,
    springK: [52000, 50000], arb: [30000, 26000],
    mu: 0.98, Fz0: 5100, cdA: 1.15, clA: 0, aeroFrontShare: 0.5,
    torqueCurve: [[0, 240], [1500, 390], [2500, 480], [3500, 480], [4500, 445], [5500, 390], [6200, 325]],
    idleRpm: 750, redline: 5800, limiter: 6100, engineInertia: 0.3, engineBrake: 0.04, turbo: true, clutchMaxTorque: 950,
    reverseRatio: 3.6, brakeTorque: 12500, handbrakeTorque: 3600, ackermann: 0.12, gripLoose: 1.12, gripSnow: 1.15,
    size: { len: 4.75, width: 1.98, height: 1.82, ground: -0.71 },
  },
  coupe: {
    mass: 1240, inertia: [1900, 2100, 520], wheelbase: 2.55, track: 1.5, cgToFront: 1.2, cgHeight: 0.46,
    wheelRadius: 0.32, wheelInertia: 1.1, restLength: 0.32, maxTravel: 0.2, mountY: 0.1,
    springK: [44000, 38000], arb: [24000, 16000],
    mu: 1.03, Fz0: 3100, cdA: 0.7, clA: 0.08, aeroFrontShare: 0.45,
    torqueCurve: [[0, 200], [1500, 280], [2500, 360], [3500, 420], [4500, 430], [5500, 410], [6500, 370], [7200, 320], [7700, 270]],
    idleRpm: 900, redline: 7400, limiter: 7700, engineInertia: 0.17, engineBrake: 0.03, turbo: true, clutchMaxTorque: 700,
    reverseRatio: 3.3, brakeTorque: 8400, handbrakeTorque: 3800, ackermann: 0.08, gripLoose: 1.0, gripSnow: 1.0,
    size: { len: 4.35, width: 1.76, height: 1.28, ground: -0.48 },
  },
  sedan: {
    mass: 1720, inertia: [3000, 3300, 760], wheelbase: 2.86, track: 1.6, cgToFront: 1.38, cgHeight: 0.5,
    wheelRadius: 0.345, wheelInertia: 1.35, restLength: 0.34, maxTravel: 0.21, mountY: 0.1,
    springK: [48000, 46000], arb: [27000, 21000],
    mu: 1.04, Fz0: 4100, cdA: 0.84, clA: 0.06, aeroFrontShare: 0.48,
    torqueCurve: [[0, 300], [1500, 520], [2500, 600], [3500, 600], [4500, 590], [5500, 560], [6500, 500], [7000, 450]],
    idleRpm: 750, redline: 6900, limiter: 7200, engineInertia: 0.22, engineBrake: 0.035, turbo: true, clutchMaxTorque: 950,
    reverseRatio: 3.4, brakeTorque: 11000, handbrakeTorque: 3400, ackermann: 0.12, gripLoose: 1.0, gripSnow: 1.0,
    size: { len: 4.86, width: 1.9, height: 1.42, ground: -0.5 },
  },
  hatch: {
    mass: 1290, inertia: [1800, 1950, 520], wheelbase: 2.62, track: 1.54, cgToFront: 1.18, cgHeight: 0.5,
    wheelRadius: 0.325, wheelInertia: 1.1, restLength: 0.33, maxTravel: 0.21, mountY: 0.085,
    springK: [52000, 36000], arb: [22000, 22000],
    mu: 1.02, Fz0: 3300, cdA: 0.82, clA: 0.06, aeroFrontShare: 0.5,
    torqueCurve: [[0, 200], [1500, 340], [2000, 380], [3500, 380], [4500, 370], [5500, 340], [6300, 300], [6800, 250]],
    idleRpm: 850, redline: 6600, limiter: 6900, engineInertia: 0.16, engineBrake: 0.03, turbo: true, clutchMaxTorque: 600,
    reverseRatio: 3.4, brakeTorque: 8000, handbrakeTorque: 3400, ackermann: 0.14, gripLoose: 1.02, gripSnow: 1.02,
    size: { len: 4.05, width: 1.8, height: 1.44, ground: -0.5 },
  },
  pickup: {
    mass: 2350, inertia: [5000, 5400, 1500], wheelbase: 3.3, track: 1.72, cgToFront: 1.5, cgHeight: 0.78,
    wheelRadius: 0.41, wheelInertia: 2.6, restLength: 0.44, maxTravel: 0.3, mountY: -0.04,
    springK: [58000, 62000], arb: [30000, 24000],
    mu: 0.97, Fz0: 5800, cdA: 1.75, clA: 0, aeroFrontShare: 0.5,
    torqueCurve: [[0, 320], [1500, 470], [2500, 530], [3500, 540], [4500, 505], [5500, 440], [6000, 390]],
    idleRpm: 650, redline: 5800, limiter: 6000, engineInertia: 0.34, engineBrake: 0.045, turbo: false, clutchMaxTorque: 1100,
    reverseRatio: 3.6, brakeTorque: 14000, handbrakeTorque: 3800, ackermann: 0.12, gripLoose: 1.12, gripSnow: 1.14,
    size: { len: 5.34, width: 2.0, height: 1.92, ground: -0.78 },
  },
  gt: {
    mass: 1650, inertia: [2800, 3050, 680], wheelbase: 2.72, track: 1.64, cgToFront: 1.32, cgHeight: 0.47,
    wheelRadius: 0.345, wheelInertia: 1.35, restLength: 0.33, maxTravel: 0.2, mountY: 0.122,
    springK: [50000, 48000], arb: [27000, 22000],
    mu: 1.07, Fz0: 3900, cdA: 0.9, clA: 0.18, aeroFrontShare: 0.45,
    torqueCurve: [[0, 300], [1500, 450], [2500, 560], [3500, 640], [4500, 690], [5500, 700], [6500, 680], [7500, 620], [8300, 540]],
    idleRpm: 850, redline: 8200, limiter: 8500, engineInertia: 0.24, engineBrake: 0.035, turbo: false, clutchMaxTorque: 900,
    reverseRatio: 3.3, brakeTorque: 11000, handbrakeTorque: 3400, ackermann: 0.1, gripLoose: 1.0, gripSnow: 1.0,
    size: { len: 4.7, width: 1.98, height: 1.24, ground: -0.47 },
  },
};

export function buildParams(tune = DEFAULT_TUNE) {
  const id = VEHICLE_BASE[tune.vehicle] ? tune.vehicle : 'supercar';
  const t = { ...defaultTune(id), ...tune };
  const B = VEHICLE_BASE[id];
  const mass = B.mass;
  const wheelbase = B.wheelbase;
  const cgToFront = B.cgToFront; // CG ahead of rear axle
  const track = B.track;
  const mY = B.mountY;
  // dampers: fixed for the supercar (v2 calibration), else ~0.4/0.6 of critical per corner
  const cornerM = mass / 4;
  const crit = 2 * Math.sqrt(((B.springK[0] + B.springK[1]) / 2) * cornerM);
  const S = B.size;
  const hl = S.len / 2, hw = S.width / 2 - 0.04;
  const yLow = S.ground + Math.max(0.15, -S.ground * 0.32);
  const yRoof = S.ground + S.height - 0.06;
  const zMid = (hl * 0.35);
  const p = {
    vehicle: id,
    mass,
    inertia: B.inertia.slice(), // body frame: X (pitch), Y (yaw), Z (roll)
    wheelbase, track,
    cgHeight: B.cgHeight,
    wheelRadius: B.wheelRadius,
    wheelInertia: B.wheelInertia,
    restLength: B.restLength, // suspension travel from mount to wheel centre at full droop
    maxTravel: B.maxTravel,
    mounts: [
      // x (+ = left), y (relative to CG), z (+ = forward)
      [track / 2, mY, cgToFront], // FL
      [-track / 2, mY, cgToFront], // FR
      [track / 2, mY, -(wheelbase - cgToFront)], // RL
      [-track / 2, mY, -(wheelbase - cgToFront)], // RR
    ],
    springK: [B.springK[0] * t.springFront, B.springK[0] * t.springFront, B.springK[1] * t.springRear, B.springK[1] * t.springRear],
    damperBump: (B.damperBump ?? crit * 0.38) * t.damper,
    damperRebound: (B.damperRebound ?? crit * 0.55) * t.damper,
    arb: [B.arb[0] * t.arbFront, B.arb[1] * t.arbRear],
    bumpStop: 260000 * mass / 1340,
    FzMax: Math.max(30000, mass * 9.81 * 1.6),
    tire: {
      mu: B.mu,
      gripFront: t.gripFront,
      gripRear: t.gripRear,
      pressure: [t.pressureFront, t.pressureRear],
      camber: [t.camberFront, t.camberRear],
      Fz0: B.Fz0,
      loadSens: 0.11,
      By: 15.5, Cy: 1.36, Ey: -0.4,
      Bx: 17, Cx: 1.5, Ex: 0.1,
    },
    gripLoose: B.gripLoose, gripSnow: B.gripSnow,
    // aero
    cdA: B.cdA,
    clA: B.clA,
    aeroFrontShare: B.aeroFrontShare,
    // engine
    torqueCurve: B.torqueCurve,
    power: t.power,
    idleRpm: B.idleRpm,
    redline: B.redline,
    limiter: B.limiter,
    engineInertia: B.engineInertia,
    engineBrake: B.engineBrake, // Nm per rpm
    turbo: B.turbo,
    clutchMaxTorque: B.clutchMaxTorque,
    gears: [t.gear1, t.gear2, t.gear3, t.gear4, t.gear5, t.gear6],
    reverseRatio: B.reverseRatio,
    finalDrive: t.finalDrive,
    driveEff: 0.9,
    drivetrain: t.drivetrain,
    diff: t.diff,
    lsdLock: t.lsdLock,
    awdFront: 0.38,
    brakeTorque: B.brakeTorque * t.brakeForce, // Nm, all four wheels at full pedal (split by bias)
    brakeBias: t.brakeBias,
    handbrakeTorque: B.handbrakeTorque,
    steerLock: (t.steerLock * Math.PI) / 180,
    ackermann: B.ackermann,
    size: S,
    // body collision points: 4 low corners, 4 roof corners, 4 mid-height corners
    bodyPoints: id === 'supercar' ? null : [
      [hw, yLow, hl - 0.15], [-hw, yLow, hl - 0.15], [hw, yLow, -hl + 0.15], [-hw, yLow, -hl + 0.15],
      [hw * 0.75, yRoof, zMid * 0.4], [-hw * 0.75, yRoof, zMid * 0.4], [hw * 0.75, yRoof, -hl * 0.45], [-hw * 0.75, yRoof, -hl * 0.45],
      [hw + 0.04, (yLow + yRoof) * 0.5 * 0.4 + yLow * 0.6, hl - 0.08], [-hw - 0.04, (yLow + yRoof) * 0.5 * 0.4 + yLow * 0.6, hl - 0.08],
      [hw + 0.04, (yLow + yRoof) * 0.5 * 0.4 + yLow * 0.6, -hl + 0.05], [-hw - 0.04, (yLow + yRoof) * 0.5 * 0.4 + yLow * 0.6, -hl + 0.05],
    ],
  };
  // v4 garage parts (engine, turbo, aero, body, wheels): see js/game/parts.js
  applyParts(p, partsOf(t), B);
  return p;
}

// gear ratio slider ranges follow the vehicle's own gearbox (+-35 %)
export function tuneRanges(id = 'supercar') {
  if (id === 'supercar' || !TUNE_OVR[id]) return TUNE_RANGES;
  const d = defaultTune(id), r = { ...TUNE_RANGES };
  for (const k of ['gear1', 'gear2', 'gear3', 'gear4', 'gear5', 'gear6', 'finalDrive']) r[k] = [+(d[k] * 0.7).toFixed(2), +(d[k] * 1.35).toFixed(2), 0.01];
  return r;
}
