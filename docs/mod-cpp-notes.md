# Reading the Satiscope mod in C++

This note explains the C++ in `mod/SatiscopeLink/` using our own files, compared with JavaScript where that helps.

The mod has one manifest and a small set of C++ files:

- `SatiscopeLink.uplugin`: JSON manifest that tells Unreal Engine the plugin name, version (`0.2.0`), and that it has one C++ module (`SatiscopeLink`) and no game assets.
- `Source/SatiscopeLink/SatiscopeLink.Build.cs`: C# build file listing the modules our code uses (`Core`, `CoreUObject`, `Engine`, `HTTPServer`, `FactoryGame`, plus private `Json` for building JSON text). It also reads `VersionName` straight from `SatiscopeLink.uplugin` and passes it to the C++ compiler as `SATISCOPE_MOD_VERSION`, so the version only lives in one place. Adding `FactoryGame` gives our C++ code access to Satisfactory's own headers (such as `FGGameState.h`), much like adding a package to `package.json` in Node.js. Unreal automatically brings along the public modules that `FactoryGame` itself depends on, so we only had to add that one name.
- `Source/SatiscopeLink/Private/SatiscopeLinkModule.cpp`: three lines that register the module with Unreal Engine.
- `Source/SatiscopeLink/Public/SatiscopeServer.h` and `Private/SatiscopeServer.cpp`: the `USatiscopeServer` world subsystem that owns port 8093, route handles, snapshots, and tick callbacks.
- `Source/SatiscopeLink/Private/SatiscopeHelpers.h`: tiny shared helper functions (compact JSON writer alias, safe finite numbers, `HH:MM:SS` formatting).
- `Source/SatiscopeLink/Private/SatiscopePower.h` and `SatiscopePower.cpp`: reads power circuits from `AFGCircuitSubsystem` to build `getPower`.
- `Source/SatiscopeLink/Private/SatiscopeProgression.h` and `SatiscopeProgression.cpp`: reads progression state (Space Elevator, HUB, MAM, alternate recipes, collectibles) to build `getProgression`.
- `Source/SatiscopeLink/Private/SatiscopeInventory.h` and `SatiscopeInventory.cpp`: reads Dimensional Depot (`getCentralStorage`) and player inventories/equipment (`getPlayer`).
- `Source/SatiscopeLink/Private/SatiscopeSlicer.h`: reusable time-budgeted sliced copy base (`ISlicedJob`) with a shared 1 ms per-tick budget.
- `Source/SatiscopeLink/Private/SatiscopeFluids.h` and `SatiscopeFluids.cpp`: sliced collector for `getFluids` (buffers, pumps, pipes, pipe connections, networks, and fluid colors).
- `Source/SatiscopeLink/Private/SatiscopeMachines.h` and `SatiscopeMachines.cpp`: sliced collectors for `getFactory`, `getGenerators`, `getExtractor`, and `getProdStats`.

## Why there are `.h` and `.cpp` files

In JavaScript, one `.js` file defines a class and its methods together, and another file imports what it needs at runtime.

C++ splits that into two files because each `.cpp` file is compiled into machine code on its own before the linker stitches them together:

- **Header file (`.h`)**: the table of contents. It declares what a class is called, what functions it has, and what fields it holds, without the function bodies. Other `.cpp` files read the header so the compiler knows how to call those functions.
- **Source file (`.cpp`)**: the implementation. It contains the actual code for the functions declared in the `.h` file.

`#pragma once` at line 1 of `SatiscopeServer.h` tells the compiler to read that header at most once per `.cpp` file, even if two other headers both include it.

## C++ basics used in our mod

### `#include`

`#include "SatiscopeServer.h"` pastes the contents of that header file into the `.cpp` file before compiling. It is closer to text insertion than a JavaScript `import`, which is why headers stay small and only declare what callers need.

In `SatiscopeServer.h`, lines 9 and 10 write `class IHttpRouter;` and `struct FHttpServerRequest;`. Those are forward declarations: they tell the compiler "these types exist, I only mention them by pointer or reference here", so the header does not have to pull in their full definitions. `SatiscopeServer.cpp` then `#include`s the full headers when it actually uses them.

### Types

Every variable, parameter and return value has a fixed type checked at compile time:

- `void`: returns nothing.
- `bool`: `true` or `false`.
- `uint32`: an unsigned 32-bit integer (0 to 4,294,967,295). Used for `Port = 8093`.
- `FString`: Unreal's string type. `TEXT("...")` wraps a string literal in Unreal's wide-character encoding.
- `TArray<FString>`: Unreal's growable array (like a JavaScript `Array` that only holds strings).
- `TMap<FString, FString>`: Unreal's key-value map (like a JavaScript `Map` from string to string). We use `Snapshots` to store the last finished JSON string for each endpoint name.
- `TWeakObjectPtr<AFGBuildableSubsystem>`: a "weak" pointer to a game object. Unlike a normal pointer, it becomes null automatically if Unreal destroys the object first. Calling `.Get()` safely gives you either the live object or `nullptr`, preventing crashes during world shutdown.
- `constexpr`: a value known at compile time (`constexpr uint32 Port = 8093;`), like a compile-time `const`.
- `&&` (rvalue reference) and `MoveTemp(...)`: in `PublishSnapshot(const FString& EndpointName, FString&& JsonBody)`, the double `&&` means the caller is handing over a temporary string that we can steal instead of copying all its characters. `MoveTemp(JsonBody)` moves the internal text buffer straight into the `Snapshots` map.
- `using FCompactJsonWriter = ...;`: a type alias (like a TypeScript `type` alias) that gives a long template type a short name.

### Values, references (`&`) and pointers (`*`)

In JavaScript, objects are always passed by reference. In C++, passing a plain value copies it, so you choose explicitly:

- **Reference (`&`)**, as in `const FHttpServerRequest& Request`: an alias to the caller's object. No copy is made, and a reference cannot be null.
- **Pointer (`*`)**, as in `const TArray<FString>* Host`: holds a memory address, or `nullptr` (nothing). `Request.Headers.Find(TEXT("Host"))` returns a pointer because the `Host` header might be missing. You check `if (Host)` before reading it, use `->` to call a method through a pointer (`Host->Num()`), and `*Host` to reach the array itself (`(*Host)[0]`).

### Smart pointers (`TSharedPtr` and `TUniquePtr`)

JavaScript has a garbage collector that frees objects when nothing points to them. Standard C++ has no garbage collector, so Unreal provides smart pointers that free memory automatically:

- **`TSharedPtr<IHttpRouter>`** (shared ownership): like a JavaScript object reference with a reference count. Multiple places can hold a `TSharedPtr` to the same router. When the last one is cleared (`Router.Reset()`), the object can be freed.
- **`TUniquePtr<FHttpServerResponse>`** (single ownership): only one owner exists at a time. You cannot copy it; you hand ownership over with `MoveTemp(Response)`, which transfers the response to `OnComplete` and leaves the local variable empty.

### `const`

`const` means "cannot be changed", and where you put it matters:

- `const FHttpServerRequest& Request`: `HandleInfo` promises not to modify the incoming request.
- `const TCHAR* Section`: the characters at `Section` are read-only.

### `namespace` and `inline`

- An unnamed `namespace { ... }` (in `SatiscopeServer.cpp`) makes helpers private to that `.cpp` file, like non-exported helpers in a JavaScript module.
- A named `namespace Satiscope { ... }` (in `SatiscopeHelpers.h` and `SatiscopePower.h`) groups shared functions under a prefix (`Satiscope::BuildPowerSnapshot`) so their names do not clash with Unreal or Satisfactory classes, similar to importing `import * as Satiscope from ...`.
- `inline` on a function in a `.h` file (like `SafeNumber` and `FormatHMS` in `SatiscopeHelpers.h`) tells the linker it is fine if multiple `.cpp` files include that header and see the same function definition. Without `inline`, the linker would complain about duplicate symbols.

### `UCLASS()`, `GENERATED_BODY()`, and interfaces

In `SatiscopeServer.h`, `USatiscopeServer` inherits from `UWorldSubsystem` and implements `IFGFactoryTickHandlerInterface` (`: public UWorldSubsystem, public IFGFactoryTickHandlerInterface`). In C++, a class can inherit from more than one base class. `UWorldSubsystem` manages our lifetime per game world, while `IFGFactoryTickHandlerInterface` is an interface (like a TypeScript `interface`) that lets `AFGBuildableSubsystem` call our `PostFactoryTick` after every factory simulation step.

- `UCLASS()` and `GENERATED_BODY()` are macros read by UnrealHeaderTool (UHT) before the C++ compiler runs.
- UHT generates `SatiscopeServer.generated.h` with the reflection glue Unreal needs to discover `USatiscopeServer` automatically and create one instance per game world.
- `override` on `OnWorldBeginPlay`, `Deinitialize`, and `PostFactoryTick` asks the compiler to verify that those functions actually match virtual functions on the parent classes.

## Walkthrough of `SatiscopeServer.cpp`

### `DEFINE_LOG_CATEGORY_STATIC(LogSatiscope, Log, All);`

Creates a log channel named `LogSatiscope` for this file. Calls to `UE_LOG(LogSatiscope, ...)` show up under that name in `FactoryGame.log`.

### `ForceLoopback()`

Satisfactory's `DefaultEngine.ini` binds HTTP listeners on every network interface. Before we open port 8093, `ForceLoopback()` reads `ListenerOverrides` from section `[HTTPServer.Listeners]` in Unreal's in-memory config (`GConfig`), appends `(Port=8093,BindAddress=localhost)` if it is not already there, and writes the array back to memory. It does not touch any file on disk and does not change other ports.

### `LeaveOutOfSaveModList(const UWorld& World)`

The mod loader (SML) writes the name of every loaded mod into the save, and warns when one is missing later. Our mod adds nothing to the world, so that warning would be wrong. SML keeps a list of mods to leave out, `IgnoredModReferences`, and this function adds `SatiscopeLink` to it.

- `FindObject<UClass>(...)` looks SML's class up by name while the game runs, a bit like `globalThis['SMLWorldModule']` in JavaScript. Without SML it gives `nullptr` and the function stops. This way our mod does not need SML to build or run.
- `FindFProperty<FArrayProperty>(...)` finds the list inside that class by name, like `object['IgnoredModReferences']`. `CastField<FStrProperty>(List->Inner)` checks that it really holds strings. C++ would not notice a wrong type by itself and could damage memory.
- `ForEachObjectOfClass(ModuleClass, [&World, List](UObject* Module) { ... })` runs a small function for every object of that class. `[&World, List]` names the outside variables it may use. A JavaScript arrow function gets those automatically.
- `AddUnique` adds our name only if it is not there yet. The names of other mods stay as they are.

The list lives in memory and belongs to one world, so it is filled again for each world.

### `IsLocalHost(const FHttpServerRequest& Request)`

Checks the HTTP `Host` header against DNS rebinding. A malicious website can point its own domain at `127.0.0.1`, making the browser send `Host: evil.example:8093`. `Request.Headers.Find(TEXT("Host"))` returns a pointer to the list of values for that header. The function returns `true` only when there is exactly one `Host` header and it equals `127.0.0.1:8093` or `localhost:8093`.

### `USatiscopeServer::OnWorldBeginPlay(UWorld& World)`

Unreal calls this when a world starts running.

1. `Super::OnWorldBeginPlay(World);` runs the parent class's version first.
2. `if (!World.IsGameWorld() || World.GetNetMode() == NM_Client) return;` skips non-game worlds (such as editor previews) and co-op clients (only solo, host and dedicated servers serve data).
3. Calls `LeaveOutOfSaveModList(World)`. Unreal runs this function before SML writes its list, at the end of the same step (`UWorld::BeginPlay`).
4. Calls `ForceLoopback()`, gets Unreal's `FHttpServerModule`, and asks for a router on port 8093 (`Server.GetHttpRouter(Port, true)`). If `Router` is null, we log a warning and return. When another program held the port in the game test, the game itself logged `unable to bind` and ran on.
5. Builds `InfoPayload` and binds `GET /getSatiscopeInfo` to `HandleInfo`, saving the handle in `RouteHandles`. Data endpoints are bound through `RegisterEndpoint`, which adds both the route handle and the endpoint name so `getSatiscopeInfo` always lists the exact routes that exist.
6. Registers `this` as a factory tick handler on `AFGBuildableSubsystem` (`TryRegisterFactoryTickHandler`), generates a fresh `WorldId` with `FGuid::NewGuid()`, binds `GET /getChanges` to `HandleChanges`, and adds a lightweight `FTSTicker` callback (`HandleCoreTick`, every 0.1 seconds) that drives `/getChanges` timeouts and 250 ms batching even while paused and refreshes `getSessionInfo` every 0.5 seconds.
7. `Server.StartAllListeners();` starts listening for HTTP requests.

### `USatiscopeServer::Deinitialize()`

Unreal calls this when the world shuts down (for example returning to the main menu or closing the game).

- Removes the `CoreTickerHandle` from `FTSTicker::GetCoreTicker()`.
- Checks `RegisteredBuildableSubsystem.Get()` (via `TWeakObjectPtr`) and calls `RemoveFactoryTickHandler(this)` if the subsystem is still alive.
- Unbinds every route handle in `RouteHandles`, clears `RegisteredEndpoints`, `Snapshots`, and `InfoPayload`, and calls `Router.Reset()`.
- It deliberately does **not** call `Server.StopAllListeners()`, because that would also stop listeners owned by the game itself.

### `RegisterEndpoint`, `PublishSnapshot`, `RebuildInfoPayload`

- `RegisterEndpoint(EndpointName)` binds `GET /<EndpointName>` to one shared handler, `HandleEndpoint`, passing `EndpointName` along as a bound argument (`CreateUObject(this, &USatiscopeServer::HandleEndpoint, EndpointName)` — like `.bind(this, endpointName)` in JavaScript). It appends the name to `RegisteredEndpoints` and calls `RebuildInfoPayload()`.
- `RebuildInfoPayload()` uses Unreal's `TJsonWriter` (from the `Json` module) to write `{"mod":"0.2.0","schema":1,"endpoints":[...]}` into `InfoPayload`. Using a real JSON writer guarantees valid quoting and escaping, like `JSON.stringify` in JavaScript.
- `PublishSnapshot(EndpointName, MoveTemp(Json))` stores the latest completed JSON string in `Snapshots`. Only complete copies are published, never half-built data.

### `PublishSnapshot`, `HandleChanges`, and `FlushChangeWaiters` (`/getChanges`)

`/getChanges` lets the companion wait for the next change instead of polling every endpoint on a timer (like long-polling in HTTP).

- `SameUtf8Bytes` compares the new snapshot with the previous one byte for byte with `FMemory::Memcmp`. We do not use `==` on `FString` or `FUtf8String`, because Unreal's string equality ignores letter case (`"Iron"` equals `"iron"`). When nothing changed, `ChangeSeq` does not go up.
- `int64` is a signed 64-bit integer, large enough that `ChangeSeq` never overflows during a play session. In JavaScript, `number` only stays exact up to `2^53 - 1`, which is still far larger than any session count.
- `FGuid::NewGuid()` makes a random unique ID for each loaded world, like `crypto.randomUUID()` in Node.js. On a world switch, Unreal destroys the old `USatiscopeServer` and creates a new one, so the new world gets a new `WorldId` and starts `ChangeSeq` at `0`.
- `ParseSinceParam` and `ParseWaitParam` read query parameters from `Request.QueryParams`. `LexTryParseString` tries to turn text into a number and returns `false` if it fails or overflows (instead of throwing or silently giving `NaN`).
- When there is nothing newer yet, `HandleChanges` saves a copy of `OnComplete` inside `PendingWaiters` (up to 8 entries). Saving a callback like this is similar to keeping a Promise's `resolve` function in an array in JavaScript.
- Calling `OnComplete` twice crashes Unreal's HTTP server, and never calling it leaves the request hanging. So `FlushChangeWaiters` and `Deinitialize` move waiting items into a local array first, clear the member array, and move each callback out into a local variable before calling it. That guarantees each callback runs exactly once.
- `HandleCoreTick` runs every 0.1 seconds even while the game is paused, so both the 250 ms change-collection window and request timeouts keep working in pause mode. `RemoveAtSwap` removes a finished waiter in constant time by swapping the last item into its slot; the order of waiting requests does not matter.

### `HandleInfo` and `HandleEndpoint`

Both check `IsLocalHost(Request)` first and return HTTP 401 (`EHttpServerResponseCodes::Denied`) if the `Host` header is wrong.

- `HandleInfo` replies with the cached `InfoPayload`.
- `HandleEndpoint` looks up `EndpointName` in `Snapshots`. If no snapshot has been built yet, it replies with HTTP 503 (`EHttpServerResponseCodes::ServiceUnavail`) and `{"error":"not ready"}`. Otherwise it sends the stored JSON copy. HTTP handlers never touch live factory actors directly.

### `UpdateSessionSnapshot()` (`getSessionInfo`)

`getSessionInfo` returns `{"SessionName":"...","IsPaused":false}` (with `SessionName` set to `null` if the game state has not provided a name yet).

- `World->GetGameState<AFGGameState>()` is a C++ template function (the `<AFGGameState>` part asks Unreal to find the world's `AGameStateBase` and safely cast it to Satisfactory's `AFGGameState`, returning `nullptr` if it is missing or a different type).
- `GameState->GetSessionName()` reads the session name; `World->IsPaused()` returns whether the world is paused.
- It runs in `HandleCoreTick` (driven by `FTSTicker::GetCoreTicker()`) rather than `PostFactoryTick`, because the factory tick stops while the game is paused. Updating it from the core ticker keeps `IsPaused` accurate when you press Esc in solo play.

### `PostFactoryTick` and `SatiscopePower.cpp` (`getPower`)

Called on the game thread right after Satisfactory finishes its multi-threaded factory tick. Because no worker threads are changing machines at this moment, it is safe to read factory state and publish finished JSON copies to `Snapshots`. `TimedBuilders` lists every snapshot that is built in one go, with how often it is due (0.5, 2, 5 or 15 seconds). Each tick runs the most overdue ones until 1 ms is used, and the sliced jobs get the rest of that time. `bool (*Build)(UWorld*, FString&)` in that list is a function pointer: a variable that holds a function, like passing a callback in JavaScript. `NoteTickTime` logs an endpoint that took more than 2 ms in one tick.

`BuildPowerSnapshot(World)` builds the `getPower` JSON array, one entry per power circuit group:

- `AFGCircuitSubsystem::mCircuits` is `private`, so we look it up as an `FMapProperty` via Unreal's reflection (`FindFProperty<FMapProperty>`) and walk it with `FScriptMapHelper`. That is the map version of the array reflection in `LeaveOutOfSaveModList`.
- `Cast<UFGPowerCircuit>(RawCircuit)` checks at runtime whether a circuit is a power circuit (returning `nullptr` if not, like `instanceof` in JavaScript).
- Circuits are grouped by `GetCircuitGroupID()` into a `TMap<int32, TArray<UFGPowerCircuit*>>` and sorted with a small lambda (`[](const UFGPowerCircuit& A, const UFGPowerCircuit& B) { ... }`, like `.sort((a, b) => ...)` in JavaScript).
- Every `UFGPowerCircuit` in a group holds the group's totals (`PowerProduction`, `PowerConsumed`, `PowerCapacity`, `PowerMaxConsumed` in MW; `BatteryCapacity` in MWh; `BatteryInput`/`BatteryOutput` in MW). `BatteryPercent` divides stored energy by capacity and scales to `0..100`, guarding against division by zero when a grid has no batteries (`BatteryCapacity == 0`).
- `SafeNumber` turns `NaN` or infinity into `0` for required fields, while `WriteOptionalNumber` simply omits optional numeric fields when they are not finite (so bad numbers are not disguised as `0`). `FormatHMS` converts seconds from `GetTimeToBatteriesEmpty()` and `GetTimeToBatteriesFull()` into `"HH:MM:SS"`.
- Snapshot builders return `bool` (`bool BuildPowerSnapshot(UWorld* World, FString& OutJson)`) and only publish when they return `true`. If a subsystem or reflected property is missing, they log a warning once (`static bool bLoggedMissing`) and return `false`, so the endpoint keeps answering HTTP 503 instead of pretending the world is empty (`[]`). A `static` local variable inside a function keeps its value across calls (like a module-level `let` in JavaScript).

### `SatiscopeProgression.cpp` (`getProgression` — Space Elevator, HUB, and MAM)

`BuildProgressionSnapshot(World)` runs in `PostFactoryTick` every 5 seconds (progression changes rarely).

- `TSubclassOf<UFGItemDescriptor>` is a type-safe Unreal class pointer (similar to passing a constructor class like `class IronPlate` in JavaScript, except the compiler guarantees it is a subclass of `UFGItemDescriptor`).
- `AFGGamePhaseManager::Get(World)` returns the world's Space Elevator phase manager. `GetRemainingPhaseCosts(RemainingCosts)` fills an array passed by reference (an "out parameter": in C++, functions often fill a caller-provided array instead of allocating and returning a new one). Each entry holds `TotalCost` and `RemainingCost`, so `Delivered = Needed - Remaining` without touching private fields.
- `WriteNullableString` writes JSON `null` when an `FString` is empty, following our rule that unknown values are `null` rather than invented text.
- `WriteHub` reads `AFGSchematicManager::Get(World)` for `HighestTier`, the active milestone, and every `EST_Tutorial` and `EST_Milestone` schematic up to `HighestTier`. `AllHub.RemoveAll([HighestTier](...) { ... })` filters the array in place (like `.filter(...)` in JavaScript), capturing `HighestTier` by value in the lambda's `[HighestTier]` brackets.
- `WriteSchematicRewards` inspects each `UFGUnlock*` with `Cast<UFGUnlockRecipe>`, `Cast<UFGUnlockInventorySlot>`, and `Cast<UFGUnlockArmEquipmentSlot>` to turn the game's unlock subclasses into plain JSON objects. For other unlock types (such as `UFGUnlockInfoOnly`), it checks for a `protected` `mUnlockName` text property via `FindFProperty<FTextProperty>`.
- `WriteMam` reads `AFGResearchManager::Get(World)` strictly read-only: `GetAllResearchTrees`, `GetAllCompletedResearch`, `GetResearchBeingConducted`, and `GetOngoingResearchTimeLeft`. For waiting hard drives, it reflects `mUnclaimedHardDriveData` (`FHardDriveData::StaticStruct()`) instead of calling any claim/reroll/UI-object helper.
- `ExtractResearchNodeLayout` uses `TFieldIterator<FStructProperty>` to inspect Blueprint-defined properties on each `UFGResearchTreeNode` at runtime (`Coordinates` and `Parents`), matching by field prefix because Unreal appends a GUID suffix to Blueprint struct field names. If a node lacks coordinates, it writes `null`.
- `WriteAlternateRecipes` fetches all `ESchematicType::EST_Alternate` schematics from `AFGSchematicManager`, checks `IsSchematicPurchased` and `AreSchematicDependenciesMet`, and emits their tier and unlocked recipes.
- `WriteCollectibles` reads `AFGScannableSubsystem::GetAvailableItemPickups()` and `GetAvailableDropPods()`, testing each world-wide `FGuid` with `DoesPickupExist` and `HasDropPodBeenLooted`. Because the subsystem holds cooked metadata for the whole map, counts stay accurate even for far-away unloaded regions.

### `SatiscopeInventory.cpp` (`getCentralStorage` and `getPlayer`)

`BuildCentralStorageSnapshot(World)` reads the Dimensional Depot without ever calling `TryRemove...` or `Upload...` functions:

- `IsCentralStorageBuilt()` only checks if at least one Depot uploader exists in the world, so `IsCentralStorageResearched` also scans purchased schematics for Depot unlocks (`UFGUnlockCentralStorageItemLimit`, `UploadSpeed`, `UploadSlots`, or a `CentralStorage` recipe).
- For each built `AFGCentralStorageContainer` where `IsUploadingToCentralStorage()` is true, we read its `UFGInventoryComponent` via `GetSizeLinear()` and `GetStackFromIndex(Idx, Stack)` to find which item is uploading, and add `60.0 / TimeToUpload` (items/min) into `UploadRates` (`TMap<TSubclassOf<UFGItemDescriptor>, double>`).
- `TPair<Key, Value>` is Unreal's key-value pair when looping over a `TMap` with a range-based `for` loop (`for (const TPair<...>& Entry : Map)`), similar to `for (const [k, v] of map)` in JavaScript.
- `ConvertInventoryAmount` checks `UFGItemDescriptor::GetForm(ItemClass)`: fluids and gases are stored in litres in Satisfactory inventories, so dividing by `1000.0` converts them to m³.

`BuildPlayerSnapshot(World)` runs every 0.5 seconds in `PostFactoryTick` to build `getPlayer`:

- `TActorIterator<AFGCharacterPlayer>(World)` walks every player actor in the world (including offline co-op pioneers sitting down). `IsValid(Player)` checks both that the pointer is non-null and that Unreal has not marked the actor for destruction.
- `Player->GetInventory()` gives the player's main inventory. We walk `0..GetSizeLinear()-1` in order so `Slots` keeps exact slot positions (including empty slots with `null` class/name), while also accumulating `Summed` into `Inventory` for full FRM contract compatibility.
- `ResolveEquippedItem` reads `GetActiveEquipmentItem(Slot)` (falling back to `GetEquipmentSlot(Slot)`) for `ES_ARMS` (`Hands`), `ES_BODY` (`Body`), `ES_BACK` (`Back`), `ES_HEAD` (`Head`), and `ES_LEGS` (`Legs`).
- `Player->GetVelocity().Size()` is in Unreal units (`cm/s`); multiplying by `0.036` converts to `km/h`.

### `SatiscopeSlicer.h` and `SatiscopeFluids.cpp` (sliced copying and `getFluids`)

Large factories have thousands of pipes and machines, so copying everything in one tick would cause frame stutters. `ISlicedJob` splits a copy across multiple `PostFactoryTick` calls with a 1 ms budget (`SliceTimeBudgetSeconds = 0.001`):

- `virtual ... = 0` marks a "pure virtual" method in C++ (an abstract method that every subclass must implement: `BeginCopy`, `ProcessItem`, `FinishCopy`).
- `final` on `class FFluidsSlicedJob final : public ISlicedJob` says no further class will inherit from it.
- Between ticks, `Queue` stores `TWeakObjectPtr<UObject>` rather than raw pointers. If a player dismantles a pipe or machine while a copy is halfway done, `Queue[Cursor].Get()` safely returns `nullptr` and `ProcessItem` skips it.
- `Snapshots` is updated only when `Cursor >= Queue.Num()` and `FinishCopy()` returns the complete JSON string, so HTTP callers never see half-built data. Completion timing is logged at `Verbose` level (debug only).
- `FArraySlicedJob` is for answers that are one list. `ProcessItem` calls `AddRow`, which turns that one row into text at once. The text of a large world is several MB, so writing it all at the end would make the game stutter. `FUtf8String` holds the text in the form it is sent in.
- `USatiscopeServer` holds `TArray<TUniquePtr<Satiscope::ISlicedJob>> SlicedJobs` and rotates `NextSlicedJobIndex` across ticks so every sliced endpoint gets a fair turn within the shared 1 ms budget.
- `FFluidsSlicedJob` reflects `AFGPipeSubsystem::mNetworks`, walks every `AFGBuildablePipeBase` and `AFGBuildableFactory` in slices, extracts `Buffers`, `Pumps`, `Pipes`, and every `UFGPipeConnectionComponent` (for pipe-graph walking), multiplies `m3/s` flow values by `60` for `m3/min`, and reads `GetFluidColor` / `GetGasColor` as `#RRGGBB`.

### `SatiscopeMachines.cpp` (`getFactory`)

`FFactorySlicedJob` reuses `ISlicedJob` to copy every `AFGBuildableManufacturer` (smelters, constructors, assemblers, refineries, blenders, etc.) across ticks within the 1 ms budget:

- `Buildables->GetTypedBuildable<AFGBuildableManufacturer>(Manufacturers)` asks `AFGBuildableSubsystem` for only manufacturer buildables (a C++ template function where `<AFGBuildableManufacturer>` filters by subclass).
- For each machine, we read `GetCurrentRecipe()`, `GetProductionCycleTime()` (seconds per cycle at current clock speed), `GetCurrentProductionBoost()` (Somersloop multiplier on outputs only), `GetProductivity()` (`0..1`, multiplied by `100` for percent), `GetCurrentPotential()` (`0..2.5`, multiplied by `100` for `ManuSpeed`), and `GetInputInventory()` / `GetOutputInventory()`.
- Shared helpers `CollectInventorySummary`, `ReadPowerInfo`, and `CountOverclockItems` live in `SatiscopeHelpers.h` so `getFactory`, `getGenerators`, and `getExtractor` format inventories, power circuits, and Power Shards/Somersloops identically.
- `FGeneratorsSlicedJob` (`getGenerators`) walks `AFGBuildableGenerator` in slices and uses `Cast<AFGBuildableGeneratorGeoThermal>`, `Cast<AFGBuildableGeneratorFuel>`, and `Cast<AFGBuildableGeneratorNuclear>` to read subclass-specific fields: supplemental water rate (`m3/s * 60` for `m3/min`), fuel energy values (`GetEnergyValue` in MJ, only checking already-loaded `TSoftClassPtr::Get()` so we never stall the game thread loading assets), waste inventory, and `mCurrentGeneratorNuclearWarning` via `FEnumProperty` reflection.
- `FExtractorSlicedJob` (`getExtractor`) walks `AFGBuildableResourceExtractor` (which covers miners, oil/water extractors, and fracking extractors) in slices. It reads the extracted resource through `TScriptInterface<IFGExtractableResourceInterface>` (`GetExtractableResource()` -> `GetResourceClass()`) and uses `GetExtractionPerMinute()`, which already returns items/min for solids and m3/min for fluids.
- `FProdStatsSlicedJob` (`getProdStats`) queues all manufacturers, extractors, and fuel generators and sums `CurrentProd`, `MaxProd`, `CurrentConsumed`, and `MaxConsumed` per `TSubclassOf<UFGItemDescriptor>` in slices. Manufacturer outputs scale by `GetCurrentProductionBoost()` (Somersloops); fuel generator burn rates divide `PowerProductionCapacity * 60` by `GetEnergyValue` (multiplied by `1000` for fluids to convert MJ/L to MJ/m3).

### `SatiscopeTransport.cpp` (storage, trains, vehicles, drones, and switches)

- `FStorageInvSlicedJob` (`getStorageInv`) walks `AFGBuildableStorage` in slices and uses `CollectInventorySummary` to report `Inventory`, `Slots`, and `SlotsUsed`. It skips `AFGCentralStorageContainer` using `Storage->IsA<AFGCentralStorageContainer>()` (`IsA<T>()` is Unreal's fast subclass check, like `obj instanceof T` in JavaScript), because Dimensional Depot uploaders belong in `getCentralStorage` rather than normal storage alerts.
- `BuildTrainsSnapshot` (`getTrains`) asks `AFGRailroadSubsystem::GetAllTrains` every 0.5 seconds. It reads `GetFirstVehicle()` for location/speed (`cm/s * 0.036` -> `km/h`), `GetTimeTable()` for `TimeTable` and current `TrainStation`, `IsDerailed()` / `HasPendingCollision()`, `GetTrainStatus()`, `GetDockingState()`, `GetSelfDrivingError()`, and `mConsistData.Vehicles` (casting freight cars to `AFGFreightWagon` for `GetFreightInventory()`).
- `BuildTrainStationSnapshot` (`getTrainStation`) asks `AFGRailroadSubsystem::GetAllTrainStations` every 2 seconds and uses `StationId->GetStation()->GetName()` as `ID` (so it matches the save's `Build_TrainStation_C_...` name) with `StationId->GetStationName()` for the player-given name.
- `BuildElevatorsSnapshot` (`getElevators`) walks `AFGBuildableElevator` every 2 seconds and calls `GetFloorStopInfos(Stops)` to list each floor's `FloorName` and relative `Height` in cm (sorted bottom-to-top).
- `BuildSwitchesSnapshot` (`getSwitches`) walks `AFGBuildableCircuitSwitch` every 0.5 seconds, reading `IsSwitchOn()`, `GetCircuitID0()` (`Primary`), `GetCircuitID1()` (`Secondary`), the building tag (`GetBuildingTag_Implementation()`), and casting to `AFGBuildablePriorityPowerSwitch` for `GetPriority()` (`-1` for regular switches).
- `BuildVehiclesSnapshot` (`getVehicles`) asks `AFGVehicleSubsystem::GetAllVehicles()` every 0.5 seconds. Each `AFGWheeledVehicleIdentifier` holds the always-loaded route (`GetVehicleRoute()` GUIDs resolved against `GetDockingStations()`), `IsAutopilotEnabled()`, `IsCurrentlyDocking()`, and `GetAutopilotErrorStatus()`. When the owning `AFGWheeledVehicle` actor is loaded, we also read `GetVehicleLocationAndRotation`, `GetSpeedInKMH()`, `IsInAir()`, `HasFuel()`, `GetAutopilotFuelConsumption()` / `GetManualFuelConsumption()`, `GetDriver()`, and storage/fuel inventories.
- `BuildDroneSnapshot` (`getDrone`) asks `AFGDroneSubsystem::GetAllDrones()` every 0.5 seconds, reading home/paired/destination station tags through `AFGDroneStationInfo`, drone speed (`GetVelocity().Size() * 0.036` -> `km/h`), `GetFlyingMode()`, and cargo via `GetStorageInventory()`.
- `BuildDroneStationSnapshot` (`getDroneStation`) walks `AFGDroneSubsystem::GetAllStations()` every 2 seconds, combining `AFGDroneStationInfo` (`GetDroneStatus()`, `Native_GetActiveFuelInfo()`, `GetAverageTotalIncomingItemRate()`, `GetAverageTotalOutgoingItemRate()`, `GetAverageRoundTripTime()`) with the buildable's `FuelInventory`, `InputInventory`, and `OutputInventory`.
- `BuildTruckStationSnapshot` (`getTruckStation`) walks `AFGVehicleSubsystem::GetDockingStations()` every 2 seconds, reading `AFGDockingStationIdentifier` for name and `GetStationStatus()`, plus `AFGBuildableDockingStation` for `GetIsInLoadMode()`, `GetItemTransferRate()` (`items/s`), `GetMaximumStackTransferRate()` (`stacks/s`), `GetVehicleFuelConsumptionRate()` (`fuel items/s`), and fuel/cargo inventories.
- `BuildResourceSinkSnapshot` (`getResourceSink`) reads `AFGResourceSinkSubsystem` on `EResourceSinkTrack::RST_Default` every 2 seconds (`GetNumTotalPoints`, `GetNumCoupons`, `GetNumPointsToNextCoupon`, and `GetProgressionTowardsNextCoupon() * 100` for `0..100%`).

### `SatiscopeWorld.cpp` (static map layers and world objects)

Map layers can contain thousands of segments, so each layer uses `ISlicedJob` with a 15-second refresh interval (`StaticLayerRefreshSeconds = 15.0f`) and shares the 1 ms per-tick time budget.

- `CollectSplinePoints` works on any class implementing `IFGSplineBuildableInterface` (belts, pipes, train rails, hypertubes). It samples `USplineComponent::GetLocationAtDistanceAlongSpline` every 200 cm in world space (falling back to transforming `GetSplinePointData()` or the two endpoint connections).
- `WarnIfUnexpectedLightweight` checks `AFGLightweightBuildableSubsystem::GetAllLightweightBuildableInstances()` (read-only, never spawning temporary actors) so we log a warning if a layer ever turns up as actor-less lightweight instances.
- `FBeltsSlicedJob` (`getBelts`) walks `AFGBuildableConveyorBelt` and computes `ItemsPerMinute = (GetSpeed() / ITEM_SPACING) * 60` (`120 cm` spacing -> 60/120/270/480/780/1200 items/min).
- `TSplineLayerSlicedJob<TBuildable>` is a C++ class template (like a generic class in TypeScript) that turns any `IFGSplineBuildableInterface` subclass into a 15-second sliced job without duplicating code. It powers `getPipes` (`AFGBuildablePipeline`), `getTrainRails` (`AFGBuildableRailroadTrack`), and `getHypertube` (`AFGBuildablePipeHyper`).
- `FCablesSlicedJob` (`getCables`) walks `AFGBuildableWire` in slices and emits `location0` and `location1` (including `.z` for 3D cable lines) from the connected `UFGCircuitConnectionComponent` positions, falling back to `GetConnectionLocation(0/1)`.
- `TPointLayerSlicedJob<TBuildable>` is a sliced point-layer template that reads both persistent actors from `AFGBuildableSubsystem` and any actor-less lightweight instances from `AFGLightweightBuildableSubsystem::GetAllLightweightBuildableInstances()` (read-only, without spawning temporary actors). It powers `getPowerPoles` (`AFGBuildablePowerPole`) and `getHyperEntrance` (`AFGPipeHyperStart`).
- `FResourceNodeSlicedJob` (`getResourceNode`) walks `AFGResourceNodeBase` via `TActorIterator` in slices (skipping surface boulder deposits) and reads `GetResourceName()`, `GetResourceClass()`, `GetResourcePurity()` (when castable to `AFGResourceNode`), `GetResourceForm()`, `GetResourceNodeType()`, and `IsOccupied()` (`Exploited`).
- `BuildPowerSlugSnapshot` (`getPowerSlug`) reads `AFGScannableSubsystem::GetAvailableItemPickups()` every 15 seconds (never iterating loaded actors, so far-away slugs stay on the map), filters to `Crystal`/`Slug` classes where `DoesPickupExist(ActorGuid)` is true, and extracts the actor name from `Actor.ToSoftObjectPath().GetSubPathString()` without loading the actor.
- `BuildArtifactsSnapshot` (`getArtifacts`) uses the same `AFGScannableSubsystem::GetAvailableItemPickups()` list, filtering to Somersloops (`WAT1`) and Mercer Spheres (`WAT2`) that still exist in the world.
- `BuildDropPodSnapshot` (`getDropPod`) reads all crash sites from `AFGScannableSubsystem::GetAvailableDropPods()` (checking `HasDropPodBeenLooted`) and enriches any currently loaded `AFGDropPod` actor with `HasBeenOpened()` and `GetUnlockCost()` (`RequiredItem` or `RequiredPower`), without force-loading unloaded world cells. In `SatiscopeServer.cpp`, `bEnableDropPodEndpoint` is intentionally `false` until the other 27 FRM endpoints pass their game test, so the companion does not auto-switch from FRM yet.

## From world load to answer sent

Here is the full sequence inside the game when a world opens, answers a request, and closes:

1. **World loads -> `OnWorldBeginPlay(UWorld& World)`**: Unreal creates one `USatiscopeServer` instance for the loaded `UWorld` and calls `OnWorldBeginPlay`. It checks that this is a real game world with authority (not a co-op client), writes the in-memory loopback override for port `8093`, asks `FHttpServerModule` for a router on port `8093`, binds `GET /getSatiscopeInfo` to `HandleInfo` (`BindRoute`), and calls `StartAllListeners()`.
2. **Request arrives -> `HandleInfo(Request, OnComplete)`**: Unreal's HTTP listener accepts a TCP connection on `127.0.0.1:8093`, parses the HTTP headers, and invokes the handler registered by `BindRoute`. `HandleInfo` checks `IsLocalHost(Request)` (rejecting non-localhost `Host` headers with HTTP `401` via `EHttpServerResponseCodes::Denied`), builds the JSON response, hands ownership of the `TUniquePtr` to `OnComplete(MoveTemp(Response))`, and returns `true`.
3. **World closes -> `Deinitialize()`**: When you return to the main menu, load another save, or exit the game, Unreal destroys the `UWorld` and calls `Deinitialize()` on our subsystem. Our code removes the core ticker, removes the factory tick handler from `AFGBuildableSubsystem`, unbinds every route handle in `RouteHandles`, clears `Snapshots`, and calls `Router.Reset()`.

### Why `Deinitialize()` must let go manually

In JavaScript, closing a page or dropping a reference lets the garbage collector clean things up later. In C++ inside Unreal, `FHttpServerModule` and `FTSTicker::GetCoreTicker()` live for the whole lifetime of the game process, **longer than a single `UWorld`**. When we call `BindRoute`, `AddTicker`, or `AddFactoryTickHandler`, those systems store callbacks pointing at `this` (`USatiscopeServer`).

If `Deinitialize()` did not unbind all routes, remove the ticker and factory tick handler, and call `Router.Reset()`:

- Routes and timers would stay registered after the world closed.
- The next world load would bind duplicate handlers, or a request arriving during a reload could hit a destroyed world's subsystem.
- Calling `Router.Reset()` releases our `TSharedPtr` reference without calling `StopAllListeners()`, so any listeners owned by the game itself keep running.

## Compile errors met on the first build

None. Both `FactoryEditor` (Win64 Development) and the Alpakit Shipping package (`FactoryGameSteam` and `FactoryGameEGS`) compiled and linked `SatiscopeLink` with zero errors and zero warnings in our files.

## How to build and package it yourself

Keep the source in `C:\Users\Douwe\Projects\Satiscope\mod\SatiscopeLink` and copy changes to `D:\SatisfactoryModding\SatisfactoryModLoader\Mods\SatiscopeLink` before building. Point `TEMP` and `TMP` to `D:` so build caches stay off `C:`.

### 1. Copy the mod into the starter project

```powershell
Copy-Item -Recurse -Force C:\Users\Douwe\Projects\Satiscope\mod\SatiscopeLink\* D:\SatisfactoryModding\SatisfactoryModLoader\Mods\SatiscopeLink\
```

### 2. Build the Editor target (checks compilation quickly)

```powershell
New-Item -ItemType Directory -Force D:\SatisfactoryModding\tmp, D:\SatisfactoryModding\logs | Out-Null
$env:TEMP = 'D:\SatisfactoryModding\tmp'
$env:TMP = 'D:\SatisfactoryModding\tmp'
& 'D:\SatisfactoryModding\UnrealEngine-CSS\Engine\Build\BatchFiles\Build.bat' `
  FactoryEditor Win64 Development `
  -Project='D:\SatisfactoryModding\SatisfactoryModLoader\FactoryGame.uproject' `
  -WaitMutex *>&1 | Tee-Object -FilePath 'D:\SatisfactoryModding\logs\build-editor.log'
```

### 3. Package for Windows (Steam and Epic Shipping) with Alpakit

```powershell
$env:TEMP = 'D:\SatisfactoryModding\tmp'
$env:TMP = 'D:\SatisfactoryModding\tmp'
& 'D:\SatisfactoryModding\UnrealEngine-CSS\Engine\Build\BatchFiles\RunUAT.bat' `
  -ScriptsForProject='D:\SatisfactoryModding\SatisfactoryModLoader\FactoryGame.uproject' `
  PackagePlugin `
  -project='D:\SatisfactoryModding\SatisfactoryModLoader\FactoryGame.uproject' `
  -clientconfig=Shipping -serverconfig=Shipping -utf8output `
  -DLCName=SatiscopeLink -build -platform=Win64 -nocompileeditor -installed `
  *>&1 | Tee-Object -FilePath 'D:\SatisfactoryModding\logs\package-satiscopelink.log'
```

The output zip lands at:

`D:\SatisfactoryModding\SatisfactoryModLoader\Saved\ArchivedPlugins\SatiscopeLink\SatiscopeLink-Windows.zip`

## Optional exercise

Try changing a log message, rebuilding, and undoing it:

1. In `mod/SatiscopeLink/Source/SatiscopeLink/Private/SatiscopeServer.cpp`, add this line right after `Server.StartAllListeners();` in `OnWorldBeginPlay`:
   ```cpp
   UE_LOG(LogSatiscope, Log, TEXT("SatiscopeLink listening on 127.0.0.1:%u"), Port);
   ```
2. Copy `mod/SatiscopeLink` into `D:\SatisfactoryModding\SatisfactoryModLoader\Mods\SatiscopeLink` and run step 2 above. Because the rest of the project is already compiled, only `SatiscopeLink` recompiles.
3. Undo the line with `git checkout -- mod/SatiscopeLink/Source/SatiscopeLink/Private/SatiscopeServer.cpp` and copy it back to `D:` so both folders match again.
