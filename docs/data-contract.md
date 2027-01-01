# Data contract

Every FRM endpoint and field that Satiscope reads, with types, units, required flags and readers. The machine-readable contract and validator (`checkAnswer`) live in [`src/contract.js`](../src/contract.js) and are tested in [`test/contract.test.js`](../test/contract.test.js).

Our own mod ([Foreman](https://github.com/douwekoot/Foreman)) must answer with these endpoint names, JSON shapes, units and IDs. Extra fields are ignored.

## Actor IDs (mod vs save)

Satiscope matches live objects to saves (for power networks, pins, areas, Flow simulation and Work items) by `ID`.

- In saves (`src/save.js`, `src/savefacts.js`), an object's `ID` is its `instanceName` with the `Persistent_Level:PersistentLevel.` prefix stripped, such as `Build_SmelterMk1_C_2146958926`, `BP_Train_C_2145904911` or `Char_Player_C_2147426834`.
- In Unreal Engine, that matches `Actor->GetName()` for actors in `PersistentLevel`.
- Power circuits use the game's integer circuit numbers (`CircuitID`, `CircuitGroupID`, `AssociatedCircuits`, `Primary`, `Secondary`), with `-1` when unwired.

## Fixture coverage and missing recordings

Satiscope reads **28 endpoints** (17 fast endpoints in `src/poller.js`, 11 static map layers in `src/server.js` and `src/serverfeed.js`).

| Fixture status | Count | Endpoints |
|---|---|---|
| Recorded from real FRM | 8 | `getFactory`, `getGenerators`, `getPlayer`, `getPower`, `getProdStats`, `getStorageInv`, `getTrainStation`, `getTrains` |
| Written from FRM docs (unproven) | 5 | `getVehicles`, `getDrone`, `getDroneStation`, `getTruckStation`, `getResourceSink` |
| No fixture | 15 | Fast: `getExtractor`, `getElevators`, `getSwitches`, `getSessionInfo`. Static: `getBelts`, `getPipes`, `getTrainRails`, `getHypertube`, `getCables`, `getPowerPoles`, `getResourceNode`, `getHyperEntrance`, `getPowerSlug`, `getArtifacts`, `getDropPod` |

### Proposal for recording missing fixtures through the companion

To capture missing endpoints safely without querying FRM beside the companion:

1. Add an explicit CLI option on the companion (for example `npm start -- --record-fixtures <out-dir>`), run once while the game is open and no other companion is running.
2. Fetch one cycle of `FAST_ENDPOINTS` and `STATIC_ENDPOINTS` sequentially through the companion's existing `FrmSource.fetch` queue (`#inTurn`), never concurrently.
3. Strip personal data before writing: replace `SessionName` and player `Name` values with generic labels (`DemoWorld`, `Player1`, ...) and trim large arrays (such as `getBelts`) to a representative slice while keeping every field shape.
4. Run `checkAnswer` on every recorded file before saving so field mismatches surface immediately.

## Unknown units and unproven fields

- **Unknown units:**
  - `getPlayer.Speed`: `0` in the recorded fixture and not labelled with a unit in code.
  - `getVehicles.FuelConsumption`: settled from `FGWheeledVehicle.h` (`GetAutopilotFuelConsumption()` in MW per cm of distance, default `0.05`, matching the fixture; `GetManualFuelConsumption()` in MW when manual). Unproven against live FRM.
  - `getTruckStation.TransferRate`, `MaxTransferRate`, `FuelRate`: settled from `FGBuildableDockingStation.h` (`GetItemTransferRate()` in **items/s**, `GetMaximumStackTransferRate()` in **stacks/s**, `GetVehicleFuelConsumptionRate()` in **fuel items/s** — matching `0`, `2`, and `0.05` in the fixture). Unproven against live FRM.
- **Unproven endpoints:** `getVehicles`, `getDrone`, `getDroneStation`, `getTruckStation`, `getResourceSink` (field names come from FRM docs, not live recordings).
- **Fields read in code without a recorded fixture:** all fields of the 15 endpoints with no fixture (`getExtractor` including `PowerShards` and `Recipe`, `getElevators` including `FloorStops[].Height`, `getSwitches` including `SwitchTag`/`Priority`/`Primary`/`Secondary`, `getSessionInfo`, and all 11 static map layers), plus all fields of the 5 unproven endpoints above.

## Fast endpoints (17)

### `getPower` (list, recorded fixture)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `CircuitGroupID` | number | none | seen in a fixture | yes | no | `analysis.js`, `areas.js` |
| `PowerProduction` | number | MW | seen in code | yes | no | `analysis.js`, `powercause.js` |
| `PowerConsumed` | number | MW | seen in code | yes | no | `analysis.js` |
| `PowerCapacity` | number | MW | seen in code | yes | no | `analysis.js`, `powercause.js` |
| `PowerMaxConsumed` | number | MW | seen in code | yes | no | `analysis.js` |
| `FuseTriggered` | boolean | none | seen in a fixture | yes | no | `analysis.js` |
| `BatteryPercent` | number | percent (0-100) | seen in code | no | no | `analysis.js`, `powercause.js` |
| `BatteryCapacity` | number | MWh | seen in code | no | no | `analysis.js`, `areas.js` |
| `BatteryInput` | number | MW | seen in code | no | no | `analysis.js` |
| `BatteryOutput` | number | MW | seen in code | no | no | `analysis.js` |
| `BatteryTimeEmpty` | string | HH:MM:SS | seen in a fixture | no | yes | `analysis.js`, `alerts.js` |
| `AssociatedCircuits` | array | none | seen in a fixture | no | no | `analysis.js`, `areas.js`, `powercause.js` |
| `AssociatedCircuits[]` | number | none | seen in a fixture | no | no | `analysis.js`, `areas.js`, `powercause.js` |

### `getProdStats` (list, recorded fixture)

How `Foreman` works out per-minute totals in `FProdStatsSlicedJob`:
- **Manufacturers (`AFGBuildableManufacturer`):** `CyclesPerMin = 60 / GetProductionCycleTime()`, `MaxProd += Amount * CyclesPerMin * GetCurrentProductionBoost()`, `MaxConsumed += Amount * CyclesPerMin` (Somersloops boost outputs only), and `Current* = Max* * GetProductivity()`. Fluid recipe amounts are divided by `1000` (L -> m3).
- **Extractors (`AFGBuildableResourceExtractor`):** `MaxProd += GetExtractionPerMinute()` (already converted per form) and `CurrentProd += MaxProd * GetProductivity()`.
- **Fuel generators (`AFGBuildableGeneratorFuel`):** fuel consumption `MaxConsumed += (GetPowerProductionCapacity() * 60) / EnergyPerUnit` (where `EnergyPerUnit` is `GetEnergyValue` in MJ/item for solids or `GetEnergyValue * 1000` in MJ/m3 for fluids) and `CurrentConsumed += MaxConsumed * GetLoadPercentage()` (`0` when paused); supplemental water adds `GetSupplementalConsumptionRateMaximum() * 60` and `GetSupplementalConsumptionRateCurrent() * 60` (m3/min).

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `Name` | string | none | seen in a fixture | yes | no | `analysis.js`, `geometry.js`, `doctor.js`, `serverwatch.js`, `demolines.js` |
| `ClassName` | string | none | seen in a fixture | no | yes | `analysis.js` |
| `CurrentProd` | number | per min | seen in code | yes | no | `analysis.js`, `geometry.js`, `doctor.js`, `serverwatch.js`, `demolines.js` |
| `MaxProd` | number | per min | seen in code | yes | no | `geometry.js`, `demolines.js` |
| `CurrentConsumed` | number | per min | seen in code | yes | no | `analysis.js`, `geometry.js`, `doctor.js`, `serverwatch.js` |
| `MaxConsumed` | number | per min | seen in code | yes | no | `geometry.js`, `doctor.js` |
| `Type` | string | none | seen in a fixture | no | yes | `doctor.js` |

### `getFactory` (list, recorded fixture)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | seen in a fixture | yes | no | `analysis.js`, `geometry.js`, `doctor.js` |
| `Name` | string | none | seen in a fixture | yes | no | `analysis.js`, `geometry.js`, `doctor.js` |
| `location` | object | none | seen in code | yes | no | `geometry.js`, `doctor.js` |
| `location.x` | number | cm | seen in code | yes | no | `geometry.js`, `doctor.js` |
| `location.y` | number | cm | seen in code | yes | no | `geometry.js`, `doctor.js` |
| `location.z` | number | cm | seen in code | no | no | `geometry.js`, `doctor.js` |
| `Recipe` | string | none | seen in a fixture | no | yes | `analysis.js`, `geometry.js`, `doctor.js`, `recipes.js` |
| `production` | array-or-json-string | none | seen in a fixture | no | no | `geometry.js`, `doctor.js`, `recipes.js` |
| `production[].Name` | string | none | seen in a fixture | no | yes | `geometry.js`, `doctor.js`, `recipes.js` |
| `production[].CurrentProd` | number | per min | seen in code | no | no | `doctor.js` |
| `production[].MaxProd` | number | per min | seen in code | no | no | `geometry.js`, `doctor.js`, `recipes.js` |
| `ingredients` | array-or-json-string | none | seen in a fixture | no | no | `geometry.js`, `doctor.js`, `recipes.js` |
| `ingredients[].Name` | string | none | seen in a fixture | no | yes | `geometry.js`, `doctor.js`, `recipes.js` |
| `ingredients[].CurrentConsumed` | number | per min | seen in code | no | no | `doctor.js` |
| `ingredients[].MaxConsumed` | number | per min | seen in code | no | no | `geometry.js`, `doctor.js`, `recipes.js` |
| `InputInventory` | array | none | seen in code | no | no | `doctor.js` |
| `InputInventory[].Name` | string | none | seen in code | no | yes | `doctor.js` |
| `InputInventory[].Amount` | number | items or m3 | seen in code | no | no | `doctor.js` |
| `InputInventory[].MaxAmount` | number | items or m3 | seen in code | no | no | `doctor.js` |
| `OutputInventory` | array | none | seen in code | no | no | `analysis.js`, `geometry.js`, `doctor.js` |
| `OutputInventory[].Name` | string | none | seen in code | no | yes | `analysis.js`, `geometry.js`, `doctor.js` |
| `OutputInventory[].Amount` | number | items or m3 | seen in code | no | no | `analysis.js`, `geometry.js`, `doctor.js` |
| `OutputInventory[].MaxAmount` | number | items or m3 | seen in code | no | no | `analysis.js`, `geometry.js`, `doctor.js` |
| `Productivity` | number | percent (0-100) | seen in code | yes | no | `analysis.js`, `geometry.js`, `doctor.js` |
| `ManuSpeed` | number | percent (0-250) | seen in code | no | no | `geometry.js`, `doctor.js`, `recipes.js` |
| `IsConfigured` | boolean | none | seen in a fixture | yes | no | `analysis.js`, `geometry.js`, `doctor.js` |
| `IsProducing` | boolean | none | seen in a fixture | yes | no | `analysis.js`, `geometry.js`, `doctor.js`, `powercause.js`, `serverwatch.js` |
| `IsPaused` | boolean | none | seen in a fixture | yes | no | `analysis.js`, `geometry.js`, `doctor.js`, `powercause.js` |
| `PowerInfo` | object | none | seen in code | no | yes | `analysis.js`, `geometry.js`, `doctor.js`, `powercause.js` |
| `PowerInfo.CircuitID` | number | none | seen in code | no | no | `analysis.js`, `geometry.js`, `doctor.js`, `powercause.js` |
| `PowerInfo.CircuitGroupID` | number | none | seen in code | no | no | `analysis.js`, `geometry.js`, `doctor.js`, `powercause.js` |
| `PowerInfo.PowerConsumed` | number | MW | seen in code | no | no | `geometry.js` |
| `PowerInfo.MaxPowerConsumed` | number | MW | seen in code | no | no | `geometry.js` |

### `getExtractor` (list, no fixture; header-confirmed in `ForemanMachines.cpp`)

Header-confirmed from `FGBuildableResourceExtractor.h`, `FGBuildableResourceExtractorBase.h`, and `FGExtractableResourceInterface.h`: `ID` (`GetName`), `Name` (`mDisplayName`), `location` (`GetActorLocation`, cm), `Recipe`/`production[].Name` (`GetExtractableResource()->GetResourceClass()`), `production[].MaxProd` (`GetExtractionPerMinute()`, already converted per resource form to items/min or m3/min), `OutputInventory` (`GetOutputInventory()`), `Productivity` (`GetProductivity() * 100`), `ManuSpeed` (`GetCurrentPotential() * 100`), `PowerShards` (`GetPotentialInventory()`), `IsConfigured`, `IsProducing`, `IsPaused`, and `PowerInfo`. Live FRM fixture still absent; `CurrentProd` (`MaxProd * Productivity`) and `Recipe` naming await in-game check.

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | seen in code | yes | no | `geometry.js`, `doctor.js` |
| `Name` | string | none | seen in code | yes | no | `geometry.js`, `doctor.js` |
| `location` | object | none | seen in code | yes | no | `geometry.js`, `doctor.js` |
| `location.x`, `.y`, `.z` | number | cm | seen in code | x, y yes; z no | no | `geometry.js`, `doctor.js` |
| `Recipe` | string | none | seen in code | no | yes | `geometry.js` |
| `production` | array-or-json-string | none | seen in code | no | no | `geometry.js` |
| `production[].Name` | string | none | seen in code | no | yes | `geometry.js` |
| `production[].CurrentProd`, `.MaxProd` | number | per min | seen in code | no | no | `geometry.js` |
| `OutputInventory` | array | none | seen in code | no | no | `geometry.js`, `doctor.js` |
| `OutputInventory[].Name`, `.Amount`, `.MaxAmount` | string / number | items or m3 | seen in code | no | Name yes | `geometry.js`, `doctor.js` |
| `Productivity` | number | percent (0-100) | seen in code | yes | no | `geometry.js` |
| `ManuSpeed` | number | percent (0-250) | seen in code | no | no | `geometry.js` |
| `PowerShards` | number | count | seen in code | no | no | `geometry.js` |
| `IsConfigured` | boolean | none | seen in code | yes | no | `geometry.js` |
| `IsProducing` | boolean | none | seen in code | yes | no | `geometry.js`, `powercause.js` |
| `IsPaused` | boolean | none | seen in code | yes | no | `geometry.js`, `powercause.js` |
| `PowerInfo` (`.CircuitID`, `.CircuitGroupID`, `.PowerConsumed`, `.MaxPowerConsumed`) | object / number | none / MW | seen in code | no | PowerInfo yes | `geometry.js`, `doctor.js`, `powercause.js` |

### `getGenerators` (list, recorded fixture)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | seen in a fixture | yes | no | `geometry.js`, `doctor.js` |
| `Name` | string | none | seen in a fixture | yes | no | `geometry.js`, `fuel.js`, `doctor.js` |
| `location` (`.x`, `.y`, `.z`) | object / number | cm | seen in code | x, y yes; z no | no | `geometry.js`, `doctor.js` |
| `IsPaused` | boolean | none | seen in a fixture | no | no | `fuel.js` |
| `LoadPercentage` | number | percent (0-100) | seen in a fixture | yes | no | `geometry.js`, `fuel.js`, `doctor.js` |
| `CurrentPotential` | number | percent (0-250) | seen in a fixture | no | no | `fuel.js`, `doctor.js` |
| `ProductionCapacity` | number | MW | seen in a fixture | yes | no | `geometry.js`, `fuel.js`, `doctor.js` |
| `DefaultProductionCapacity` | number | MW | seen in a fixture | no | no | `doctor.js` |
| `PowerProductionPotential` | number | MW | seen in a fixture | no | no | `doctor.js` |
| `FuelResource` | string | none | seen in a fixture | no | yes | `fuel.js` |
| `Supplement` (`.Name`, `.CurrentConsumed`, `.MaxConsumed`, `.Amount`, `.Capacity`) | object / string / number | m3/min and m3 | seen in a fixture | no | Supplement/Name yes | `fuel.js`, `doctor.js` |
| `NuclearWarning` | string | none | seen in a fixture | no | yes | `doctor.js` |
| `AvailableFuel` (`.Name`, `.Amount`) | array-or-json-string | MJ | seen in code | no | Name yes | `fuel.js` |
| `FuelInventory` (`.Name`, `.Amount`, `.MaxAmount`) | array-or-json-string | items or m3 | seen in code | no | Name yes | `fuel.js`, `doctor.js` |
| `WasteInventory` (`.Name`, `.Amount`, `.MaxAmount`) | array | items or m3 | seen in code | no | Name yes | `doctor.js` |
| `PowerInfo` (`.CircuitID`) | object / number | none | seen in code | no | PowerInfo yes | `geometry.js`, `doctor.js` |

### `getStorageInv` (list, recorded fixture)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | seen in a fixture | yes | no | `analysis.js`, `geometry.js`, `areas.js` |
| `Name` | string | none | seen in a fixture | yes | no | `analysis.js`, `geometry.js` |
| `location` (`.x`, `.y`, `.z`) | object / number | cm | seen in code | x, y yes; z no | no | `geometry.js` |
| `Inventory` (`.Name`, `.Amount`, `.MaxAmount`) | array-or-json-string | items or m3 | seen in code | Inventory yes | Name yes | `analysis.js`, `geometry.js`, `areas.js` |
| `Slots` | number | count | seen in a fixture | no | no | `analysis.js`, `geometry.js` |
| `SlotsUsed` | number | count | seen in a fixture | no | no | `analysis.js`, `geometry.js` |

### `getTrains` (list, recorded fixture)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | seen in a fixture | yes | no | `analysis.js`, `geometry.js`, `trainnames.js` |
| `Name` | string | none | seen in a fixture | yes | no | `analysis.js`, `geometry.js`, `trainnames.js` |
| `location` (`.x`, `.y`) | object / number | cm | seen in code | yes | no | `geometry.js` |
| `ForwardSpeed` | number | km/h | seen in a fixture | no | no | `analysis.js`, `geometry.js` |
| `TrainStation` | string | none | seen in a fixture | no | yes | `analysis.js`, `geometry.js` |
| `Derailed` | boolean | none | seen in a fixture | no | no | `analysis.js`, `geometry.js` |
| `PendingDerail` | boolean | none | seen in a fixture | no | no | `analysis.js`, `geometry.js` |
| `Status` | string | none | seen in a fixture | no | yes | `analysis.js`, `geometry.js` |
| `Docking` | string | none | seen in a fixture | no | yes | `analysis.js`, `geometry.js` |
| `TimeTable` (`.StationName`) | array / string | none | seen in a fixture | no | StationName yes | `geometry.js` |

### `getTrainStation` (list, recorded fixture)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | seen in a fixture | yes | no | `geometry.js` |
| `Name` | string | none | seen in a fixture | yes | no | `geometry.js` |
| `location` (`.x`, `.y`) | object / number | cm | seen in code | yes | no | `geometry.js` |

### `getPlayer` (list, recorded fixture)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | seen in a fixture | yes | no | `geometry.js` |
| `Name` | string | none | seen in a fixture | yes | no | `geometry.js`, `players.js` |
| `location` (`.x`, `.y`) | object / number | cm | seen in code | yes | no | `geometry.js` |
| `location.rotation` | number | degrees | seen in a fixture | no | no | `geometry.js` |
| `Online` | boolean | none | seen in a fixture | yes | no | `geometry.js`, `players.js` |
| `PlayerHP` | number | HP (0-100) | seen in a fixture | no | no | `geometry.js` |
| `Dead` | boolean | none | seen in a fixture | no | no | `geometry.js` |
| `Speed` | number | unknown | unknown | no | no | `geometry.js` |
| `Inventory` (`.Name`, `.Amount`) | array | items or m3 | seen in code | no | Name yes | `geometry.js` |
| `Slots` (mod-only extra: `.Index`, `.ClassName`, `.Name`, `.Amount`, `.MaxAmount`) | array | items or m3 | from game headers | no | ClassName/Name yes | Ordered inventory slots including empty slots (`Amount: 0`, `ClassName: null`); fluids converted from L (`/1000`) |
| `SlotsTotal`, `SlotsUsed` (mod-only extras) | number | count | from game headers | no | no | `UFGInventoryComponent::GetSizeLinear()` and count of non-empty slots |
| `Equipment` (mod-only extra: `.Hands`, `.Body`, `.Back`, `.Head`, `.Legs`) | object | none | from game headers | no | each slot yes | Each slot is `{ClassName, Name}` or `null` when empty |

### `getElevators` (list, no fixture)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | seen in code | no | no | `savesource.js` |
| `Name` | string | none | seen in code | no | yes | `savesource.js` |
| `location` (`.x`, `.y`, `.z`) | object / number | cm | seen in code | yes | no | `areas.js` |
| `FloorStops` | array | none | seen in code | yes | no | `areas.js` |
| `FloorStops[].Name` | string | none | seen in code | no | yes | `areas.js` |
| `FloorStops[].Height` | number | cm | seen in code | yes | no | `areas.js` |

### `getSwitches` (list, no fixture)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | seen in code | yes | no | `geometry.js` |
| `Name` | string | none | seen in code | no | yes | `geometry.js`, `powercause.js` |
| `ClassName` | string | none | seen in code | no | yes | `geometry.js` |
| `location` (`.x`, `.y`) | object / number | cm | seen in code | yes | no | `geometry.js`, `areas.js` |
| `SwitchTag` | string | none | seen in code | no | yes | `geometry.js`, `powercause.js` |
| `Priority` | number | none | seen in code | no | no | `geometry.js` |
| `IsOn` | boolean | none | seen in code | yes | no | `geometry.js`, `powercause.js` |
| `Primary` | number | none | seen in code | no | yes | `geometry.js`, `powercause.js` |
| `Secondary` | number | none | seen in code | no | yes | `geometry.js`, `powercause.js` |

### `getSessionInfo` (object or list, no fixture)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `SessionName` | string | none | seen in code | yes | yes | `poller.js`, `core.js`, `server.js`, `serverfeed.js`, `autostart.js` |
| `IsPaused` | boolean | none | seen in code | yes | no | `core.js` |

### `getVehicles` (list, from FRM docs — unproven)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | from FRM docs | yes | no | `vehicles.js` |
| `Name`, `ClassName` | string | none | from FRM docs | no | yes | `vehicles.js` |
| `location` (`.x`, `.y`) | object / number | cm | seen in code | yes | no | `vehicles.js` |
| `PathName`, `NextStop`, `AutoPilotStatus`, `Driver` | string | none | from FRM docs | no | yes | `vehicles.js` |
| `Route` (`.Name`) | array / string | none | from FRM docs | no | Name yes | `vehicles.js` |
| `NextStopIndex` | number | none | from FRM docs | no | no | `vehicles.js` |
| `IsCurrentlyDocking`, `Airborne`, `Autopilot`, `HasFuel` | boolean | none | from FRM docs | no | no | `vehicles.js` |
| `ForwardSpeed` | number | km/h | from FRM docs | no | no | `vehicles.js` |
| `FuelConsumption` | number | MW/cm (autopilot) or MW (manual) | from game headers | no | no | `vehicles.js` |
| `Inventory`, `FuelInventory` (`.Name`, `.Amount`, `.MaxAmount`) | array | items or m3 | seen in code | no | Name yes | `vehicles.js` |

### `getDrone` (list, from FRM docs — unproven)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | from FRM docs | yes | no | `vehicles.js` |
| `Name` | string | none | from FRM docs | no | yes | `vehicles.js` |
| `location` (`.x`, `.y`) | object / number | cm | seen in code | yes | no | `vehicles.js` |
| `HomeStation`, `PairedStation`, `CurrentDestination`, `CurrentFlyingMode` | string | none | from FRM docs | no | yes | `vehicles.js` |
| `HasPairedStation` | boolean | none | from FRM docs | no | no | `vehicles.js` |
| `FlyingSpeed` | number | km/h | from FRM docs | no | no | `vehicles.js` |
| `Inventory` (`.Name`, `.Amount`, `.MaxAmount`) | array | items or m3 | seen in code | no | Name yes | `vehicles.js` |

### `getDroneStation` (list, from FRM docs — unproven)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID`, `Name` | string | none | from FRM docs | yes | no | `vehicles.js` |
| `location` (`.x`, `.y`) | object / number | cm | seen in code | yes | no | `vehicles.js` |
| `PairedStation`, `DroneStatus` | string | none | from FRM docs | no | yes | `vehicles.js` |
| `ActiveFuel` (`.FuelName`, `.EstimatedFuelCostRate`) | object / string / number | per min | from FRM docs | no | object/FuelName yes | `vehicles.js` |
| `AvgIncRate`, `AvgOutRate` | number | per min | from FRM docs | no | no | `vehicles.js` |
| `AvgRndTrip` | string | HH:MM:SS | from FRM docs | no | yes | `vehicles.js` |
| `FuelInventory`, `InputInventory`, `OutputInventory` (`.Name`, `.Amount`, `.MaxAmount`) | array | items or m3 | seen in code | no | Name yes | `vehicles.js` |

### `getTruckStation` (list, from FRM docs — unproven)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID`, `Name` | string | none | from FRM docs | yes | no | `vehicles.js` |
| `location` (`.x`, `.y`) | object / number | cm | seen in code | yes | no | `vehicles.js` |
| `LoadMode`, `StationStatus` | string | none | from FRM docs | no | yes | `vehicles.js` |
| `TransferRate`, `FuelRate` | number | items/s | from game headers | no | no | `vehicles.js` |
| `MaxTransferRate` | number | stacks/s | from game headers | no | no | `vehicles.js` |
| `FuelInventory`, `Inventory` (`.Name`, `.Amount`, `.MaxAmount`) | array | items or m3 | seen in code | no | Name yes | `vehicles.js` |

### `getResourceSink` (list, from FRM docs — unproven)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `TotalPoints` | number | points | from FRM docs | yes | no | `sink.js` |
| `NumCoupon` | number | coupons | from FRM docs | yes | no | `sink.js` |
| `PointsToCoupon` | number | points | from FRM docs | yes | no | `sink.js` |
| `Percent` | number | percent (0-100) | from FRM docs | no | no | `sink.js` |

## Static map layers (11, no fixtures)

### Spline layers: `getBelts`, `getPipes`, `getTrainRails`, `getHypertube`, `getCables` (list)

Every record must provide either `SplineData` (at least 2 points) or both `location0` and `location1`. All read by `src/geometry.js`.

| Field | Type | Unit | Unit source | Required | Nullable | Notes |
|---|---|---|---|---|---|---|
| `ID` | string | none | seen in code | yes | no | Actor name matching save ID |
| `Name` | string | none | seen in code | no | yes | |
| `SplineData` (`.x`, `.y`, `.z`) | array-or-json-string | cm | seen in code | x, y yes when present | SplineData yes | Preferred polyline |
| `location0`, `location1` (`.x`, `.y`, `.z`) | object / number | cm | seen in code | x, y yes when present | location0/1 yes | Fallback segment; `getCables` also uses `.z` |
| `ItemsPerMinute` (`getBelts` only) | number | items/min | seen in code | no | no | Belt tier rate |

### `getPowerPoles` (list)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | seen in code | yes | no | `geometry.js` |
| `Name` | string | none | seen in code | no | yes | `geometry.js` |
| `location` (`.x`, `.y`, `.z`) | object / number | cm | seen in code | x, y yes; z no | no | `geometry.js` |

### `getResourceNode` (list)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID`, `Name` | string | none | seen in code | yes | no | `geometry.js` |
| `ClassName`, `Purity`, `ResourceForm`, `NodeType` | string | none | seen in code | no | yes | `geometry.js` |
| `location` (`.x`, `.y`) | object / number | cm | seen in code | yes | no | `geometry.js` |
| `Exploited` | boolean | none | seen in code | no | no | `geometry.js` |

### `getHyperEntrance` (list)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | seen in code | yes | no | `geometry.js` |
| `Name` | string | none | seen in code | no | yes | `geometry.js` |
| `location` (`.x`, `.y`) | object / number | cm | seen in code | yes | no | `geometry.js` |

### `getPowerSlug` and `getArtifacts` (list)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | seen in code | yes | no | `geometry.js` |
| `Name`, `ClassName` | string | none | seen in code | no | yes | `geometry.js` (`collectKind` reads both) |
| `location` (`.x`, `.y`, `.z`) | object / number | cm | seen in code | x, y yes; z no | no | `geometry.js` |

### `getDropPod` (list)

| Field | Type | Unit | Unit source | Required | Nullable | Readers |
|---|---|---|---|---|---|---|
| `ID` | string | none | seen in code | yes | no | `geometry.js` |
| `location` (`.x`, `.y`, `.z`) | object / number | cm | seen in code | x, y yes; z no | no | `geometry.js` |
| `Opened`, `Looted` | boolean | none | seen in code | no | no | `geometry.js` |
| `RequiredItem` (`.Name`, `.Amount`) | object / string / number | count | seen in code | no | RequiredItem/Name yes | `geometry.js` |
| `RequiredPower` | number | MW | seen in code | no | no | `geometry.js` |

## The rest of FRM

Every other endpoint in [FRM's documentation](https://docs.ficsit.app/ficsitremotemonitoring/latest/json/Read/Read.html) (read on 2026-12-31), for the roadmap task `mod-more`. "Covered" means our mod gives the data Satiscope shows, possibly under another name. "Not needed" means no page, the planned 2.0 pages included, shows it. None of them needs new mod code.

| FRM endpoint | Outcome | Where, or why not |
|---|---|---|
| `getAssembler`, `getBlender`, `getConstructor`, `getConverter`, `getEncoder`, `getFoundry`, `getManufacturer`, `getPackager`, `getParticle`, `getRefinery`, `getSmelter` | Covered | `getFactory` lists every production building. |
| `getBiomassGenerator`, `getCoalGenerator`, `getFuelGenerator`, `getGeothermalGenerator`, `getNuclearGenerator` | Covered | `getGenerators` lists every generator. |
| `getExplorer`, `getFactoryCart`, `getTractor`, `getTruck` | Covered | `getVehicles` lists every vehicle the game's vehicle subsystem knows. Not yet tried in a game. |
| `getFluidBuffer`, `getPump` | Covered | `getFluids` (buffers and pumps). |
| `getCloudInv` | Covered | `getCentralStorage`. |
| `getSpaceElevator`, `getHUBTerminal`, `getTradingPost`, `getResearchTrees` | Covered | `getProgression`. |
| `getSchematics`, `getUnlockItems` | Covered | `getProgression` gives the milestones, research and alternate recipes the Progression page shows. |
| `getResourceGeyser`, `getResourceWell` | Covered | `getResourceNode` includes geysers and resource wells, told apart by `NodeType`. |
| `getResourceDeposit` | Not needed | Loose deposits run out and are not on the map. |
| `getWorldInv` | Not needed | Satiscope adds up storage itself from `getStorageInv`. |
| `getRecipes` | Not needed | Satiscope reads recipes from the game's docs file. |
| `getPowerUsage` | Not needed | Power comes from `getPower` and each building's `PowerInfo`. |
| `getLifts`, `getPipeJunctions`, `getSplitterMerger` | Not needed | The map draws belts and pipes, not these parts. |
| `getFrackingActivator` | Not needed | Not shown. Its satellites are in `getExtractor`, and its use is in the circuit totals of `getPower`. |
| `getResourceSinkBuilding`, `getExplorationSink`, `getSinkList` | Not needed | The AWESOME Sink page shows the points and coupons from `getResourceSink`. |
| `getRadarTower`, `getPortal`, `getMapMarkers`, `getVehiclePaths` | Not needed | The map has no layer for them. |
| `getTapes`, `getDoggo`, `getCreatures`, `getHazards`, `getCrateInv`, `getSPWN` | Not needed | Satiscope shows nothing about tapes, creatures, hazards, crates or SPWN toilets. |
| `getModList`, `getUObjectCount` | Not needed | Diagnostics of the modded game. |
| `getChatMessages` | Not needed | Satiscope has no chat. |
| `getAll` | Not needed | Retired in FRM. |
| `sendChatMessage`, `setEnabled`, `setSwitches`, `createPing`, `setModSetting` | After 2.0 | They write to the game. Our mod only reads. |

## Only from our mod

New endpoints served only by `Foreman` (FRM does not have them). They live in `MOD_ONLY_CONTRACT` in `src/contract.js` so `checkAnswer` validates them without adding them to `FAST_ENDPOINTS`, `STATIC_ENDPOINTS`, or `REQUIRED_ENDPOINTS`.

### `getProgression` (object, mod-only)

| Field | Type | Unit | Unit source | Required | Nullable | Notes |
|---|---|---|---|---|---|---|
| `SpaceElevator` | object | none | from game headers | yes | no | From `AFGGamePhaseManager` |
| `SpaceElevator.CurrentPhase` | object | none | from game headers | yes | yes | `Number` (phase index), `Name`, `LastTier` |
| `SpaceElevator.TargetPhase` | object | none | from game headers | yes | yes | Next phase; `null` once all phases finish |
| `SpaceElevator.Completed` | boolean | none | from game headers | yes | no | `GetGameIsCompleted()` |
| `SpaceElevator.Parts` | array | none | from game headers | yes | no | From `GetRemainingPhaseCosts` (fallback `GetTargetGamePhaseCosts`) |
| `SpaceElevator.Parts[].ClassName` | string | none | from game headers | yes | no | Item descriptor class name |
| `SpaceElevator.Parts[].Name` | string | none | from game headers | no | yes | Display name |
| `SpaceElevator.Parts[].Needed` | number | count | from game headers | yes | no | Total required for target phase |
| `SpaceElevator.Parts[].Delivered` | number | count | from game headers | yes | no | `Needed - Remaining` |
| `SpaceElevator.Parts[].Remaining` | number | count | from game headers | yes | no | Remaining to deliver |
| `Hub` | object | none | from game headers | yes | no | From `AFGSchematicManager` |
| `Hub.HighestTier` | number | none | from game headers | yes | no | `GetHighestAvailableTechTier()` |
| `Hub.ActiveMilestone` | string | none | from game headers | yes | yes | Active schematic class name, or `null` |
| `Hub.ShipAtHub` | boolean | none | from game headers | no | no | `IsShipAtTradingPost()` |
| `Hub.ShipReturnSeconds` | number | s | from game headers | no | no | `GetTimeUntilShipReturn()` |
| `Hub.Milestones` | array | none | from game headers | yes | no | Tutorial and Milestone schematics up to `HighestTier` |
| `Hub.Milestones[].ClassName`, `.Name`, `.Tier`, `.State`, `.IsActive` | string / number / boolean | none | from game headers | Name no; rest yes | Name yes | `State`: `Purchased`, `Available`, `Locked`, `Hidden` |
| `Hub.Milestones[].Cost` (`.ClassName`, `.Name`, `.Needed`, `.PaidOff`, `.Remaining`) | array | count | from game headers | Name no; rest yes | Name yes | From `GetCost`, `GetPaidOffCostFor`, `GetRemainingCostFor` |
| `Hub.Milestones[].Rewards` (`.Type`, `.ClassName`, `.Name`, `.Amount`) | array | count | from game headers | Type yes; rest no | ClassName/Name yes | `Recipe`, `InventorySlots`, `HandSlots`, or unlock class name |
| `Mam` | object | none | from game headers | yes | no | From `AFGResearchManager` (read-only; never claims or rerolls) |
| `Mam.Activated` | boolean | none | from game headers | yes | no | `IsActivated()` |
| `Mam.Ongoing` | object | none | from game headers | yes | yes | `Schematic`, `Name`, `Tree`, `TimeLeftSeconds` (s), `DurationSeconds` (s); `null` when idle |
| `Mam.CompletedUnclaimed` | array | none | from game headers | yes | no | Array of completed research schematic class names ready to claim |
| `Mam.HardDrives` (`.Id`, `.Choices`, `.RerollsUsed`, `.Rewards[]`) | array | count | from game headers | RerollsUsed no; rest yes | Rewards[].Name yes | Read from `mUnclaimedHardDriveData` via reflection |
| `Mam.Trees` (`.ClassName`, `.Name`, `.Unlocked`, `.Status`, `.Nodes[]`) | array | none | from game headers | Name no; rest yes | Name yes | `Status`: `Locked`, `Unlocked`, `Started`, `Finished` |
| `Mam.Trees[].Nodes[]` (`.ClassName`, `.Name`, `.State`, `.DurationSeconds`, `.Coordinates`, `.Parents[]`, `.Cost[]`) | object | s / count | from game headers | Name/Duration no; rest yes | Name/Coordinates yes | `Coordinates`/`Parents[]`: `{X, Y}` from Blueprint node struct (guess: verified in game) |
| `AlternateRecipes` | array | none | from game headers | yes | no | All `EST_Alternate` schematics sorted by tier and name |
| `AlternateRecipes[]` (`.ClassName`, `.Name`, `.Tier`, `.Unlocked`, `.Available`, `.Recipes[]`) | object | none | from game headers | Name/Available no; rest yes | Name yes | `Recipes[]` holds `{ClassName, Name}` from `UFGUnlockRecipe` |
| `Collectibles` | object | none | from game headers | yes | no | World-wide counts from `AFGScannableSubsystem` (covers unloaded areas too) |
| `Collectibles.Pickups` (`.ClassName`, `.Total`, `.Remaining`, `.Collected`) | array | count | from game headers | yes | no | Grouped by pickup actor class (`GetAvailableItemPickups` + `DoesPickupExist`) |
| `Collectibles.DropPods` (`.Total`, `.Looted`, `.Remaining`) | object | count | from game headers | yes | no | From `GetAvailableDropPods` + `HasDropPodBeenLooted` |

### `getCentralStorage` (object, mod-only)

Dimensional Depot state from `AFGCentralStorageSubsystem` and `AFGCentralStorageContainer` (read-only). Inventory fluid counts are divided by 1,000 (L to m3); upload rate converts `TimeToUploadSeconds` via `60 / TimeToUploadSeconds` summed across active uploaders.

| Field | Type | Unit | Unit source | Required | Nullable | Notes |
|---|---|---|---|---|---|---|
| `Researched` | boolean | none | from game headers | yes | no | True if built or any Depot schematic/unlock is purchased |
| `Built` | boolean | none | from game headers | yes | no | `IsCentralStorageBuilt()` |
| `StackLimit` | number | stacks | from game headers | no | no | `GetCentralStorageItemStackLimit()` |
| `TimeToUploadSeconds` | number | s | from game headers | no | no | `GetCentralStorageTimeToUpload()` |
| `Items` | array | none | from game headers | yes | no | Stored items plus any actively uploading item |
| `Items[].ClassName`, `.Name` | string | none | from game headers | ClassName yes; Name no | Name yes | Item descriptor class and display name |
| `Items[].Amount`, `.Limit` | number | items or m3 | from game headers | yes | no | Stored count and `GetCentralStorageItemLimit` (fluids divided by 1,000) |
| `Items[].UploadRate` | number | items/min | from game headers | yes | no | Sum of active uploaders for this item; `0` when not uploading |

### `getFluids` (object, mod-only)

Pipe networks, buffers, pumps, pipelines, fluid descriptors, and pipe connections copied in 1 ms slices. All flow rates from Satisfactory headers (`m3/s`) are multiplied by `60` to report `m3/min`; coordinates and connection heights (`Z`) are in Unreal `cm` (divide by `100` for metres).

| Field | Type | Unit | Unit source | Required | Nullable | Notes |
|---|---|---|---|---|---|---|
| `Fluids` (`.ClassName`, `.Name`, `.Form`, `.Color`) | array | hex (`#RRGGBB`) | from game headers | Name no; rest yes | Name yes | `GetFluidColor` for Liquid, `GetGasColor` for Gas |
| `Networks` (`.NetworkID`, `.FluidClass`, `.Form`) | array | none | from game headers | yes | FluidClass/Form yes | From `AFGPipeSubsystem::mNetworks` reflection |
| `Buffers` (`.ID`, `.Name`, `.ClassName`, `.location`, `.NetworkID`, `.FluidClass`, `.Content`, `.Capacity`, `.FlowFill`, `.FlowDrain`) | array | cm / m3 / m3/min | from game headers | Name no; rest yes | Name/FluidClass yes | `FlowFill`/`FlowDrain` converted `* 60` |
| `Pumps` (`.ID`, `.Name`, `.ClassName`, `.location`, `.NetworkID`, `.FluidClass`, `.DesignHeadLift`, `.MaxHeadLift`, `.IndicatorHeadLift`, `.IndicatorFlow`, `.Powered`, `.CircuitID`) | array | cm / m / m3/min | from game headers | Design/Indicator no; rest yes | Name/FluidClass yes | `Powered` from `UFGPowerInfoComponent::HasPower()`; `CircuitID` is `-1` when unwired |
| `Pipes` (`.ID`, `.ClassName`, `.NetworkID`, `.FluidClass`, `.FlowLimit`, `.IndicatorFlow`) | array | m3/min | from game headers | IndicatorFlow no; rest yes | FluidClass yes | `FlowLimit` converted `* 60` (`300` Mk.1, `600` Mk.2) |
| `Connections` (`.Id`, `.OwnerID`, `.OwnerClass`, `.Z`, `.Direction`, `.NetworkID`, `.ConnectedTo`, `.ConnectedOwnerID`) | array | cm | from game headers | yes | ConnectedTo/ConnectedOwnerID yes | One entry per `UFGPipeConnectionComponent`; `Direction`: `In`, `Out`, `Any`, `SnapOnly` |
