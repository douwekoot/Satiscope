// The figures the history keeps (src/history.js). No Node imports: the satiscope.app viewer reads them too.

// Metric -> how a bucket of samples is combined. 'max' for incident counters so a short blip is not averaged away.
export const METRICS = {
    powerUsedMW: 'avg',
    powerCapacityMW: 'avg',
    powerMaxMW: 'avg', // max consumption: what every machine would draw at full speed
    batteryPct: 'avg',
    fuseTripped: 'max',
    machinesTotal: 'avg',
    machinesProducing: 'avg',
    machinesPaused: 'avg',
    machinesBlocked: 'avg',
    machinesIdle: 'avg',
    machinesUnpowered: 'avg',
    generatorsTotal: 'avg',
    storageFull: 'avg',
    storageTotal: 'avg',
    trainsMoving: 'avg',
    trainsTotal: 'avg',
    trainsDerailed: 'max',
    trainsStuck: 'max',
    topItem: 'top', // item with the largest net rate (either sign) in the bucket
    topItemNetPerMin: 'top',
};
