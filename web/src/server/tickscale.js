// The Performance chart's scale: 0 to 30, the game's default tick rate, or higher in steps of 30 when the server or its
// player count goes above that. Pure, tested in test/tickscale.test.js.
export function tickScale(points) {
    const top = points.reduce((m, p) => Math.max(m, p.tick ?? 0, p.players ?? 0), 0);
    const step = Math.max(1, Math.ceil(top / 30)) * 10;
    return [0, step, 2 * step, 3 * step];
}
