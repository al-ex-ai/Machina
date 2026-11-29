// Conditions for the takeoff and landing scenes: time of day, wind, runway surface, airport and load.
// They work on every airplane: each one's published figures (model.takeoff, model.landing) are scaled by
// the usual rules of thumb, so a heavy 747 on a hot, high airport needs far more runway than on a cool
// day at sea level, and a light Cub barely notices a wet runway.

const KT = 0.514444;

/** The choices, in the order the scene offers them. The first of each is the published case. */
export const CONDITIONS = {
  time: { day: 'Day', dusk: 'Dusk', night: 'Night' },
  wind: { calm: 'Calm', cross: 'Crosswind', gusty: 'Gusty' },
  runway: { dry: 'Dry', wet: 'Wet' },
  airport: { sea: 'Sea level', hot: 'Hot day', high: 'High and hot' },
  load: { typical: 'Typical', light: 'Light', heavy: 'Heavy' },
};
export const DEFAULT_CONDITIONS = Object.freeze(Object.fromEntries(Object.entries(CONDITIONS).map(([k, v]) => [k, Object.keys(v)[0]])));

// Air density against a standard day at sea level: 35 °C at sea level, and 35 °C at 5,000 ft (Denver in summer).
const SIGMA = { sea: 1, hot: 288.15 / 308.15, high: 0.832 * (288.15 / 308.15) };
const AIRPORT_NOTE = { sea: 'sea level, 15 °C', hot: 'sea level, 35 °C', high: '5,000 ft, 35 °C' };
// Weight against the published case.
const LOAD = { typical: 1, light: 0.85, heavy: 1.12 };

/**
 * The model's figures under the given conditions.
 * Speeds come back as true airspeed (what the airplane moves over the runway at); iasK turns them back into
 * what the airspeed indicator shows. Takeoff run grows with weight squared over density squared, liftoff
 * speed with the square root of weight over density; a wet runway adds a little to the takeoff run and
 * 40 percent to the landing roll. The crosswind is scaled down for slow airplanes (a Cub is not flown in
 * the 15 knots an airliner takes in its stride).
 * @param {any} model catalog entry with a takeoff block
 * @param {Partial<typeof DEFAULT_CONDITIONS>} [c]
 */
export function applyConditions(model, c = {}) {
  const cond = { ...DEFAULT_CONDITIONS, ...c };
  const sigma = SIGMA[cond.airport] ?? 1, w = LOAD[cond.load] ?? 1, wet = cond.runway === 'wet';
  const t0 = model.takeoff, l0 = model.landing;
  const vK = Math.sqrt(w / sigma);
  const takeoff = t0 && {
    ...t0,
    vr_kt: t0.vr_kt * vK,
    ...(t0.lof_kt ? { lof_kt: t0.lof_kt * vK } : {}),
    roll_m: Math.round(t0.roll_m * (w * w) / (sigma * sigma) * (wet ? 1.05 : 1)),
    climb_deg: (t0.climb_deg ?? 4) * Math.min(1, sigma / w),
  };
  const landing = l0 && {
    ...l0,
    vapp_kt: l0.vapp_kt * vK,
    roll_m: Math.round(l0.roll_m * (w / sigma) * (wet ? 1.4 : 1)),
  };
  const slow = Math.min(t0?.vr_kt ?? 140, l0?.vapp_kt ?? 140);
  const base = cond.wind === 'calm' ? 0 : Math.min(15, Math.round(slow * 0.22));
  const wind = { kt: base, gust: cond.wind === 'gusty' ? Math.round(base * 0.7) : 0 };
  // Runway long enough for the run and the landing roll with a margin (high, hot airports have long runways).
  const need = Math.max(takeoff ? takeoff.roll_m * 1.35 + 600 : 0, landing ? (l0.touchdown_m ?? 400) + landing.roll_m * 1.3 + 300 : 0);
  const runway_m = Math.max(3000, Math.ceil(need / 500) * 500);
  return { cond, takeoff, landing, sigma, iasK: Math.sqrt(sigma), weight: w, wet, wind, runway_m, airportNote: AIRPORT_NOTE[cond.airport] };
}

/** True when nothing that changes the figures differs from the published case (the time of day does not). */
export const isDefault = c => Object.entries(DEFAULT_CONDITIONS).every(([k, v]) => k === 'time' || (c?.[k] ?? v) === v);

/**
 * A wind that changes with time: steady crosswind plus gusts made of a few unrelated sines (the same every
 * run). Returns knots from the right of the runway heading; noise(t, k) gives a smooth -1..1 wobble for
 * the k-th channel (roll, pitch, height bumps).
 */
export function windAt(wind, t) {
  if (!wind?.kt) return 0;
  return wind.kt + wind.gust * (0.5 + 0.5 * noise(t, 0));
}
export function noise(t, k = 0) {
  const a = 1.3 + k * 0.71, b = 2.9 + k * 1.37, c = 0.47 + k * 0.29;
  return (Math.sin(t * a + k) * 0.5 + Math.sin(t * b + 2 * k + 1) * 0.3 + Math.sin(t * c + 3 * k + 2) * 0.2);
}
export { KT };

/**
 * Which lights an airplane carries, by its era and maker: none on the Wright Flyer, steady navigation lights
 * from the 1930s (landing lights with them), a red rotating beacon from the 1950s, white strobes from the
 * late 1960s, flashing once (Boeing and most others) or twice (Airbus). takeoff.lights in the model file
 * overrides any of these.
 * @returns {{ nav: boolean, landing: boolean, beacon: boolean, strobe: 0 | 1 | 2 }}
 */
export function lightSet(model) {
  const year = model.specs?.first_flight ?? 2000;
  const airbus = /airbus/i.test(model.specs?.manufacturer ?? '');
  const set = {
    nav: year >= 1925,
    landing: year >= 1930,
    beacon: year >= 1952,
    strobe: year >= 1968 ? (airbus ? 2 : 1) : 0,
  };
  return { ...set, ...(model.takeoff?.lights ?? {}) };
}
