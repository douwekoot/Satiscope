// The video's sound: a real track, with effects on top that are computed here.
// `soundtrack(cuts, samples)` takes the filmed scenes in order, [{name, ms, events: [[ms, kind, length]]}], and the decoded
// track (32-bit floats, left and right by turns, RATE a second), and answers a WAV file.
// record.js makes each scene a whole number of half bars long (BEAT), so every cut falls on a beat of the track.
export const RATE = 48000;
export const TRACK = {file: 'music/scaling-up.ogg', change: 12, gain: .8}; // change: where its new part starts, in seconds
export const BEAT = 60000 / 86; // ms, the track's 86 beats a minute
const EFFECTS = 1.5; // how loud they are over the track
const beat = BEAT / 1000;
const TAU = Math.PI * 2;
const hz = (note) => 440 * 2 ** ((note - 69) / 12); // MIDI note numbers. The effects use notes of the track's key, B flat minor.
let seed = 7; // the same noise on every run
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const noise = () => rnd() * 2 - 1;

class Bus {
    constructor(length) {
        this.l = new Float32Array(length);
        this.r = new Float32Array(length);
    }

    /* Adds a voice: `f(t, i)` gives its samples from `at` seconds on. pan -1 to 1. */
    play(at, seconds, gain, pan, f) {
        const from = Math.max(0, Math.round(at * RATE)), n = Math.min(Math.round(seconds * RATE), this.l.length - from);
        const l = gain * Math.cos((pan + 1) * Math.PI / 4), r = gain * Math.sin((pan + 1) * Math.PI / 4);
        for (let i = 0; i < n; i++) {
            const v = f(i / RATE, i);
            this.l[from + i] += v * l;
            this.r[from + i] += v * r;
        }
    }

    add(bus, gain) {
        for (let i = 0; i < this.l.length; i++) {
            this.l[i] += bus.l[i] * gain;
            this.r[i] += bus.r[i] * gain;
        }
    }
}

/* A saw without the harsh edge of a plain one (polyBLEP). */
function saw(freq) {
    let p = rnd();
    const d = freq / RATE;
    return () => {
        p += d;
        if (p >= 1) p -= 1;
        let v = 2 * p - 1;
        if (p < d) { const x = p / d; v -= x + x - x * x - 1; }
        else if (p > 1 - d) { const x = (p - 1) / d; v -= x * x + x + x + 1; }
        return v;
    };
}

/* A state variable filter; answers [low, band, high] parts by name. */
function filter(kind, res = .7) {
    let a = 0, b = 0;
    return (x, cut) => {
        const g = Math.tan(Math.PI * Math.min(cut, RATE * .45) / RATE), k = 1 / res;
        const h = (x - (k + g) * a - b) / (1 + g * (g + k));
        const band = g * h + a, low = g * band + b;
        a = g * h + band;
        b = g * band + low;
        return kind === 'low' ? low : kind === 'band' ? band * k : h;
    };
}
const env = (t, attack, decay) => (t < attack ? t / attack : Math.exp(-(t - attack) / decay));

function bell(bus, at, note, g, pan) {
    const w = TAU * hz(note);
    bus.play(at, 1.6, g * .15, pan, (t) => Math.sin(w * t + 1.1 * Math.exp(-t / .25) * Math.sin(w * 2 * t)) * env(t, .004, .42));
}

const effects = {
    click(bus, at) {
        for (const [d, w, g] of [[0, 2100, .34], [.07, 2900, .2]]) {
            const f = filter('band', 3);
            bus.play(at + d, .05, g, .1, (t) => (f(noise(), w) * 2 + Math.sin(TAU * w * .5 * t) * .5) * Math.exp(-t / .006));
        }
    },
    zoom(bus, at, length) {
        const f = filter('band', 1.5), s = length / 1000;
        bus.play(at, s, .13, 0, (t) => f(noise(), 300 + 1900 * (t / s) ** 1.5) * Math.sin(Math.PI * t / s) ** .7);
    },
    /* The tiles that close over a scene and open again: a rattle that is thickest on the cut. */
    cut(bus, at) {
        const f = filter('band', .9);
        bus.play(at - .42, .84, .16, 0, (t) => f(noise(), 500 + 1500 * Math.sin(Math.PI * t / .84)) * Math.sin(Math.PI * t / .84) ** 2);
        for (let i = 0; i < 22; i++) {
            const t0 = at + (rnd() + rnd() - 1) * .4, w = TAU * hz(70 + [0, 3, 7, 10, 12, 15][Math.floor(rnd() * 6)]);
            bus.play(t0, .05, .035 + rnd() * .03, noise() * .8, (t) => Math.sign(Math.sin(w * t)) * Math.exp(-t / .009));
        }
    },
    /* The breaker: a crack, the hum running down, then two notes for the alert. */
    fuse(bus, at) {
        const f = filter('low', 1.2), crack = filter('high', .7);
        bus.play(at, .12, .22, 0, (t) => crack(noise(), 1500) * Math.exp(-t / .012));
        let p = 0;
        bus.play(at, 1, .25, 0, (t) => {
            p += (35 + 85 * Math.exp(-t / .28)) / RATE;
            return f((p % 1) * 2 - 1, 1100 * Math.exp(-t / .3) + 90) * env(t, .003, .3);
        });
        for (const [d, note] of [[.55, 82], [.72, 77]]) bell(bus, at + d, note, .8, 0);
    },
    done(bus, at) {
        for (const [d, note] of [[.12, 77], [.22, 82]]) bell(bus, at + d, note, .6, .1);
    },
    /* A steam train that leaves: four puffs a beat, the first the heaviest, and its whistle. */
    train(bus, at) {
        for (let k = 0; k < 24; k++) {
            const f = filter('band', .9), b = Math.floor(k / 4);
            bus.play(at + k * beat / 4, .13, (k % 4 ? .13 : .24) * (1 - b / 9), -.6 + b * .2, (t) => f(noise(), k % 2 ? 900 : 620) * env(t, .012, .03));
        }
        for (const note of [65, 68, 70, 73]) {
            const a = saw(hz(note)), f = filter('low', .9);
            bus.play(at + beat, .75, .035, -.3, (t) => f(a(), 1900) * Math.min(1, t / .05, (.75 - t) / .2));
        }
    },
};

/* Eight comb filters and a few all-passes per side: a plain hall. */
function hall(bus) {
    const out = new Bus(bus.l.length);
    for (const [side, spread] of [['l', 0], ['r', 23]]) {
        const src = bus[side], dst = out[side];
        for (const size of [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116]) {
            const line = new Float32Array(Math.round((size + spread) * 1.35));
            let at = 0, low = 0;
            for (let i = 0; i < src.length; i++) {
                const v = line[at];
                low = v * .7 + low * .3;
                line[at] = src[i] + low * .84;
                dst[i] += v * .125;
                if (++at === line.length) at = 0;
            }
        }
        for (const size of [225, 556, 441, 341]) {
            const line = new Float32Array(size + spread);
            let at = 0;
            for (let i = 0; i < dst.length; i++) {
                const v = line[at];
                line[at] = dst[i] + v * .5;
                dst[i] = v - dst[i];
                if (++at === line.length) at = 0;
            }
        }
    }
    return out;
}

function wav({l, r}) {
    const data = Buffer.alloc(44 + l.length * 4);
    data.write('RIFF', 0);
    data.writeUInt32LE(36 + l.length * 4, 4);
    data.write('WAVEfmt ', 8);
    data.writeUInt32LE(16, 16);
    data.writeUInt16LE(1, 20);
    data.writeUInt16LE(2, 22);
    data.writeUInt32LE(RATE, 24);
    data.writeUInt32LE(RATE * 4, 28);
    data.writeUInt16LE(4, 32);
    data.writeUInt16LE(16, 34);
    data.write('data', 36);
    data.writeUInt32LE(l.length * 4, 40);
    for (let i = 0; i < l.length; i++) {
        data.writeInt16LE(Math.round(l[i] * 32767), 44 + i * 4);
        data.writeInt16LE(Math.round(r[i] * 32767), 46 + i * 4);
    }
    return data;
}

export function soundtrack(cuts, samples) {
    seed = 7;
    const total = cuts.reduce((a, c) => a + c.ms, 0) / 1000;
    const length = Math.round(total * RATE);
    const fx = new Bus(length), out = new Bus(length);
    let start = 0;
    cuts.forEach(({ms, events}, scene) => {
        if (scene) effects.cut(fx, start);
        if (scene === cuts.length - 1) effects.train(fx, start);
        for (const [when, kind, extra] of events) effects[kind]?.(fx, start + when / 1000, extra);
        start += ms / 1000;
    });
    // The track's new part starts on the first cut.
    const from = Math.round((TRACK.change - cuts[0].ms / 1000) * RATE);
    if (from < 0 || samples.length < (from + length) * 2) throw new Error(`${TRACK.file} is too short for a video of ${total.toFixed(1)} s`);
    for (let i = 0; i < length; i++) {
        const t = i / RATE, level = TRACK.gain * Math.min(1, t / .25, (total - t) / 3);
        out.l[i] = samples[(from + i) * 2] * level;
        out.r[i] = samples[(from + i) * 2 + 1] * level;
    }
    out.add(hall(fx), .09);
    out.add(fx, EFFECTS);
    // Soft ceiling, and the ends faded.
    for (const side of ['l', 'r']) {
        for (let i = 0; i < length; i++) {
            const t = i / RATE, v = out[side][i], a = Math.abs(v);
            out[side][i] = (a < .6 ? v : Math.sign(v) * (.6 + .28 * Math.tanh((a - .6) / .28))) * Math.min(1, t / .02, (total - t) / .1);
        }
    }
    return wav(out);
}
