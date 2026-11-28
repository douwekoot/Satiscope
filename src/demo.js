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

/**
 * A fetchFn for Poller and CompanionServer: same signature as frm.fetchEndpoint, answers from the fixtures.
 * Endpoints the fixtures don't hold answer an empty list, so the poller logs no errors.
 */
export function createDemoFetch() {
  const fx = loadFixtures();
  const answers = { ...demoStatic(fx), ...fx, getSessionInfo: { SessionName: DEMO_WORLD, IsPaused: false } };
  return async (endpoint) => structuredClone(answers[endpoint] ?? []);
}
