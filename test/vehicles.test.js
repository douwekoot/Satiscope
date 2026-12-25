import {test} from 'node:test';
import assert from 'node:assert/strict';
import {VehicleWatch, stationsOf, vehiclesOf, vehicleSummary} from '../src/vehicles.js';
import {SinkWatch} from '../src/sink.js';
import {loadFixtures} from './fixtures/load.js';

test('vehiclesOf numbers vehicles per type and reads fuel, route and cargo', () => {
    const list = vehiclesOf(loadFixtures());
    assert.deepEqual(list.map((v) => v.name).sort(), ['Drone 1', 'Drone 2', 'Tractor 1', 'Truck 1', 'Truck 2', 'Truck 3']);
    const t = list.find((v) => v.name === 'Truck 1');
    assert.equal(t.route, 'Iron Mine → Smelter');
    assert.equal(t.fuelPct, 82);
    assert.equal(t.cargo[0].name, 'Iron Ore');
});

test('VehicleWatch: stuck after stuckSec, no fuel at once, round trip from the stop index', () => {
    const fx = loadFixtures();
    const w = new VehicleWatch({stuckSec: 60});
    let list = w.update(fx, 0);
    assert.equal(list.find((v) => v.name === 'Truck 3').state, 'nofuel');
    assert.equal(list.find((v) => v.name === 'Tractor 1').state, 'docked'); // not yet long enough
    w.update(fx, 30000);
    list = w.update(fx, 61000);
    assert.equal(list.find((v) => v.name === 'Tractor 1').state, 'stuck');
    assert.equal(list.find((v) => v.name === 'Truck 2').state, 'docked');
    assert.equal(vehicleSummary(list).stuck.length, 1);
    const at = (t, idx) => {
        const d = structuredClone(fx);
        d.getVehicles[0].NextStopIndex = idx;
        return w.update(d, t).find((v) => v.name === 'Truck 1');
    };
    at(70000, 1); at(80000, 0); at(90000, 1);
    assert.equal(at(100000, 0).roundTripMs, 20000);
});

test('SinkWatch works out points per minute and the time to the next coupon', () => {
    const w = new SinkWatch();
    const at = (t, total) => w.update({getResourceSink: [{TotalPoints: total, NumCoupon: 2, Percent: 10, PointsToCoupon: 100000}]}, t);
    assert.equal(at(0, 1000).perMin, null);
    const s = at(60000, 11000);
    assert.equal(s.perMin, 10000);
    assert.equal(s.etaMin, 10);
    assert.equal(w.update({}, 70000), null);
});

test('stationsOf reads drone ports and truck stations', () => {
    const {dronePorts, truckStations} = stationsOf(loadFixtures());
    const arlanda = dronePorts.find((p) => p.name === 'Arlanda');
    assert.equal(arlanda.paired, 'Kiruna');
    assert.equal(arlanda.fuelName, 'Packaged Fuel');
    assert.equal(arlanda.fuelPct, 88);
    assert.equal(arlanda.outPerMin, 93.8);
    assert.equal(arlanda.roundTripSec, 128);
    const [mine, smelter] = truckStations;
    assert.equal(mine.mode, null);
    assert.equal(mine.fuelAmount, 171);
    assert.equal(smelter.transferring, true);
    assert.equal(smelter.fuelPct, 0);
});

test('a drone has no fuel when its home port is empty and it is not flying', () => {
    const data = loadFixtures();
    const drone = () => vehiclesOf(data).find((v) => v.type === 'Drone' && v.home === 'Kiruna');
    assert.equal(drone().hasFuel, true);
    assert.equal(drone().fuelPct, 41);
    data.getDroneStation[1].FuelInventory = [];
    assert.equal(drone().hasFuel, false);
    assert.equal(drone().fuelPct, 0);
    data.getDrone[1].CurrentFlyingMode = 'Flying';
    assert.equal(drone().hasFuel, true);
    delete data.getDroneStation;
    data.getDrone[1].CurrentFlyingMode = 'None';
    assert.equal(drone().hasFuel, true); // unknown port: not reported
});

test('paused time and time without polls are not standing still, nor part of the Sink rate', () => {
    const fx = loadFixtures();
    const w = new VehicleWatch({stuckSec: 60});
    const tractor = (t, opts) => w.update(fx, t, opts).find((v) => v.name === 'Tractor 1');
    tractor(0);
    tractor(10000);
    for (let t = 20000; t <= 320000; t += 10000) assert.equal(tractor(t, {paused: true}).state, 'docked');
    assert.equal(tractor(330000).stuckSec, 20);
    assert.equal(tractor(330000 + 3600000).stuckSec, 20); // game closed for an hour

    const s = new SinkWatch();
    const sink = (t, total, paused = false) => s.update({getResourceSink: [{TotalPoints: total, PointsToCoupon: 1000}]}, t, {paused});
    let t = 0, total = 0;
    for (; t <= 200000; t += 10000) sink(t, total += 1000);
    for (; t <= 500000; t += 10000) sink(t, total, true);
    let last;
    for (; t <= 700000; t += 10000) last = sink(t, total += 1000);
    assert.ok(Math.abs(last.perMin - 6000) < 300, `${last.perMin}`);
    assert.equal(last.dropPct, null);
    assert.equal(sink(t + 3600000, total + 9e6).perMin, null, 'nothing is measured across a closed game');
});

test('SinkWatch: no rate before 30 s, a fall in the newer half is named, and old samples leave the window', () => {
    const w = new SinkWatch();
    const at = (t, total) => w.update({getResourceSink: [{TotalPoints: total, PointsToCoupon: 50000}]}, t);
    at(0, 0);
    assert.equal(at(25000, 2500).perMin, null);
    assert.equal(at(30000, 3000).perMin, 6000);
    // 6000/min up to 2 min, then 3000/min: half as fast.
    let s;
    for (let t = 60000; t <= 120000; t += 30000) s = at(t, t / 10);
    for (let t = 150000; t <= 240000; t += 30000) s = at(t, 12000 + (t - 120000) / 20);
    assert.equal(s.dropPct, 50);
    assert.equal(s.etaMin, Math.round(50000 / s.perMin));
    for (let t = 270000; t <= 900000; t += 30000) s = at(t, 12000 + (t - 120000) / 20);
    assert.equal(s.perMin, 3000);
    assert.equal(s.dropPct, null);
    assert.equal(s.series[0][0], 330000, 'ten minutes are kept: the oldest sample is at 300 s');
    assert.deepEqual(at(930000, 10).series, [], 'a lower total is a new world: start over');
});
