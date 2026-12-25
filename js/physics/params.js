// Default car parameters ("Kaveh GT" — fictional ~400 hp RWD coupe) and tuning.
export const DEFAULT_TUNE = {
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
  paint: '#c1121f',
};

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

// Engine torque curve (rpm, Nm at full boost)
export const TORQUE_CURVE = [
  [0, 200], [1000, 270], [2000, 360], [3000, 425], [4000, 470], [5000, 478],
  [6000, 458], [7000, 408], [7600, 372], [8200, 300],
];

export function buildParams(tune = DEFAULT_TUNE) {
  const t = { ...DEFAULT_TUNE, ...tune };
  const mass = 1340;
  const wheelbase = 2.6;
  const cgToFront = 1.27; // CG ahead of rear axle -> ~51/49 front/rear
  const track = 1.56;
  const p = {
    mass,
    inertia: [2350, 2550, 620], // body frame: X (pitch), Y (yaw), Z (roll)
    wheelbase, track,
    cgHeight: 0.48,
    wheelRadius: 0.335,
    wheelInertia: 1.25,
    restLength: 0.34, // suspension travel from mount to wheel centre at full droop
    maxTravel: 0.22,
    mounts: [
      // x (+ = left), y (relative to CG), z (+ = forward)
      [track / 2, 0.1, cgToFront], // FL
      [-track / 2, 0.1, cgToFront], // FR
      [track / 2, 0.1, -(wheelbase - cgToFront)], // RL
      [-track / 2, 0.1, -(wheelbase - cgToFront)], // RR
    ],
    springK: [46000 * t.springFront, 46000 * t.springFront, 42000 * t.springRear, 42000 * t.springRear],
    damperBump: 3200 * t.damper,
    damperRebound: 4600 * t.damper,
    arb: [26000 * t.arbFront, 26000 * t.arbRear],
    tire: {
      mu: 1.08,
      gripFront: t.gripFront,
      gripRear: t.gripRear,
      pressure: [t.pressureFront, t.pressureRear],
      camber: [t.camberFront, t.camberRear],
      Fz0: 3400,
      loadSens: 0.11,
      By: 15.5, Cy: 1.36, Ey: -0.4,
      Bx: 17, Cx: 1.5, Ex: 0.1,
    },
    // aero
    cdA: 0.74,
    clA: 0.32,
    aeroFrontShare: 0.45,
    // engine
    torqueCurve: TORQUE_CURVE,
    power: t.power,
    idleRpm: 900,
    redline: 7800,
    limiter: 8000,
    engineInertia: 0.22,
    engineBrake: 0.032, // Nm per rpm
    turbo: true,
    clutchMaxTorque: 720,
    gears: [t.gear1, t.gear2, t.gear3, t.gear4, t.gear5, t.gear6],
    reverseRatio: 3.3,
    finalDrive: t.finalDrive,
    driveEff: 0.9,
    drivetrain: t.drivetrain,
    diff: t.diff,
    lsdLock: t.lsdLock,
    awdFront: 0.38,
    brakeTorque: 9000 * t.brakeForce, // Nm, all four wheels at full pedal (split by bias)
    brakeBias: t.brakeBias,
    handbrakeTorque: 3200,
    steerLock: (t.steerLock * Math.PI) / 180,
    ackermann: 0.12,
  };
  return p;
}
