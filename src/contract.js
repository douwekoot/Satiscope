// Machine-readable contract for every FRM endpoint Satiscope reads, plus a pure validator `checkAnswer(endpoint, json)`.
// Describes only the fields Satiscope actually reads (not everything FRM returns). Used to specify what our own mod
// (mod/SatiscopeLink) must output and to test mod and FRM answers against the same schema.
// Pure and read-only: never called from live polling; sanitize() in src/source.js stays untouched.

const field = (path, type, unit, unitSource, required, nullable, readers, extra = {}) => ({
    path,
    type,
    unit,
    unitSource,
    required,
    nullable,
    readers,
    ...extra,
});

const locXY = (readers, {required = true, unproven = false} = {}) => [
    field('location', 'object', 'none', 'seen in code', required, false, readers, unproven ? {unproven: true} : {}),
    field('location.x', 'number', 'cm', 'seen in code', true, false, readers, unproven ? {unproven: true} : {}),
    field('location.y', 'number', 'cm', 'seen in code', true, false, readers, unproven ? {unproven: true} : {}),
];

const locXYZ = (readers, {required = true, zRequired = false, unproven = false} = {}) => [
    ...locXY(readers, {required, unproven}),
    field('location.z', 'number', 'cm', 'seen in code', zRequired, false, readers, unproven ? {unproven: true} : {}),
];

const stackFields = (prefix, readers, {type = 'array', required = false, unproven = false, withMax = true} = {}) => [
    field(prefix, type, 'none', 'seen in code', required, false, readers, unproven ? {unproven: true} : {}),
    field(`${prefix}[].Name`, 'string', 'none', 'seen in code', false, true, readers, unproven ? {unproven: true} : {}),
    field(`${prefix}[].Amount`, 'number', 'items or m3', 'seen in code', false, false, readers, {
        note: 'Solids as item count (summed across slots by FRM); fluids in m3.',
        ...(unproven ? {unproven: true} : {}),
    }),
    ...(withMax ? [field(`${prefix}[].MaxAmount`, 'number', 'items or m3', 'seen in code', false, false, readers, {
        note: 'One stack size (items for solids, 50 m3 per slot for fluids).',
        ...(unproven ? {unproven: true} : {}),
    })] : []),
];

const powerInfoFields = (readers, {full = true, unproven = false} = {}) => [
    field('PowerInfo', 'object', 'none', 'seen in code', false, true, readers, unproven ? {unproven: true} : {}),
    field('PowerInfo.CircuitID', 'number', 'none', 'seen in code', false, false, readers, {
        note: 'Game circuit id; -1 when unwired.',
        ...(unproven ? {unproven: true} : {}),
    }),
    ...(full ? [
        field('PowerInfo.CircuitGroupID', 'number', 'none', 'seen in code', false, false, readers, {
            note: 'Joined circuit group id; -1 when unwired.',
            ...(unproven ? {unproven: true} : {}),
        }),
        field('PowerInfo.PowerConsumed', 'number', 'MW', 'seen in code', false, false, readers, unproven ? {unproven: true} : {}),
        field('PowerInfo.MaxPowerConsumed', 'number', 'MW', 'seen in code', false, false, readers, unproven ? {unproven: true} : {}),
    ] : []),
];

const splineEndpoint = (readers, extra = []) => ({
    shape: 'list',
    category: 'static',
    fixture: 'none',
    requireLine: true,
    fields: [
        field('ID', 'string', 'none', 'seen in code', true, false, readers, {note: 'Actor name matching save instanceName without Persistent_Level:PersistentLevel. prefix.'}),
        field('Name', 'string', 'none', 'seen in code', false, true, readers),
        field('SplineData', 'array-or-json-string', 'none', 'seen in code', false, true, readers, {
            note: 'Preferred polyline points (>= 2); fallback is location0 and location1.',
        }),
        field('SplineData[].x', 'number', 'cm', 'seen in code', true, false, readers),
        field('SplineData[].y', 'number', 'cm', 'seen in code', true, false, readers),
        field('SplineData[].z', 'number', 'cm', 'seen in code', false, false, readers),
        field('location0', 'object', 'none', 'seen in code', false, true, readers),
        field('location0.x', 'number', 'cm', 'seen in code', true, false, readers),
        field('location0.y', 'number', 'cm', 'seen in code', true, false, readers),
        field('location0.z', 'number', 'cm', 'seen in code', false, false, readers),
        field('location1', 'object', 'none', 'seen in code', false, true, readers),
        field('location1.x', 'number', 'cm', 'seen in code', true, false, readers),
        field('location1.y', 'number', 'cm', 'seen in code', true, false, readers),
        field('location1.z', 'number', 'cm', 'seen in code', false, false, readers),
        ...extra,
    ],
});

/** Machine-readable schema per FRM endpoint (all 17 fast endpoints and 11 static map layers). */
export const CONTRACT = {
    getPower: {
        shape: 'list',
        category: 'fast',
        fixture: 'recorded',
        fields: [
            field('CircuitGroupID', 'number', 'none', 'seen in a fixture', true, false, ['src/analysis.js', 'src/areas.js']),
            field('PowerProduction', 'number', 'MW', 'seen in code', true, false, ['src/analysis.js', 'src/powercause.js']),
            field('PowerConsumed', 'number', 'MW', 'seen in code', true, false, ['src/analysis.js']),
            field('PowerCapacity', 'number', 'MW', 'seen in code', true, false, ['src/analysis.js', 'src/powercause.js']),
            field('PowerMaxConsumed', 'number', 'MW', 'seen in code', true, false, ['src/analysis.js']),
            field('FuseTriggered', 'boolean', 'none', 'seen in a fixture', true, false, ['src/analysis.js']),
            field('BatteryPercent', 'number', 'percent (0-100)', 'seen in code', false, false, ['src/analysis.js', 'src/powercause.js']),
            field('BatteryCapacity', 'number', 'MWh', 'seen in code', false, false, ['src/analysis.js', 'src/areas.js']),
            field('BatteryInput', 'number', 'MW', 'seen in code', false, false, ['src/analysis.js']),
            field('BatteryOutput', 'number', 'MW', 'seen in code', false, false, ['src/analysis.js']),
            field('BatteryTimeEmpty', 'string', 'HH:MM:SS', 'seen in a fixture', false, true, ['src/analysis.js', 'src/alerts.js']),
            field('AssociatedCircuits', 'array', 'none', 'seen in a fixture', false, false, ['src/analysis.js', 'src/areas.js', 'src/powercause.js'], {
                note: 'Game circuit ids joined in this circuit group.',
            }),
            field('AssociatedCircuits[]', 'number', 'none', 'seen in a fixture', false, false, ['src/analysis.js', 'src/areas.js', 'src/powercause.js']),
        ],
    },
    getProdStats: {
        shape: 'list',
        category: 'fast',
        fixture: 'recorded',
        fields: [
            field('Name', 'string', 'none', 'seen in a fixture', true, false, ['src/analysis.js', 'src/geometry.js', 'src/doctor.js', 'src/serverwatch.js', 'src/demolines.js']),
            field('ClassName', 'string', 'none', 'seen in a fixture', false, true, ['src/analysis.js']),
            field('CurrentProd', 'number', 'per min', 'seen in code', true, false, ['src/analysis.js', 'src/geometry.js', 'src/doctor.js', 'src/serverwatch.js', 'src/demolines.js'], {
                note: 'Items/min for solids, m3/min for fluids.',
            }),
            field('MaxProd', 'number', 'per min', 'seen in code', true, false, ['src/geometry.js', 'src/demolines.js'], {
                note: 'Items/min for solids, m3/min for fluids.',
            }),
            field('CurrentConsumed', 'number', 'per min', 'seen in code', true, false, ['src/analysis.js', 'src/geometry.js', 'src/doctor.js', 'src/serverwatch.js']),
            field('MaxConsumed', 'number', 'per min', 'seen in code', true, false, ['src/geometry.js', 'src/doctor.js']),
            field('Type', 'string', 'none', 'seen in a fixture', false, true, ['src/doctor.js'], {
                note: 'Solid, Liquid or Gas; non-Solid marks fluids in Doctor.',
            }),
        ],
    },
    getFactory: {
        shape: 'list',
        category: 'fast',
        fixture: 'recorded',
        fields: [
            field('ID', 'string', 'none', 'seen in a fixture', true, false, ['src/analysis.js', 'src/geometry.js', 'src/doctor.js'], {
                note: 'Actor name matching save instanceName without Persistent_Level:PersistentLevel. prefix.',
            }),
            field('Name', 'string', 'none', 'seen in a fixture', true, false, ['src/analysis.js', 'src/geometry.js', 'src/doctor.js']),
            ...locXYZ(['src/geometry.js', 'src/doctor.js']),
            field('Recipe', 'string', 'none', 'seen in a fixture', false, true, ['src/analysis.js', 'src/geometry.js', 'src/doctor.js', 'src/recipes.js']),
            field('production', 'array-or-json-string', 'none', 'seen in a fixture', false, false, ['src/geometry.js', 'src/doctor.js', 'src/recipes.js']),
            field('production[].Name', 'string', 'none', 'seen in a fixture', false, true, ['src/geometry.js', 'src/doctor.js', 'src/recipes.js']),
            field('production[].CurrentProd', 'number', 'per min', 'seen in code', false, false, ['src/doctor.js']),
            field('production[].MaxProd', 'number', 'per min', 'seen in code', false, false, ['src/geometry.js', 'src/doctor.js', 'src/recipes.js']),
            field('ingredients', 'array-or-json-string', 'none', 'seen in a fixture', false, false, ['src/geometry.js', 'src/doctor.js', 'src/recipes.js']),
            field('ingredients[].Name', 'string', 'none', 'seen in a fixture', false, true, ['src/geometry.js', 'src/doctor.js', 'src/recipes.js']),
            field('ingredients[].CurrentConsumed', 'number', 'per min', 'seen in code', false, false, ['src/doctor.js']),
            field('ingredients[].MaxConsumed', 'number', 'per min', 'seen in code', false, false, ['src/geometry.js', 'src/doctor.js', 'src/recipes.js']),
            ...stackFields('InputInventory', ['src/doctor.js']),
            ...stackFields('OutputInventory', ['src/analysis.js', 'src/geometry.js', 'src/doctor.js']),
            field('Productivity', 'number', 'percent (0-100)', 'seen in code', true, false, ['src/analysis.js', 'src/geometry.js', 'src/doctor.js']),
            field('ManuSpeed', 'number', 'percent (0-250)', 'seen in code', false, false, ['src/geometry.js', 'src/doctor.js', 'src/recipes.js']),
            field('IsConfigured', 'boolean', 'none', 'seen in a fixture', true, false, ['src/analysis.js', 'src/geometry.js', 'src/doctor.js']),
            field('IsProducing', 'boolean', 'none', 'seen in a fixture', true, false, ['src/analysis.js', 'src/geometry.js', 'src/doctor.js', 'src/powercause.js', 'src/serverwatch.js']),
            field('IsPaused', 'boolean', 'none', 'seen in a fixture', true, false, ['src/analysis.js', 'src/geometry.js', 'src/doctor.js', 'src/powercause.js']),
            ...powerInfoFields(['src/analysis.js', 'src/geometry.js', 'src/doctor.js', 'src/powercause.js']),
        ],
    },
    getExtractor: {
        shape: 'list',
        category: 'fast',
        fixture: 'none',
        fields: [
            field('ID', 'string', 'none', 'seen in code', true, false, ['src/geometry.js', 'src/doctor.js'], {
                note: 'Actor name matching save instanceName without Persistent_Level:PersistentLevel. prefix.',
            }),
            field('Name', 'string', 'none', 'seen in code', true, false, ['src/geometry.js', 'src/doctor.js']),
            ...locXYZ(['src/geometry.js', 'src/doctor.js']),
            field('Recipe', 'string', 'none', 'seen in code', false, true, ['src/geometry.js']),
            field('production', 'array-or-json-string', 'none', 'seen in code', false, false, ['src/geometry.js']),
            field('production[].Name', 'string', 'none', 'seen in code', false, true, ['src/geometry.js']),
            field('production[].CurrentProd', 'number', 'per min', 'seen in code', false, false, ['src/geometry.js']),
            field('production[].MaxProd', 'number', 'per min', 'seen in code', false, false, ['src/geometry.js']),
            ...stackFields('OutputInventory', ['src/geometry.js', 'src/doctor.js']),
            field('Productivity', 'number', 'percent (0-100)', 'seen in code', true, false, ['src/geometry.js']),
            field('ManuSpeed', 'number', 'percent (0-250)', 'seen in code', false, false, ['src/geometry.js']),
            field('PowerShards', 'number', 'count', 'seen in code', false, false, ['src/geometry.js']),
            field('IsConfigured', 'boolean', 'none', 'seen in code', true, false, ['src/geometry.js']),
            field('IsProducing', 'boolean', 'none', 'seen in code', true, false, ['src/geometry.js', 'src/powercause.js']),
            field('IsPaused', 'boolean', 'none', 'seen in code', true, false, ['src/geometry.js', 'src/powercause.js']),
            ...powerInfoFields(['src/geometry.js', 'src/doctor.js', 'src/powercause.js']),
        ],
    },
    getGenerators: {
        shape: 'list',
        category: 'fast',
        fixture: 'recorded',
        fields: [
            field('ID', 'string', 'none', 'seen in a fixture', true, false, ['src/geometry.js', 'src/doctor.js']),
            field('Name', 'string', 'none', 'seen in a fixture', true, false, ['src/geometry.js', 'src/fuel.js', 'src/doctor.js']),
            ...locXYZ(['src/geometry.js', 'src/doctor.js']),
            field('IsPaused', 'boolean', 'none', 'seen in a fixture', false, false, ['src/fuel.js']),
            field('LoadPercentage', 'number', 'percent (0-100)', 'seen in a fixture', true, false, ['src/geometry.js', 'src/fuel.js', 'src/doctor.js']),
            field('CurrentPotential', 'number', 'percent (0-250)', 'seen in a fixture', false, false, ['src/fuel.js', 'src/doctor.js']),
            field('ProductionCapacity', 'number', 'MW', 'seen in a fixture', true, false, ['src/geometry.js', 'src/fuel.js', 'src/doctor.js']),
            field('DefaultProductionCapacity', 'number', 'MW', 'seen in a fixture', false, false, ['src/doctor.js']),
            field('PowerProductionPotential', 'number', 'MW', 'seen in a fixture', false, false, ['src/doctor.js']),
            field('FuelResource', 'string', 'none', 'seen in a fixture', false, true, ['src/fuel.js'], {
                note: 'Fuel form in FRM (Solid, Liquid, Gas, Geothermal); item name in savesource.js.',
            }),
            field('Supplement', 'object', 'none', 'seen in a fixture', false, true, ['src/fuel.js', 'src/doctor.js']),
            field('Supplement.Name', 'string', 'none', 'seen in a fixture', false, true, ['src/fuel.js', 'src/doctor.js']),
            field('Supplement.CurrentConsumed', 'number', 'm3/min', 'seen in a fixture', false, false, ['src/fuel.js']),
            field('Supplement.MaxConsumed', 'number', 'm3/min', 'seen in a fixture', false, false, ['src/fuel.js', 'src/doctor.js']),
            field('Supplement.Amount', 'number', 'm3', 'seen in a fixture', false, false, ['src/doctor.js']),
            field('Supplement.Capacity', 'number', 'm3', 'seen in a fixture', false, false, ['src/doctor.js']),
            field('NuclearWarning', 'string', 'none', 'seen in a fixture', false, true, ['src/doctor.js']),
            field('AvailableFuel', 'array-or-json-string', 'none', 'seen in a fixture', false, false, ['src/fuel.js']),
            field('AvailableFuel[].Name', 'string', 'none', 'seen in a fixture', false, true, ['src/fuel.js']),
            field('AvailableFuel[].Amount', 'number', 'MJ', 'seen in code', false, false, ['src/fuel.js'], {
                note: 'Energy per item in MJ (Coal 300, Wood 100, Leaves 15).',
            }),
            ...stackFields('FuelInventory', ['src/fuel.js', 'src/doctor.js'], {type: 'array-or-json-string'}),
            ...stackFields('WasteInventory', ['src/doctor.js']),
            ...powerInfoFields(['src/geometry.js', 'src/doctor.js'], {full: false}),
        ],
    },
    getStorageInv: {
        shape: 'list',
        category: 'fast',
        fixture: 'recorded',
        fields: [
            field('ID', 'string', 'none', 'seen in a fixture', true, false, ['src/analysis.js', 'src/geometry.js', 'src/areas.js']),
            field('Name', 'string', 'none', 'seen in a fixture', true, false, ['src/analysis.js', 'src/geometry.js']),
            ...locXYZ(['src/geometry.js']),
            ...stackFields('Inventory', ['src/analysis.js', 'src/geometry.js', 'src/areas.js'], {type: 'array-or-json-string', required: true}),
            field('Slots', 'number', 'count', 'seen in a fixture', false, false, ['src/analysis.js', 'src/geometry.js']),
            field('SlotsUsed', 'number', 'count', 'seen in a fixture', false, false, ['src/analysis.js', 'src/geometry.js']),
        ],
    },
    getTrains: {
        shape: 'list',
        category: 'fast',
        fixture: 'recorded',
        fields: [
            field('ID', 'string', 'none', 'seen in a fixture', true, false, ['src/analysis.js', 'src/geometry.js', 'src/trainnames.js']),
            field('Name', 'string', 'none', 'seen in a fixture', true, false, ['src/analysis.js', 'src/geometry.js', 'src/trainnames.js']),
            ...locXY(['src/geometry.js']),
            field('ForwardSpeed', 'number', 'km/h', 'seen in a fixture', false, false, ['src/analysis.js', 'src/geometry.js']),
            field('TrainStation', 'string', 'none', 'seen in a fixture', false, true, ['src/analysis.js', 'src/geometry.js']),
            field('Derailed', 'boolean', 'none', 'seen in a fixture', false, false, ['src/analysis.js', 'src/geometry.js']),
            field('PendingDerail', 'boolean', 'none', 'seen in a fixture', false, false, ['src/analysis.js', 'src/geometry.js']),
            field('Status', 'string', 'none', 'seen in a fixture', false, true, ['src/analysis.js', 'src/geometry.js']),
            field('Docking', 'string', 'none', 'seen in a fixture', false, true, ['src/analysis.js', 'src/geometry.js'], {
                note: 'TDS_None when not docked; e.g. TDS_Docked.',
            }),
            field('TimeTable', 'array', 'none', 'seen in a fixture', false, false, ['src/geometry.js']),
            field('TimeTable[].StationName', 'string', 'none', 'seen in a fixture', false, true, ['src/geometry.js']),
        ],
    },
    getTrainStation: {
        shape: 'list',
        category: 'fast',
        fixture: 'recorded',
        fields: [
            field('ID', 'string', 'none', 'seen in a fixture', true, false, ['src/geometry.js']),
            field('Name', 'string', 'none', 'seen in a fixture', true, false, ['src/geometry.js']),
            ...locXY(['src/geometry.js']),
        ],
    },
    getPlayer: {
        shape: 'list',
        category: 'fast',
        fixture: 'recorded',
        fields: [
            field('ID', 'string', 'none', 'seen in a fixture', true, false, ['src/geometry.js']),
            field('Name', 'string', 'none', 'seen in a fixture', true, false, ['src/geometry.js', 'src/players.js']),
            ...locXY(['src/geometry.js']),
            field('location.rotation', 'number', 'degrees', 'seen in a fixture', false, false, ['src/geometry.js']),
            field('Online', 'boolean', 'none', 'seen in a fixture', true, false, ['src/geometry.js', 'src/players.js']),
            field('PlayerHP', 'number', 'HP (0-100)', 'seen in a fixture', false, false, ['src/geometry.js']),
            field('Dead', 'boolean', 'none', 'seen in a fixture', false, false, ['src/geometry.js']),
            field('Speed', 'number', 'unknown', 'unknown', false, false, ['src/geometry.js'], {
                note: '0 in the recorded fixture and not labelled with a unit in code.',
            }),
            ...stackFields('Inventory', ['src/geometry.js'], {withMax: false}),
        ],
    },
    getElevators: {
        shape: 'list',
        category: 'fast',
        fixture: 'none',
        fields: [
            field('ID', 'string', 'none', 'seen in code', false, false, ['src/savesource.js']),
            field('Name', 'string', 'none', 'seen in code', false, true, ['src/savesource.js']),
            ...locXYZ(['src/areas.js'], {zRequired: true}),
            field('FloorStops', 'array', 'none', 'seen in code', true, false, ['src/areas.js']),
            field('FloorStops[].Name', 'string', 'none', 'seen in code', false, true, ['src/areas.js']),
            field('FloorStops[].Height', 'number', 'cm', 'seen in code', true, false, ['src/areas.js'], {
                note: 'Height relative to the elevator location.z in cm.',
            }),
        ],
    },
    getSwitches: {
        shape: 'list',
        category: 'fast',
        fixture: 'none',
        fields: [
            field('ID', 'string', 'none', 'seen in code', true, false, ['src/geometry.js']),
            field('Name', 'string', 'none', 'seen in code', false, true, ['src/geometry.js', 'src/powercause.js']),
            field('ClassName', 'string', 'none', 'seen in code', false, true, ['src/geometry.js']),
            ...locXY(['src/geometry.js', 'src/areas.js']),
            field('SwitchTag', 'string', 'none', 'seen in code', false, true, ['src/geometry.js', 'src/powercause.js']),
            field('Priority', 'number', 'none', 'seen in code', false, false, ['src/geometry.js'], {
                note: 'Priority group (>= 0), or -1 on regular power switches.',
            }),
            field('IsOn', 'boolean', 'none', 'seen in code', true, false, ['src/geometry.js', 'src/powercause.js']),
            field('Primary', 'number', 'none', 'seen in code', false, true, ['src/geometry.js', 'src/powercause.js'], {
                note: 'Circuit id on side A (-1 when unwired).',
            }),
            field('Secondary', 'number', 'none', 'seen in code', false, true, ['src/geometry.js', 'src/powercause.js'], {
                note: 'Circuit id on side B (-1 when unwired).',
            }),
        ],
    },
    getSessionInfo: {
        shape: 'object-or-list',
        category: 'fast',
        fixture: 'none',
        fields: [
            field('SessionName', 'string', 'none', 'seen in code', true, true, ['src/poller.js', 'src/core.js', 'src/server.js', 'src/serverfeed.js', 'src/autostart.js']),
            field('IsPaused', 'boolean', 'none', 'seen in code', true, false, ['src/core.js']),
        ],
    },
    getVehicles: {
        shape: 'list',
        category: 'fast',
        fixture: 'from-docs',
        unproven: true,
        fields: [
            field('ID', 'string', 'none', 'from FRM docs', true, false, ['src/vehicles.js'], {unproven: true}),
            field('Name', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('ClassName', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            ...locXY(['src/vehicles.js'], {unproven: true}),
            field('PathName', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('Route', 'array', 'none', 'from FRM docs', false, false, ['src/vehicles.js'], {unproven: true}),
            field('Route[].Name', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('NextStop', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('NextStopIndex', 'number', 'none', 'from FRM docs', false, false, ['src/vehicles.js'], {unproven: true}),
            field('IsCurrentlyDocking', 'boolean', 'none', 'from FRM docs', false, false, ['src/vehicles.js'], {unproven: true}),
            field('AutoPilotStatus', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('Driver', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('ForwardSpeed', 'number', 'km/h', 'from FRM docs', false, false, ['src/vehicles.js'], {unproven: true}),
            field('Airborne', 'boolean', 'none', 'from FRM docs', false, false, ['src/vehicles.js'], {unproven: true}),
            field('Autopilot', 'boolean', 'none', 'from FRM docs', false, false, ['src/vehicles.js'], {unproven: true}),
            field('HasFuel', 'boolean', 'none', 'from FRM docs', false, false, ['src/vehicles.js'], {unproven: true}),
            field('FuelConsumption', 'number', 'MW/cm (autopilot) or MW (manual)', 'from game headers', false, false, ['src/vehicles.js'], {
                unproven: true,
                note: 'From FGWheeledVehicle.h: GetAutopilotFuelConsumption() in MW per cm (default 0.05) when Autopilot is true, GetManualFuelConsumption() in MW when manual.',
            }),
            ...stackFields('Inventory', ['src/vehicles.js'], {unproven: true}),
            ...stackFields('FuelInventory', ['src/vehicles.js'], {unproven: true}),
        ],
    },
    getDrone: {
        shape: 'list',
        category: 'fast',
        fixture: 'from-docs',
        unproven: true,
        fields: [
            field('ID', 'string', 'none', 'from FRM docs', true, false, ['src/vehicles.js'], {unproven: true}),
            field('Name', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            ...locXY(['src/vehicles.js'], {unproven: true}),
            field('HomeStation', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('PairedStation', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('HasPairedStation', 'boolean', 'none', 'from FRM docs', false, false, ['src/vehicles.js'], {unproven: true}),
            field('CurrentDestination', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('FlyingSpeed', 'number', 'km/h', 'from FRM docs', false, false, ['src/vehicles.js'], {unproven: true}),
            field('CurrentFlyingMode', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            ...stackFields('Inventory', ['src/vehicles.js'], {unproven: true}),
        ],
    },
    getDroneStation: {
        shape: 'list',
        category: 'fast',
        fixture: 'from-docs',
        unproven: true,
        fields: [
            field('ID', 'string', 'none', 'from FRM docs', true, false, ['src/vehicles.js'], {unproven: true}),
            field('Name', 'string', 'none', 'from FRM docs', true, false, ['src/vehicles.js'], {unproven: true}),
            ...locXY(['src/vehicles.js'], {unproven: true}),
            field('PairedStation', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('DroneStatus', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('ActiveFuel', 'object', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('ActiveFuel.FuelName', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('ActiveFuel.EstimatedFuelCostRate', 'number', 'per min', 'from FRM docs', false, false, ['src/vehicles.js'], {unproven: true}),
            field('AvgIncRate', 'number', 'per min', 'from FRM docs', false, false, ['src/vehicles.js'], {unproven: true}),
            field('AvgOutRate', 'number', 'per min', 'from FRM docs', false, false, ['src/vehicles.js'], {unproven: true}),
            field('AvgRndTrip', 'string', 'HH:MM:SS', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            ...stackFields('FuelInventory', ['src/vehicles.js'], {unproven: true}),
            ...stackFields('InputInventory', ['src/vehicles.js'], {unproven: true}),
            ...stackFields('OutputInventory', ['src/vehicles.js'], {unproven: true}),
        ],
    },
    getTruckStation: {
        shape: 'list',
        category: 'fast',
        fixture: 'from-docs',
        unproven: true,
        fields: [
            field('ID', 'string', 'none', 'from FRM docs', true, false, ['src/vehicles.js'], {unproven: true}),
            field('Name', 'string', 'none', 'from FRM docs', true, false, ['src/vehicles.js'], {unproven: true}),
            ...locXY(['src/vehicles.js'], {unproven: true}),
            field('LoadMode', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('StationStatus', 'string', 'none', 'from FRM docs', false, true, ['src/vehicles.js'], {unproven: true}),
            field('TransferRate', 'number', 'items/s', 'from game headers', false, false, ['src/vehicles.js'], {
                unproven: true,
                note: 'From FGBuildableDockingStation.h: GetItemTransferRate() (combined average items per second).',
            }),
            field('MaxTransferRate', 'number', 'stacks/s', 'from game headers', false, false, ['src/vehicles.js'], {
                unproven: true,
                note: 'From FGBuildableDockingStation.h: GetMaximumStackTransferRate() (combined max stacks per second).',
            }),
            field('FuelRate', 'number', 'items/s', 'from game headers', false, false, ['src/vehicles.js'], {
                unproven: true,
                note: 'From FGBuildableDockingStation.h: GetVehicleFuelConsumptionRate() (combined fuel items per second).',
            }),
            ...stackFields('FuelInventory', ['src/vehicles.js'], {unproven: true}),
            ...stackFields('Inventory', ['src/vehicles.js'], {unproven: true}),
        ],
    },
    getResourceSink: {
        shape: 'list',
        category: 'fast',
        fixture: 'from-docs',
        unproven: true,
        fields: [
            field('TotalPoints', 'number', 'points', 'from FRM docs', true, false, ['src/sink.js'], {unproven: true}),
            field('NumCoupon', 'number', 'coupons', 'from FRM docs', true, false, ['src/sink.js'], {unproven: true}),
            field('PointsToCoupon', 'number', 'points', 'from FRM docs', true, false, ['src/sink.js'], {unproven: true}),
            field('Percent', 'number', 'percent (0-100)', 'from FRM docs', false, false, ['src/sink.js'], {unproven: true}),
        ],
    },

    // ---- Static map layers (src/server.js STATIC_ENDPOINTS, src/serverfeed.js) ----
    getBelts: splineEndpoint(['src/geometry.js'], [
        field('ItemsPerMinute', 'number', 'items/min', 'seen in code', false, false, ['src/geometry.js']),
    ]),
    getPipes: splineEndpoint(['src/geometry.js']),
    getTrainRails: splineEndpoint(['src/geometry.js']),
    getHypertube: splineEndpoint(['src/geometry.js']),
    getCables: splineEndpoint(['src/geometry.js']),
    getPowerPoles: {
        shape: 'list',
        category: 'static',
        fixture: 'none',
        fields: [
            field('ID', 'string', 'none', 'seen in code', true, false, ['src/geometry.js']),
            field('Name', 'string', 'none', 'seen in code', false, true, ['src/geometry.js']),
            ...locXYZ(['src/geometry.js']),
        ],
    },
    getResourceNode: {
        shape: 'list',
        category: 'static',
        fixture: 'none',
        fields: [
            field('ID', 'string', 'none', 'seen in code', true, false, ['src/geometry.js']),
            field('Name', 'string', 'none', 'seen in code', true, false, ['src/geometry.js']),
            field('ClassName', 'string', 'none', 'seen in code', false, true, ['src/geometry.js']),
            ...locXY(['src/geometry.js']),
            field('Purity', 'string', 'none', 'seen in code', false, true, ['src/geometry.js'], {note: 'Impure, Normal or Pure.'}),
            field('ResourceForm', 'string', 'none', 'seen in code', false, true, ['src/geometry.js'], {note: 'Solid, Liquid, Gas or Invalid.'}),
            field('NodeType', 'string', 'none', 'seen in code', false, true, ['src/geometry.js'], {note: 'Node, Fracking Core, Fracking Satellite or Geyser.'}),
            field('Exploited', 'boolean', 'none', 'seen in code', false, false, ['src/geometry.js']),
        ],
    },
    getHyperEntrance: {
        shape: 'list',
        category: 'static',
        fixture: 'none',
        fields: [
            field('ID', 'string', 'none', 'seen in code', true, false, ['src/geometry.js']),
            field('Name', 'string', 'none', 'seen in code', false, true, ['src/geometry.js']),
            ...locXY(['src/geometry.js']),
        ],
    },
    getPowerSlug: {
        shape: 'list',
        category: 'static',
        fixture: 'none',
        fields: [
            field('ID', 'string', 'none', 'seen in code', true, false, ['src/geometry.js']),
            field('Name', 'string', 'none', 'seen in code', false, true, ['src/geometry.js']),
            field('ClassName', 'string', 'none', 'seen in code', false, true, ['src/geometry.js'], {
                note: 'BP_Crystal_C, BP_Crystal_mk2_C or BP_Crystal_mk3_C (Name or ClassName identifies tier).',
            }),
            ...locXYZ(['src/geometry.js']),
        ],
    },
    getArtifacts: {
        shape: 'list',
        category: 'static',
        fixture: 'none',
        fields: [
            field('ID', 'string', 'none', 'seen in code', true, false, ['src/geometry.js']),
            field('Name', 'string', 'none', 'seen in code', false, true, ['src/geometry.js']),
            field('ClassName', 'string', 'none', 'seen in code', false, true, ['src/geometry.js'], {
                note: 'BP_WAT1_C (Somersloop) or BP_WAT2_C (Mercer Sphere).',
            }),
            ...locXYZ(['src/geometry.js']),
        ],
    },
    getDropPod: {
        shape: 'list',
        category: 'static',
        fixture: 'none',
        fields: [
            field('ID', 'string', 'none', 'seen in code', true, false, ['src/geometry.js']),
            ...locXYZ(['src/geometry.js']),
            field('Opened', 'boolean', 'none', 'seen in code', false, false, ['src/geometry.js']),
            field('Looted', 'boolean', 'none', 'seen in code', false, false, ['src/geometry.js']),
            field('RequiredItem', 'object', 'none', 'seen in code', false, true, ['src/geometry.js']),
            field('RequiredItem.Name', 'string', 'none', 'seen in code', false, true, ['src/geometry.js']),
            field('RequiredItem.Amount', 'number', 'count', 'seen in code', false, false, ['src/geometry.js']),
            field('RequiredPower', 'number', 'MW', 'seen in code', false, false, ['src/geometry.js']),
        ],
    },
};

export const CONTRACT_ENDPOINTS = Object.keys(CONTRACT);

/**
 * Endpoints served only by our own mod (SatiscopeLink) and not by FRM.
 * Kept separate from CONTRACT so FAST_ENDPOINTS / STATIC_ENDPOINTS / REQUIRED_ENDPOINTS never ask FRM for them.
 */
export const MOD_ONLY_CONTRACT = {
    getProgression: {
        shape: 'object',
        category: 'mod-only',
        fixture: 'none',
        fields: [
            field('SpaceElevator', 'object', 'none', 'from game headers', true, false, ['mod-rest']),
            field('SpaceElevator.CurrentPhase', 'object', 'none', 'from game headers', true, true, ['mod-rest']),
            field('SpaceElevator.CurrentPhase.Number', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('SpaceElevator.CurrentPhase.Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('SpaceElevator.CurrentPhase.LastTier', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('SpaceElevator.TargetPhase', 'object', 'none', 'from game headers', true, true, ['mod-rest']),
            field('SpaceElevator.TargetPhase.Number', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('SpaceElevator.TargetPhase.Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('SpaceElevator.TargetPhase.LastTier', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('SpaceElevator.Completed', 'boolean', 'none', 'from game headers', true, false, ['mod-rest']),
            field('SpaceElevator.Parts', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('SpaceElevator.Parts[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('SpaceElevator.Parts[].Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('SpaceElevator.Parts[].Needed', 'number', 'count', 'from game headers', true, false, ['mod-rest']),
            field('SpaceElevator.Parts[].Delivered', 'number', 'count', 'from game headers', true, false, ['mod-rest']),
            field('SpaceElevator.Parts[].Remaining', 'number', 'count', 'from game headers', true, false, ['mod-rest']),
            field('Hub', 'object', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Hub.HighestTier', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Hub.ActiveMilestone', 'string', 'none', 'from game headers', true, true, ['mod-rest']),
            field('Hub.ShipAtHub', 'boolean', 'none', 'from game headers', false, false, ['mod-rest']),
            field('Hub.ShipReturnSeconds', 'number', 's', 'from game headers', false, false, ['mod-rest']),
            field('Hub.Milestones', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Hub.Milestones[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Hub.Milestones[].Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Hub.Milestones[].Tier', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Hub.Milestones[].State', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Hub.Milestones[].IsActive', 'boolean', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Hub.Milestones[].Cost', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Hub.Milestones[].Cost[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Hub.Milestones[].Cost[].Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Hub.Milestones[].Cost[].Needed', 'number', 'count', 'from game headers', true, false, ['mod-rest']),
            field('Hub.Milestones[].Cost[].PaidOff', 'number', 'count', 'from game headers', true, false, ['mod-rest']),
            field('Hub.Milestones[].Cost[].Remaining', 'number', 'count', 'from game headers', true, false, ['mod-rest']),
            field('Hub.Milestones[].Rewards', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Hub.Milestones[].Rewards[].Type', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Hub.Milestones[].Rewards[].ClassName', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Hub.Milestones[].Rewards[].Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Hub.Milestones[].Rewards[].Amount', 'number', 'count', 'from game headers', false, false, ['mod-rest']),
            field('Mam', 'object', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Activated', 'boolean', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Ongoing', 'object', 'none', 'from game headers', true, true, ['mod-rest']),
            field('Mam.Ongoing.Schematic', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Ongoing.Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Mam.Ongoing.Tree', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Mam.Ongoing.TimeLeftSeconds', 'number', 's', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Ongoing.DurationSeconds', 'number', 's', 'from game headers', false, false, ['mod-rest']),
            field('Mam.CompletedUnclaimed', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.CompletedUnclaimed[]', 'string', 'none', 'from game headers', false, false, ['mod-rest']),
            field('Mam.HardDrives', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.HardDrives[].Id', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.HardDrives[].Choices', 'number', 'count', 'from game headers', true, false, ['mod-rest']),
            field('Mam.HardDrives[].RerollsUsed', 'number', 'count', 'from game headers', false, false, ['mod-rest']),
            field('Mam.HardDrives[].Rewards', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.HardDrives[].Rewards[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.HardDrives[].Rewards[].Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Mam.Trees', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Trees[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Trees[].Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Mam.Trees[].Unlocked', 'boolean', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Trees[].Status', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Trees[].Nodes', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Trees[].Nodes[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Trees[].Nodes[].Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Mam.Trees[].Nodes[].State', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Trees[].Nodes[].DurationSeconds', 'number', 's', 'from game headers', false, false, ['mod-rest']),
            field('Mam.Trees[].Nodes[].Coordinates', 'object', 'none', 'from game headers', true, true, ['mod-rest']),
            field('Mam.Trees[].Nodes[].Coordinates.X', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Trees[].Nodes[].Coordinates.Y', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Trees[].Nodes[].Parents', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Trees[].Nodes[].Parents[].X', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Trees[].Nodes[].Parents[].Y', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Trees[].Nodes[].Cost', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Trees[].Nodes[].Cost[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Mam.Trees[].Nodes[].Cost[].Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Mam.Trees[].Nodes[].Cost[].Amount', 'number', 'count', 'from game headers', true, false, ['mod-rest']),
            field('AlternateRecipes', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('AlternateRecipes[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('AlternateRecipes[].Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('AlternateRecipes[].Tier', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('AlternateRecipes[].Unlocked', 'boolean', 'none', 'from game headers', true, false, ['mod-rest']),
            field('AlternateRecipes[].Available', 'boolean', 'none', 'from game headers', false, false, ['mod-rest']),
            field('AlternateRecipes[].Recipes', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('AlternateRecipes[].Recipes[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('AlternateRecipes[].Recipes[].Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Collectibles', 'object', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Collectibles.Pickups', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Collectibles.Pickups[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Collectibles.Pickups[].Total', 'number', 'count', 'from game headers', true, false, ['mod-rest']),
            field('Collectibles.Pickups[].Remaining', 'number', 'count', 'from game headers', true, false, ['mod-rest']),
            field('Collectibles.Pickups[].Collected', 'number', 'count', 'from game headers', true, false, ['mod-rest']),
            field('Collectibles.DropPods', 'object', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Collectibles.DropPods.Total', 'number', 'count', 'from game headers', true, false, ['mod-rest']),
            field('Collectibles.DropPods.Looted', 'number', 'count', 'from game headers', true, false, ['mod-rest']),
            field('Collectibles.DropPods.Remaining', 'number', 'count', 'from game headers', true, false, ['mod-rest']),
        ],
    },
    getCentralStorage: {
        shape: 'object',
        category: 'mod-only',
        fixture: 'none',
        fields: [
            field('Researched', 'boolean', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Built', 'boolean', 'none', 'from game headers', true, false, ['mod-rest']),
            field('StackLimit', 'number', 'stacks', 'from game headers', false, false, ['mod-rest']),
            field('TimeToUploadSeconds', 'number', 's', 'from game headers', false, false, ['mod-rest']),
            field('Items', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Items[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Items[].Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Items[].Amount', 'number', 'items or m3', 'from game headers', true, false, ['mod-rest'], {
                note: 'Fluids converted from litres by dividing by 1000.',
            }),
            field('Items[].Limit', 'number', 'items or m3', 'from game headers', true, false, ['mod-rest']),
            field('Items[].UploadRate', 'number', 'items/min', 'from game headers', true, false, ['mod-rest'], {
                note: 'Sum of 60 / TimeToUpload across actively uploading Depot containers for this item; 0 when not uploading.',
            }),
        ],
    },
    getFluids: {
        shape: 'object',
        category: 'mod-only',
        fixture: 'none',
        fields: [
            field('Fluids', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Fluids[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Fluids[].Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Fluids[].Form', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Fluids[].Color', 'string', 'hex', 'from game headers', true, false, ['mod-rest']),
            field('Networks', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Networks[].NetworkID', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Networks[].FluidClass', 'string', 'none', 'from game headers', true, true, ['mod-rest']),
            field('Networks[].Form', 'string', 'none', 'from game headers', true, true, ['mod-rest']),
            field('Buffers', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Buffers[].ID', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Buffers[].Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Buffers[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Buffers[].location', 'object', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Buffers[].location.x', 'number', 'cm', 'from game headers', true, false, ['mod-rest']),
            field('Buffers[].location.y', 'number', 'cm', 'from game headers', true, false, ['mod-rest']),
            field('Buffers[].location.z', 'number', 'cm', 'from game headers', true, false, ['mod-rest']),
            field('Buffers[].NetworkID', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Buffers[].FluidClass', 'string', 'none', 'from game headers', true, true, ['mod-rest']),
            field('Buffers[].Content', 'number', 'm3', 'from game headers', true, false, ['mod-rest']),
            field('Buffers[].Capacity', 'number', 'm3', 'from game headers', true, false, ['mod-rest']),
            field('Buffers[].FlowFill', 'number', 'm3/min', 'from game headers', true, false, ['mod-rest'], {note: 'Converted from m3/s (* 60).'}),
            field('Buffers[].FlowDrain', 'number', 'm3/min', 'from game headers', true, false, ['mod-rest'], {note: 'Converted from m3/s (* 60).'}),
            field('Pumps', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Pumps[].ID', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Pumps[].Name', 'string', 'none', 'from game headers', false, true, ['mod-rest']),
            field('Pumps[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Pumps[].location', 'object', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Pumps[].location.x', 'number', 'cm', 'from game headers', true, false, ['mod-rest']),
            field('Pumps[].location.y', 'number', 'cm', 'from game headers', true, false, ['mod-rest']),
            field('Pumps[].location.z', 'number', 'cm', 'from game headers', true, false, ['mod-rest']),
            field('Pumps[].NetworkID', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Pumps[].FluidClass', 'string', 'none', 'from game headers', true, true, ['mod-rest']),
            field('Pumps[].DesignHeadLift', 'number', 'm', 'from game headers', false, false, ['mod-rest']),
            field('Pumps[].MaxHeadLift', 'number', 'm', 'from game headers', true, false, ['mod-rest']),
            field('Pumps[].IndicatorHeadLift', 'number', 'm', 'from game headers', false, false, ['mod-rest']),
            field('Pumps[].IndicatorFlow', 'number', 'm3/min', 'from game headers', false, false, ['mod-rest'], {note: 'Converted from m3/s (* 60).'}),
            field('Pumps[].Powered', 'boolean', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Pumps[].CircuitID', 'number', 'none', 'from game headers', true, false, ['mod-rest'], {note: '-1 when unwired.'}),
            field('Pipes', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Pipes[].ID', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Pipes[].ClassName', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Pipes[].NetworkID', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Pipes[].FluidClass', 'string', 'none', 'from game headers', true, true, ['mod-rest']),
            field('Pipes[].FlowLimit', 'number', 'm3/min', 'from game headers', true, false, ['mod-rest'], {note: 'Converted from m3/s (* 60); 300 Mk.1, 600 Mk.2.'}),
            field('Pipes[].IndicatorFlow', 'number', 'm3/min', 'from game headers', false, false, ['mod-rest'], {note: 'Converted from m3/s (* 60).'}),
            field('Connections', 'array', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Connections[].Id', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Connections[].OwnerID', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Connections[].OwnerClass', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Connections[].Z', 'number', 'cm', 'from game headers', true, false, ['mod-rest']),
            field('Connections[].Direction', 'string', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Connections[].NetworkID', 'number', 'none', 'from game headers', true, false, ['mod-rest']),
            field('Connections[].ConnectedTo', 'string', 'none', 'from game headers', true, true, ['mod-rest']),
            field('Connections[].ConnectedOwnerID', 'string', 'none', 'from game headers', true, true, ['mod-rest']),
        ],
    },
};

export const MOD_ONLY_ENDPOINTS = Object.keys(MOD_ONLY_CONTRACT);

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

function parseArrayOrJson(v) {
    if (Array.isArray(v)) return {ok: true, value: v};
    if (typeof v === 'string') {
        try {
            const parsed = JSON.parse(v);
            if (Array.isArray(parsed)) return {ok: true, value: parsed};
        } catch {
            return {ok: false, actual: 'invalid JSON string'};
        }
        return {ok: false, actual: 'non-array JSON string'};
    }
    return {ok: false, actual: typeOf(v)};
}

function checkType(expected, v) {
    if (expected === 'number') return typeof v === 'number' && Number.isFinite(v) ? null : (typeof v === 'number' ? 'non-finite number' : typeOf(v));
    if (expected === 'string') return typeof v === 'string' ? null : typeOf(v);
    if (expected === 'boolean') return typeof v === 'boolean' ? null : typeOf(v);
    if (expected === 'object') return isPlainObject(v) ? null : typeOf(v);
    if (expected === 'array') return Array.isArray(v) ? null : typeOf(v);
    if (expected === 'array-or-json-string') {
        const p = parseArrayOrJson(v);
        return p.ok ? null : p.actual;
    }
    return `unsupported type ${expected}`;
}

// Walk one spec path against a root object, following `.` and `[]` segments.
// Missing or null intermediate parents are only validated by their own field entry, so optional parents do not cascade errors.
function checkField(obj, prefix, spec, problems) {
    const segments = spec.path.split('.');
    const walk = (cur, idx, curPath) => {
        const seg = segments[idx];
        const isLast = idx === segments.length - 1;
        const isArr = seg.endsWith('[]');
        const key = isArr ? seg.slice(0, -2) : seg;

        if (!isPlainObject(cur)) return;
        const has = Object.hasOwn(cur, key) && cur[key] !== undefined;
        const nextPath = `${curPath}.${key}`;

        if (!has) {
            if (isLast && spec.required) problems.push(`${nextPath}: missing required field`);
            return;
        }
        const val = cur[key];
        if (val === null) {
            if (isLast) {
                if (!spec.nullable) problems.push(`${nextPath}: expected ${spec.type}, got null`);
            }
            return;
        }

        if (isArr) {
            const p = parseArrayOrJson(val);
            if (!p.ok) return; // reported by the parent array field entry
            const items = p.value;
            for (let i = 0; i < items.length; i++) {
                const item = items[i];
                const itemPath = `${nextPath}[${i}]`;
                if (isLast) {
                    if (item === null) {
                        if (!spec.nullable) problems.push(`${itemPath}: expected ${spec.type}, got null`);
                    } else {
                        const bad = checkType(spec.type, item);
                        if (bad) problems.push(`${itemPath}: expected ${spec.type}, got ${bad}`);
                    }
                } else {
                    if (!isPlainObject(item)) {
                        if (item !== null) problems.push(`${itemPath}: expected object, got ${typeOf(item)}`);
                    } else {
                        walk(item, idx + 1, itemPath);
                    }
                }
            }
            return;
        }

        if (isLast) {
            const bad = checkType(spec.type, val);
            if (bad) problems.push(`${nextPath}: expected ${spec.type}, got ${bad}`);
            return;
        }

        if (isPlainObject(val)) walk(val, idx + 1, nextPath);
    };
    walk(obj, 0, prefix);
}

function checkRecord(spec, record, prefix, problems) {
    if (!isPlainObject(record)) {
        problems.push(`${prefix}: expected object, got ${typeOf(record)}`);
        return;
    }
    for (const f of spec.fields) checkField(record, prefix, f, problems);
    if (spec.requireLine) {
        const spline = record.SplineData !== undefined && record.SplineData !== null ? parseArrayOrJson(record.SplineData) : null;
        const hasSpline = !!(spline?.ok && spline.value.length >= 2);
        const hasEnds = isPlainObject(record.location0) && isPlainObject(record.location1);
        if (!hasSpline && !hasEnds) {
            problems.push(`${prefix}: missing geometry (expected SplineData with >= 2 points or location0 and location1)`);
        }
    }
}

/**
 * Check one FRM or mod answer against CONTRACT. Returns a list of problem strings (empty when valid).
 * Unknown extra fields are allowed. Never throws.
 */
export function checkAnswer(endpoint, json) {
    try {
        const spec = typeof endpoint === 'string'
            ? (Object.hasOwn(CONTRACT, endpoint) ? CONTRACT[endpoint] : (Object.hasOwn(MOD_ONLY_CONTRACT, endpoint) ? MOD_ONLY_CONTRACT[endpoint] : null))
            : null;
        if (!spec) return [`${String(endpoint)}: unknown endpoint`];
        const problems = [];
        if (spec.shape === 'list') {
            if (!Array.isArray(json)) return [`${endpoint}: expected array, got ${typeOf(json)}`];
            for (let i = 0; i < json.length; i++) checkRecord(spec, json[i], `${endpoint}[${i}]`, problems);
            return problems;
        }
        if (spec.shape === 'object') {
            if (!isPlainObject(json)) return [`${endpoint}: expected object, got ${typeOf(json)}`];
            checkRecord(spec, json, endpoint, problems);
            return problems;
        }
        if (spec.shape === 'object-or-list') {
            if (Array.isArray(json)) {
                for (let i = 0; i < json.length; i++) checkRecord(spec, json[i], `${endpoint}[${i}]`, problems);
                return problems;
            }
            if (isPlainObject(json)) {
                checkRecord(spec, json, endpoint, problems);
                return problems;
            }
            return [`${endpoint}: expected object or array, got ${typeOf(json)}`];
        }
        return [`${endpoint}: unsupported contract shape ${spec.shape}`];
    } catch (err) {
        return [`${String(endpoint)}: checker error (${err?.message ?? String(err)})`];
    }
}
