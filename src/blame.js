// Which FRM endpoint broke processing? When a poll's data makes the analysis throw, core.js asks `blameEndpoint`:
// it runs the same pure steps (summary, health, tips, alerts, map layers, areas, doctor) on fresh engines without each
// endpoint in turn, and names the first one whose absence makes it work. That endpoint is then quarantined in the
// FrmSource and the poll processed without it, so one bad endpoint costs one feature, not the app.

import {analyze, formatSummary, healthOf} from './analysis.js';
import {TipEngine} from './tips.js';
import {AlertEngine} from './alerts.js';
import {liveLayers} from './geometry.js';
import {areasOf, phasesOf, stockList} from './areas.js';
import {Doctor} from './doctor.js';
import {VehicleWatch, stationsOf, vehicleSummary} from './vehicles.js';
import {SinkWatch} from './sink.js';

/** Run every processing step on one poll's data. Returns the error it throws, or null. */
export function tryProcess(data, areaOpts = {}) {
    try {
        const summary = analyze([{time: Date.now(), data, errors: {}}]);
        summary.vehicles = vehicleSummary(new VehicleWatch().update(data, Date.now()));
        stationsOf(data);
        new SinkWatch().update(data, Date.now());
        formatSummary(summary);
        healthOf(summary, {paused: false, world: null});
        new TipEngine().update(summary);
        new AlertEngine().update(summary, {paused: false});
        const live = liveLayers(data);
        const areas = areasOf(live, {circuits: data.getPower, switches: data.getSwitches, elevators: data.getElevators}, areaOpts);
        stockList(areas, areaOpts);
        phasesOf(areaOpts);
        new Doctor({persistMs: 0}).update(data, areas, {paused: false, now: Date.now()});
        return null;
    } catch (e) {
        return e;
    }
}

/**
 * Find the endpoint whose data breaks processing.
 * Returns null when the data processes fine, else { endpoint, error }: `endpoint` is null when no single endpoint is
 * to blame (the poll is then skipped and the last good state kept).
 */
export function blameEndpoint(data, areaOpts = {}) {
    const error = tryProcess(data, areaOpts);
    if (!error) return null;
    for (const endpoint of Object.keys(data)) {
        const rest = {...data};
        delete rest[endpoint];
        if (!tryProcess(rest, areaOpts)) return {endpoint, error};
    }
    return {endpoint: null, error};
}
