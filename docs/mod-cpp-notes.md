# Reading the Satiscope mod in C++

This note explains the C++ in `mod/SatiscopeLink/` using our own files, compared with JavaScript where that helps.

The mod has four source files and one manifest:

- `SatiscopeLink.uplugin`: JSON manifest that tells Unreal Engine the plugin name and that it has one C++ module (`SatiscopeLink`) and no game assets.
- `Source/SatiscopeLink/SatiscopeLink.Build.cs`: C# build file listing the modules our code uses (`Core`, `CoreUObject`, `Engine`, `HTTPServer`, `FactoryGame`). Adding `FactoryGame` gives our C++ code access to Satisfactory's own headers (such as `FGGameState.h`), much like adding a package to `package.json` in Node.js. Unreal automatically brings along the public modules that `FactoryGame` itself depends on, so we only had to add that one name.
- `Source/SatiscopeLink/Private/SatiscopeLinkModule.cpp`: three lines that register the module with Unreal Engine.
- `Source/SatiscopeLink/Public/SatiscopeServer.h`: the header file that declares our `USatiscopeServer` class.
- `Source/SatiscopeLink/Private/SatiscopeServer.cpp`: the source file that implements what `USatiscopeServer` does.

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
- `constexpr`: a value known at compile time (`constexpr uint32 Port = 8093;`), like a compile-time `const`.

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

### `namespace`

In `SatiscopeServer.cpp`, `Port`, `ForceLoopback`, `LeaveOutOfSaveModList` and `IsLocalHost` sit inside an unnamed `namespace { ... }`. That makes them private to this `.cpp` file, like non-exported helpers in a JavaScript module.

### `UCLASS()` and `GENERATED_BODY()`

In `SatiscopeServer.h`, `USatiscopeServer` inherits from `UWorldSubsystem` (`: public UWorldSubsystem`), which is an Unreal class whose lifetime is managed by the engine, not manually by us.

- `UCLASS()` and `GENERATED_BODY()` are macros read by UnrealHeaderTool (UHT) before the C++ compiler runs.
- UHT generates `SatiscopeServer.generated.h` with the reflection glue Unreal needs to discover `USatiscopeServer` automatically and create one instance per game world.
- `override` on `OnWorldBeginPlay` and `Deinitialize` asks the compiler to verify that those functions actually match virtual functions on `UWorldSubsystem`.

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
5. `Router->BindRoute(...)` registers `GET /getSatiscopeInfo` and connects it to `USatiscopeServer::HandleInfo` on `this` object. The returned `FHttpRouteHandle` (`InfoRoute`) is saved so we can unbind it later.
6. `Server.StartAllListeners();` starts listening for HTTP requests.

### `USatiscopeServer::Deinitialize()`

Unreal calls this when the world shuts down (for example returning to the main menu or closing the game).

- If `Router` and `InfoRoute` are valid, it calls `Router->UnbindRoute(InfoRoute)` and `Router.Reset()`.
- It deliberately does **not** call `Server.StopAllListeners()`, because that would also stop listeners owned by the game itself.

### `USatiscopeServer::HandleInfo(const FHttpServerRequest& Request, const FHttpResultCallback& OnComplete)`

Called on a `GET /getSatiscopeInfo` request.

1. Builds a JSON response (`{"mod":"0.1.0","schema":1}`) with content type `application/json`.
2. If `IsLocalHost(Request)` is false, replaces it with an empty `text/plain` response and status code `Denied` (HTTP 401).
3. Calls `OnComplete(MoveTemp(Response))` to send the response and returns `true` to tell Unreal the request was handled.

## From world load to answer sent

Here is the full sequence inside the game when a world opens, answers a request, and closes:

1. **World loads -> `OnWorldBeginPlay(UWorld& World)`**: Unreal creates one `USatiscopeServer` instance for the loaded `UWorld` and calls `OnWorldBeginPlay`. It checks that this is a real game world with authority (not a co-op client), writes the in-memory loopback override for port `8093`, asks `FHttpServerModule` for a router on port `8093`, binds `GET /getSatiscopeInfo` to `HandleInfo` (`BindRoute`), and calls `StartAllListeners()`.
2. **Request arrives -> `HandleInfo(Request, OnComplete)`**: Unreal's HTTP listener accepts a TCP connection on `127.0.0.1:8093`, parses the HTTP headers, and invokes the handler registered by `BindRoute`. `HandleInfo` checks `IsLocalHost(Request)` (rejecting non-localhost `Host` headers with HTTP `401` via `EHttpServerResponseCodes::Denied`), builds the JSON response, hands ownership of the `TUniquePtr` to `OnComplete(MoveTemp(Response))`, and returns `true`.
3. **World closes -> `Deinitialize()`**: When you return to the main menu, load another save, or exit the game, Unreal destroys the `UWorld` and calls `Deinitialize()` on our subsystem. Our code calls `Router->UnbindRoute(InfoRoute)` and `Router.Reset()`.

### Why `Deinitialize()` must let go manually

In JavaScript, closing a page or dropping a reference lets the garbage collector clean things up later. In C++ inside Unreal, `FHttpServerModule` lives for the whole lifetime of the game process, **longer than a single `UWorld`**. When we call `BindRoute`, the HTTP server stores a callback pointing at `this` (`USatiscopeServer`).

If `Deinitialize()` did not call `UnbindRoute(InfoRoute)` and `Router.Reset()`:

- The route would stay registered on port 8093 after the world closed.
- The next world load would bind a second handler, or a request arriving during a reload could hit a destroyed world's subsystem.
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
