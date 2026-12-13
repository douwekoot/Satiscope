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
