// The factory behind a docs page's title, in the shapes of the website's top and bottom sections (site/index.html).
// A shape is [x from the right edge, blocks], a block [dx, bottom, width, height, colour]. Each page has its own front row.
const P = 6; // pixels per block
const H = 192, LEDGE = 12, W = 1500;
const FAR = '#f36500', NEAR = '#e65c00', INK = '#1d1d1d', LIT = '#ffd9b8';
const TEAL_FAR = '#184e5b', TEAL_NEAR = '#13404b', CRATE = '#ff8a2b';

const BACK = [
    [FAR, 172, [[0, 0, 30, 9], [2, 9, 6, 3], [12, 9, 6, 3], [22, 9, 6, 3]]], // hall with a sawtooth roof
    [FAR, 136, [[0, 0, 3, 24], [-1, 22, 5, 2], [7, 0, 3, 19], [6, 17, 5, 2], [-3, 0, 16, 6]]], // two chimneys
    [FAR, 104, [[0, 0, 26, 4], [3, 4, 20, 4], [7, 8, 12, 4], [10, 12, 6, 9], [12, 21, 2, 20], [8, 19, 10, 2]]], // the space elevator
    [FAR, 62, [[0, 0, 14, 12], [1, 12, 12, 1], [3, 13, 8, 1], [17, 0, 14, 12], [18, 12, 12, 1], [20, 13, 8, 1]]], // tanks
    [FAR, 22, [[0, 0, 18, 15], [3, 15, 3, 7], [2, 21, 5, 1], [11, 15, 3, 5]]],
    [NEAR, 150, [[0, 0, 12, 5], [12, 0, 20, 3], [30, 0, 2, 10], [26, 9, 10, 1]]],
    [NEAR, 84, [[0, 0, 22, 5], [4, 5, 4, 3], [14, 5, 4, 3]]],
    [NEAR, 34, [[0, 0, 30, 4], [6, 4, 18, 3]]],
];
const smelter = (x, lit = true) => [x, [[0, 2, 9, 9], [1, 11, 2, 3], [4, 0, 1, 2], [2, 4, 5, 3, lit ? LIT : NEAR]]];
const container = (x, y = 0) => [x, [[0, y, 13, 5], [2, y + 1, 1, 3, NEAR], [5, y + 1, 1, 3, NEAR], [8, y + 1, 1, 3, NEAR], [10, y + 1, 1, 3, NEAR]]];
const pylon = (x) => [x, [[-3, 0, 2, 6], [3, 0, 2, 6], [-2, 6, 2, 5], [2, 6, 2, 5], [0, 11, 2, 7], [-6, 15, 14, 1], [-4, 12, 10, 1]]];
const wagon = (x) => [x, [[0, 1, 14, 4], [1, 0, 3, 1], [10, 0, 3, 1], [1, 5, 3, 3, LIT], [5, 5, 3, 3, LIT], [9, 5, 3, 3, LIT]]];
const engine = (x) => [x, [[0, 1, 15, 6], [8, 7, 6, 4], [9, 7, 4, 3, LIT], [1, 0, 3, 1], [11, 0, 3, 1], [15, 1, 1, 2]]];
const rack = (x) => [x, [[0, 0, 7, 15], [1, 12, 5, 1, LIT], [1, 9, 5, 1, NEAR], [1, 6, 5, 1, LIT], [1, 3, 5, 1, NEAR]]];
const pioneer = (x) => [x, [[0, 0, 1, 3], [2, 0, 1, 3], [0, 3, 3, 4], [0, 7, 3, 3], [1, 8, 2, 1, LIT]]];
// The Releases yard, on teal: a gantry crane lowering a crate onto a dock container beside the dispatch bay
const yard = [
    [67, [[0, 0, 13, 5], [2, 1, 1, 3, TEAL_NEAR], [5, 1, 1, 3, TEAL_NEAR], [8, 1, 1, 3, TEAL_NEAR], [10, 1, 1, 3, TEAL_NEAR]]],
    [49, [[0, 0, 2, 17], [-1, 0, 4, 1], [22, 0, 2, 17], [21, 0, 4, 1], [-3, 17, 30, 2], [-1, 19, 26, 1],
        [2, 15, 4, 2], [3, 15, 2, 1, LIT], [10, 15, 5, 2], [12, 11, 1, 4], [9, 10, 7, 1],
        [9, 5, 7, 5, CRATE], [9, 7, 7, 1], [11, 6, 3, 3],
        [4, 0, 11, 4], [6, 1, 1, 2, TEAL_NEAR], [9, 1, 1, 2, TEAL_NEAR], [12, 1, 1, 2, TEAL_NEAR]]],
    [20, [[0, 0, 14, 9], [-1, 9, 16, 1], [8, 10, 5, 3], [9, 11, 3, 1, LIT],
        [2, 5, 3, 2, LIT], [6, 5, 3, 2, LIT], [10, 5, 2, 2, LIT], [2, 0, 4, 3, TEAL_NEAR]]],
];

const FRONT = {
    plant: [smelter(50), smelter(37), smelter(24), smelter(11)],
    fault: [smelter(50), smelter(37), smelter(24, false), smelter(11)], // one is out
    grid: [pylon(56), pylon(32), pylon(8), [50, [[0, 14.4, 6, 0.4], [6, 13.8, 6, 0.4], [12, 14.4, 6, 0.4]]], [26, [[0, 14.4, 6, 0.4], [6, 13.8, 6, 0.4], [12, 14.4, 6, 0.4]]]],
    train: [wagon(54), wagon(38), engine(22)],
    server: [rack(40), rack(31), rack(22), rack(13)],
    friends: [smelter(52), pioneer(38), pioneer(32), pioneer(26), smelter(12)],
    stock: [container(54), container(40), container(47, 5), container(24), container(10)],
    crates: yard, // the Releases page, on teal
};

export const SCENES = Object.keys(FRONT);

export function skyline(scene) {
    if (!FRONT[scene]) throw new Error(`No docs scene ${scene}`);
    const rects = ([x, blocks], fill) => blocks.map(([dx, y, w, h, own]) =>
        `<path fill="${own ?? fill}" d="M${+(W - x * P + dx * P).toFixed(1)} ${+(H - LEDGE - (y + h) * P).toFixed(1)}h${w * P}v${+(h * P).toFixed(1)}h${-w * P}z"/>`).join('');
    const back = scene === 'crates' ? {[FAR]: TEAL_FAR, [NEAR]: TEAL_NEAR} : {};
    return `<svg class="skyline" aria-hidden="true" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges">`
        + BACK.map(([fill, ...shape]) => rects(shape, back[fill] ?? fill)).join('') + FRONT[scene].map((shape) => rects(shape, INK)).join('') + '</svg>';
}
