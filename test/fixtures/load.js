// Loads the captured FRM fixtures. Fresh deep copies on every call.
import {readFileSync} from 'node:fs';

const NAMES = [
    'getPower', 'getProdStats', 'getFactory', 'getGenerators',
    'getStorageInv', 'getTrains', 'getTrainStation', 'getPlayer',
    'getVehicles', 'getDrone', 'getDroneStation', 'getTruckStation', 'getResourceSink',
];

export function loadFixtures() {
    const out = {};
    for (const n of NAMES) out[n] = JSON.parse(readFileSync(new URL(`./${n}.json`, import.meta.url), 'utf8'));
    return out;
}

export function makeSnapshot(data = loadFixtures(), time = 0) {
    return {time, durationMs: 0, data, errors: {}};
}
