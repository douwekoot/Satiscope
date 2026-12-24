// The video's sound, made from nothing but arithmetic: no samples or recordings, so there is no licence to keep.
// `soundtrack(cuts)` takes the filmed scenes in order, [{name, ms, events: [[ms, kind, length]]}], and answers a WAV file.
// The music starts a new bar on every cut, so record.js makes each scene a whole number of half bars long (BEAT).
const RATE = 48000;
export const BEAT = 1000 * 32 / 60; // ms, 32 frames at 60 a second: 112.5 beats a minute
const beat = BEAT / 1000;
const TAU = Math.PI * 2;
const hz = (note) => 440 * 2 ** ((note - 69) / 12); // MIDI note numbers
let seed = 7; // the same noise on every run
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const noise = () => rnd() * 2 - 1;

// D minor 9, B flat major 9, F add 9, C add 9: the bass note and four notes above it.
const CHORDS = [[38, [62, 65, 69, 76]], [34, [62, 65, 69, 72]], [41, [60, 65, 67, 69]], [36, [62, 64, 67, 72]]];
const HOME = [41, [60, 65, 69, 74, 79]];

// What plays in each scene, from 0 to 1. A scene that is not here gets the last line.
const PARTS = {
    Opening: {pad: .75, tick: 1, arp: .6},
    Dashboard: {pad: .6, tick: .7, arp: .5, bass: .8, kick: .9},
    Map: {pad: .7, tick: .6, arp: .7, bass: 1, kick: 1, hat: .6, clap: .6},
    Doctor: {pad: .8, tick: .5, arp: .6, bass: 1, kick: 1, hat: .7, clap: .8, bell: .5},
    Flow: {pad: .8, tick: .6, arp: 1, bass: 1, kick: 1, hat: 1, clap: .9},
    Rebuild: {pad: 1, tick: 1, arp: .5, bass: .5, bell: .8},
    Timeline: {pad: .9, tick: .6, arp: 1, bass: 1, kick: 1, hat: 1, clap: 1, bell: 1},
    End: {pad: 1.2, arp: .7, train: 1},
    other: {pad: .8, tick: .6, arp: .7, bass: 1, kick: 1, hat: .7, clap: .8},
};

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

const voices = {
    kick(bus, at, g) {
        let p = 0;
        bus.play(at, .4, g * .55, 0, (t) => {
            p += TAU * (46 + 110 * Math.exp(-t / .028)) / RATE;
            return Math.sin(p) * env(t, .002, .13) + noise() * .18 * Math.exp(-t / .004);
        });
    },
    clap(bus, at, g) {
        const f = filter('band', 1.4), ring = [1130, 1870, 2650];
        bus.play(at, .35, g * .5, .08, (t) => {
            const flam = t < .024 ? Math.exp(-(t % .012) / .004) : Math.exp(-(t - .024) / .07);
            return f(noise(), 1700) * flam * 1.5 + ring.reduce((a, w, i) => a + Math.sin(TAU * w * t) * Math.exp(-t / (.05 - i * .012)), 0) * .07;
        });
    },
    hat(bus, at, g, open) {
        const f = filter('high', .8);
        bus.play(at, open ? .22 : .06, g * .26, .22, (t) => f(noise(), 8200) * env(t, .001, open ? .07 : .016));
    },
    /* A small piece of metal, as on the belt of the website's factory. */
    tick(bus, at, g, note, pan) {
        const w = TAU * hz(note);
        bus.play(at, .16, g * .17, pan, (t) => Math.sin(w * t + 2.2 * Math.exp(-t / .02) * Math.sin(w * 2.76 * t)) * env(t, .001, .035));
    },
    bass(bus, at, seconds, note, g) {
        const a = saw(hz(note)), f = filter('low', 1.1), w = TAU * hz(note);
        bus.play(at, seconds + .05, g * .19, 0, (t) => {
            const gate = t > seconds ? 1 - (t - seconds) / .05 : 1;
            return (f(a(), 160 + 900 * Math.exp(-t / .09)) * .8 + Math.sin(w * t) * .7) * Math.min(1, t / .004) * gate * Math.exp(-t / .9);
        });
    },
    pluck(bus, at, note, g, pan, bright) {
        const a = saw(hz(note) * .997), b = saw(hz(note) * 1.004), f = filter('low', 1.6);
        bus.play(at, .5, g * .3, pan, (t) => f(a() + b(), 320 + bright * 5200 * Math.exp(-t / .07)) * env(t, .002, .13));
    },
    bell(bus, at, note, g, pan) {
        const w = TAU * hz(note);
        bus.play(at, 1.6, g * .15, pan, (t) => Math.sin(w * t + 1.1 * Math.exp(-t / .25) * Math.sin(w * 2 * t)) * env(t, .004, .42));
    },
    pad(bus, at, seconds, notes, g, open) {
        for (const [i, note] of notes.entries()) {
            for (const [detune, side] of [[.9965, -.8], [1.0035, .8]]) {
                const a = saw(hz(note - 12) * detune), f = filter('low', .8), slow = rnd() * 6;
                bus.play(at, seconds + .5, g * .085, side * (i % 2 ? 1 : .6), (t) => f(a(), (420 + 900 * open) * (1 + .25 * Math.sin(t * 1.3 + slow)))
                    * Math.min(1, t / .18) * (t > seconds ? Math.max(0, 1 - (t - seconds) / .5) : 1));
            }
        }
    },
};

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
            const t0 = at + (rnd() + rnd() - 1) * .4, w = TAU * hz(74 + [0, 3, 7, 10, 12, 15][Math.floor(rnd() * 6)]);
            bus.play(t0, .05, .035 + rnd() * .03, noise() * .8, (t) => Math.sign(Math.sin(w * t)) * Math.exp(-t / .009));
        }
    },
    /* The breaker: a crack, the hum running down, then two notes for the alert. */
    fuse(bus, at) {
        const f = filter('low', 1.2), crack = filter('high', .7);
        bus.play(at, .12, .5, 0, (t) => crack(noise(), 1500) * Math.exp(-t / .012));
        let p = 0;
        bus.play(at, 1, .5, 0, (t) => {
            p += (35 + 85 * Math.exp(-t / .28)) / RATE;
            return f((p % 1) * 2 - 1, 1100 * Math.exp(-t / .3) + 90) * env(t, .003, .3);
        });
        for (const [d, note] of [[.55, 81], [.72, 77]]) voices.bell(bus, at + d, note, 1.1, 0);
    },
    done(bus, at) {
        for (const [d, note] of [[.12, 77], [.22, 84]]) voices.bell(bus, at + d, note, .9, .1);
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

/* Echoes that change sides. */
function echo(bus, seconds, back) {
    const n = Math.round(seconds * RATE), out = new Bus(bus.l.length);
    for (let i = n; i < out.l.length; i++) {
        out.l[i] = bus.r[i - n] + out.r[i - n] * back;
        out.r[i] = bus.l[i - n] + out.l[i - n] * back;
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

export function soundtrack(cuts) {
    seed = 7;
    const total = cuts.reduce((a, c) => a + c.ms, 0) / 1000;
    const length = Math.round(total * RATE);
    const [drums, music, plucks, fx] = [0, 0, 0, 0].map(() => new Bus(length));
    const kicks = [], fuses = [];
    let start = 0, bars = 0;
    cuts.forEach(({name, ms, events}, scene) => {
        const p = PARTS[name] ?? PARTS.other, last = scene === cuts.length - 1;
        const beats = Math.round(ms / BEAT);
        for (let b = 0; b < beats; b++) {
            const at = start + b * beat, inBar = b % 4;
            if (last && b >= 6) break; // the last chord rings out
            const [root, notes] = last ? HOME : CHORDS[(bars + Math.floor(b / 4)) % CHORDS.length];
            if (inBar === 0 || (last && b === 0)) {
                const left = last ? beats - b : Math.min(4, beats - b);
                if (!last || b === 0) voices.pad(music, at, left * beat - (last ? 1.3 : 0), notes, p.pad, scene / cuts.length);
            }
            if (p.kick) { voices.kick(drums, at, p.kick); kicks.push(at); }
            if (p.clap && inBar % 2) voices.clap(drums, at, p.clap);
            if (p.hat) for (const [d, g, open] of [[0, .6], [.5, 1, inBar === 3], [.77, .5]]) voices.hat(drums, at + d * beat, g * p.hat, open);
            if (p.tick) for (const [k, g] of [[0, .5], [.25, .25], [.5, .9], [.75, .35]]) voices.tick(drums, at + k * beat, g * p.tick, 88 + ((b * 4 + k * 4) % 3) * 5, k < .5 ? -.55 : .55);
            if (p.bass) for (const [d, len, up] of [[[0, .7, 0], [.75, .2, 0]], [[.5, .4, 0]], [[0, .3, 12], [.5, .4, 0]], [[.25, .2, 0], [.5, .45, 7]]][inBar]) voices.bass(music, at + d * beat, len * beat, root + up, p.bass);
            if (p.arp) for (let k = 0; k < 4; k++) {
                const i = b * 4 + k;
                if ([1, 6, 11, 13].includes(i % 16)) continue; // the holes make the rhythm
                voices.pluck(plucks, at + k * beat / 4, notes[(i * 3) % notes.length] + (i % 8 > 4 ? 12 : 0), p.arp * (k ? .75 : 1), i % 2 ? .4 : -.4, .25 + .6 * scene / cuts.length);
            }
            if (p.bell) for (const [k, n] of [[[0, 3]], [[.5, 2]], [[.5, 1]], []][inBar]) voices.bell(plucks, at + k * beat, notes[n] + 12, p.bell, n % 2 ? .3 : -.3);
            // A steam train: four puffs a beat, the first the heaviest.
            if (p.train) for (let k = 0; k < 4; k++) {
                const f = filter('band', .9);
                fx.play(at + k * beat / 4, .13, (k ? .13 : .24) * (1 - b / 9), -.6 + b * .2, (t) => f(noise(), k % 2 ? 900 : 620) * env(t, .012, .03));
            }
        }
        if (p.train) for (const note of [65, 69, 72, 74]) { // its whistle
            const a = saw(hz(note)), f = filter('low', .9);
            fx.play(start + beat, .75, .035, -.3, (t) => f(a(), 1900) * Math.min(1, t / .05, (.75 - t) / .2));
        }
        if (!last) bars += Math.ceil(beats / 4);
        if (scene) effects.cut(fx, start);
        for (const [when, kind, extra] of events) {
            effects[kind]?.(fx, start + when / 1000, extra);
            if (kind === 'fuse') fuses.push(start + when / 1000);
        }
        start += ms / 1000;
    });

    // The kick pushes the rest down for a moment, and a tripped fuse takes the power out of the music.
    const out = new Bus(length);
    const lows = {l: filter('low'), r: filter('low')};
    const wet = new Bus(length);
    plucks.add(echo(plucks, beat * .75, .38), .4);
    let kick = 0;
    const level = new Float32Array(length);
    for (let i = 0; i < length; i++) {
        const t = i / RATE;
        while (kick + 1 < kicks.length && kicks[kick + 1] <= t) kick++;
        const since = t - (kicks[kick] ?? 1e9);
        level[i] = since >= 0 ? 1 - .5 * Math.exp(-since / .11) : 1;
    }
    // 1 with power, near 0 right after a fuse; the kick is gone with the rest.
    const powerAt = (t) => Math.min(1, ...fuses.map((f) => (t < f ? 1 : Math.max(.12, Math.exp(-(t - f) / .12), Math.min(1, (t - f - .7) / .8)))));
    const cutAt = (t) => Math.min(20000, ...fuses.map((f) => (t < f ? 20000 : 180 * 110 ** Math.min(1, Math.max(0, (t - f - .7) / 1)))));
    for (let i = 0; i < length; i++) {
        const cut = cutAt(i / RATE), power = powerAt(i / RATE);
        for (const side of ['l', 'r']) {
            let v = (music[side][i] + plucks[side][i]) * level[i] + drums[side][i];
            v = cut < 20000 ? lows[side](v, cut) : (lows[side](v, 20000), v);
            out[side][i] = v * power;
            wet[side][i] = music[side][i] * .25 + plucks[side][i] * .5 + drums[side][i] * .06 + fx[side][i] * .3;
        }
    }
    out.add(hall(wet), .3);
    out.add(fx, 1.3);
    // Soft ceiling, and the ends faded.
    for (const side of ['l', 'r']) {
        for (let i = 0; i < length; i++) {
            const t = i / RATE;
            out[side][i] = Math.tanh(out[side][i] * 1.25) * .84 * Math.min(1, t / .02, (total - t) / .9);
        }
    }
    return wav(out);
}
