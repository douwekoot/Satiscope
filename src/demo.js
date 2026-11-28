// Demo mode (--demo): replays the recorded FRM responses in test/fixtures instead of polling the game.
// Runs on any OS with no game, for testing the map, tips and Work layer, and for screenshots.
// The fixtures hold only the fast (live) endpoints, so the static layers (belts, rails, power) are drawn
// from the machine and station positions: plausible lines, not the recorded world's real ones.
import { loadFixtures } from '../test/fixtures/load.js';

export const DEMO_WORLD = 'Demo world';
const NEAR = 5000; // world units (50 m): factories closer than this get a belt between them

const at = (e) => ({ x: e.location.x, y: e.location.y, z: e.location.z ?? 0 });
const seg = (id, name, a, b, extra = {}) => ({ ID: id, Name: name, location0: a, location1: b, ...extra });

/** Static FRM responses built from the fixtures' positions, in the shapes geometry.staticLayers reads. */
export function demoStatic(fx = loadFixtures()) {
  const factories = fx.getFactory.filter((f) => f.location);
  const belts = [];
  factories.forEach((f, i) => {
    let best = null;
    factories.forEach((g, j) => {
      if (j <= i) return;
      const d = Math.hypot(f.location.x - g.location.x, f.location.y - g.location.y);
      if (d < NEAR && (!best || d < best.d)) best = { g, d };
    });
    if (best) belts.push(seg(`demo-belt-${i}`, 'Conveyor Belt Mk.2', at(f), at(best.g), { ItemsPerMinute: 120 }));
  });
  // Rails: one loop through the stations, ordered by angle around their centre so it doesn't cross itself.
  const raw = fx.getTrainStation.filter((s) => s.location);
  const cx = raw.reduce((n, s) => n + s.location.x, 0) / (raw.length || 1);
  const cy = raw.reduce((n, s) => n + s.location.y, 0) / (raw.length || 1);
  const angle = (s) => Math.atan2(s.location.y - cy, s.location.x - cx);
  const st = raw.sort((a, b) => angle(a) - angle(b));
  const rails = st.length > 1 ? st.map((s, i) => seg(`demo-rail-${i}`, 'Railway', at(s), at(st[(i + 1) % st.length]))) : [];
  // Power: one pole per generator, a line from each generator to the next.
  const gens = fx.getGenerators.filter((g) => g.location);
  const powerPoles = gens.map((g, i) => ({ ID: `demo-pole-${i}`, Name: 'Power Pole Mk.1', location: g.location }));
  const cables = gens.slice(1).map((g, i) => seg(`demo-cable-${i}`, 'Power Line', at(gens[i]), at(g)));
  return {
    getBelts: belts, getPipes: [], getTrainRails: rails, getHypertube: [],
    getCables: cables, getPowerPoles: powerPoles, getResourceNode: [], getHyperEntrance: [],
  };
}

// --demo-alerts: a looping script of problems, one per step, so every alert can be seen without the game.
// Each step lasts `stepMs`; even steps are calm, so each problem clears before the next one starts.
export const DEMO_ALERT_STEPS = ['fuse', 'batteryLow', 'batteryEmpty', 'derailed', 'storageFull'];

function breakIt(kind, a) {
  const c = a.getPower[0];
  if (!c) return;
  if (kind === 'fuse') c.FuseTriggered = true;
  if (kind === 'batteryLow' || kind === 'batteryEmpty') {
    Object.assign(c, { BatteryCapacity: 400, BatteryInput: 0, BatteryOutput: 0, BatteryPercent: 0, BatteryTimeEmpty: '00:00:00' });
    if (kind === 'batteryLow') Object.assign(c, { BatteryPercent: 18, BatteryOutput: 240, BatteryTimeEmpty: '00:06:00' });
    else c.PowerConsumed = c.PowerProduction + 120;
  }
  if (kind === 'derailed' && a.getTrains[0]) Object.assign(a.getTrains[0], { Derailed: true, ForwardSpeed: 0 });
  if (kind === 'storageFull') {
    // A box that is not full in the recording, so it counts as "just filled up".
    const box = a.getStorageInv.find((st) => st.SlotsUsed < st.Slots && st.Inventory?.every((i) => i.Amount < i.MaxAmount));
    if (box) box.Inventory = box.Inventory.map((i) => ({ ...i, Amount: i.MaxAmount }));
  }
}

/** Which scripted problem is on at time t (null = calm). */
export function demoAlertAt(t, start, stepMs) {
  const step = Math.floor((t - start) / stepMs) % (DEMO_ALERT_STEPS.length * 2);
  return step % 2 ? DEMO_ALERT_STEPS[(step - 1) / 2] : null;
}

/**
 * A fetchFn for Poller and CompanionServer: same signature as frm.fetchEndpoint, answers from the fixtures.
 * Endpoints the fixtures don't hold answer an empty list, so the poller logs no errors.
 * alerts: true plays the --demo-alerts script on top (a new problem every other `stepMs`).
 */
export function createDemoFetch({ alerts = false, stepMs = 20000, now = Date.now } = {}) {
  const fx = loadFixtures();
  const answers = { ...demoStatic(fx), ...fx, getSessionInfo: { SessionName: DEMO_WORLD, IsPaused: false } };
  const start = now();
  return async (endpoint) => {
    const kind = alerts ? demoAlertAt(now(), start, stepMs) : null;
    if (!kind) return structuredClone(answers[endpoint] ?? []);
    const a = structuredClone({ getPower: answers.getPower, getTrains: answers.getTrains, getStorageInv: answers.getStorageInv });
    breakIt(kind, a);
    return a[endpoint] ?? structuredClone(answers[endpoint] ?? []);
  };
}
