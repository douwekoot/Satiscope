#include "SatiscopeServer.h"

#include "FGGameState.h"
#include "HttpPath.h"
#include "HttpServerModule.h"
#include "HttpServerRequest.h"
#include "HttpServerResponse.h"
#include "IHttpRouter.h"
#include "Misc/ConfigCacheIni.h"
#include "SatiscopeFluids.h"
#include "SatiscopeHelpers.h"
#include "SatiscopeInventory.h"
#include "SatiscopeMachines.h"
#include "SatiscopePower.h"
#include "SatiscopeProgression.h"
#include "SatiscopeSlicer.h"
#include "SatiscopeTransport.h"
#include "SatiscopeWorld.h"
#include "UObject/UObjectHash.h"
#include "UObject/UnrealType.h"

DEFINE_LOG_CATEGORY(LogSatiscope);

#ifndef SATISCOPE_MOD_VERSION
#define SATISCOPE_MOD_VERSION "0.0.0"
#endif

namespace
{
    constexpr uint32 Port = 8093;
    constexpr int32 SchemaVersion = 1;
    constexpr float CoreTickIntervalSeconds = 0.5f;
    constexpr float FastSnapshotIntervalSeconds = 0.5f;
    constexpr float SlowSnapshotIntervalSeconds = 2.0f;
    constexpr float StaticSnapshotIntervalSeconds = 15.0f;
    // Keep getDropPod out of getSatiscopeInfo.endpoints until all other endpoints pass their game test,
    // so LiveSource (src/livesource.js) stays on FRM instead of auto-switching early.
    constexpr bool bEnableDropPodEndpoint = false;

    using Satiscope::FCompactJsonWriter;

    // The game's DefaultEngine.ini binds every listener to all interfaces. Override our port only, in memory.
    void ForceLoopback()
    {
        const TCHAR* Section = TEXT("HTTPServer.Listeners");
        const TCHAR* Key = TEXT("ListenerOverrides");
        const FString Override = FString::Printf(TEXT("(Port=%u,BindAddress=localhost)"), Port);

        TArray<FString> Overrides;
        GConfig->GetArray(Section, Key, Overrides, GEngineIni);
        if (!Overrides.Contains(Override))
        {
            Overrides.Add(Override);
            GConfig->SetArray(Section, Key, Overrides, GEngineIni);
        }
    }

    // SML writes every loaded mod into the save, and warns when one is missing later. We add nothing to the world,
    // so put only our own name on SML's list of mods to leave out. SML reads it after this, at the end of BeginPlay.
    // The list is looked up by name: without SML, or if SML changes it, nothing happens.
    void LeaveOutOfSaveModList(const UWorld& World)
    {
        const UClass* ModuleClass = FindObject<UClass>(nullptr, TEXT("/Script/SML.SMLWorldModule"));
        const FArrayProperty* List = ModuleClass ? FindFProperty<FArrayProperty>(ModuleClass, TEXT("IgnoredModReferences")) : nullptr;
        if (!List || !CastField<FStrProperty>(List->Inner))
        {
            return;
        }
        ForEachObjectOfClass(ModuleClass, [&World, List](UObject* Module)
        {
            if (Module->GetTypedOuter<UWorld>() == &World)
            {
                List->ContainerPtrToValuePtr<TArray<FString>>(Module)->AddUnique(TEXT("SatiscopeLink"));
                UE_LOG(LogSatiscope, Log, TEXT("Left SatiscopeLink out of the save's mod list."));
            }
        });
    }

    // A web page that points its own host name at 127.0.0.1 (DNS rebinding) sends that name as Host.
    bool IsLocalHost(const FHttpServerRequest& Request)
    {
        const TArray<FString>* Host = Request.Headers.Find(TEXT("Host"));
        return Host && Host->Num() == 1
            && ((*Host)[0] == FString::Printf(TEXT("127.0.0.1:%u"), Port)
                || (*Host)[0] == FString::Printf(TEXT("localhost:%u"), Port));
    }

    TUniquePtr<FHttpServerResponse> MakeDeniedResponse()
    {
        TUniquePtr<FHttpServerResponse> Response = FHttpServerResponse::Create(FString(), TEXT("text/plain"));
        Response->Code = EHttpServerResponseCodes::Denied;
        return Response;
    }

    TUniquePtr<FHttpServerResponse> MakeNotReadyResponse()
    {
        TUniquePtr<FHttpServerResponse> Response =
            FHttpServerResponse::Create(FString(TEXT("{\"error\":\"not ready\"}")), TEXT("application/json"));
        Response->Code = EHttpServerResponseCodes::ServiceUnavail;
        return Response;
    }
}

void USatiscopeServer::OnWorldBeginPlay(UWorld& World)
{
    Super::OnWorldBeginPlay(World);
    if (!World.IsGameWorld() || World.GetNetMode() == NM_Client)
    {
        return;
    }

    LeaveOutOfSaveModList(World);
    ForceLoopback();

    FHttpServerModule& Server = FHttpServerModule::Get();
    Router = Server.GetHttpRouter(Port, true);
    if (!Router)
    {
        UE_LOG(LogSatiscope, Warning, TEXT("Port %u is not available."), Port);
        return;
    }

    RebuildInfoPayload();
    if (FHttpRouteHandle Handle = Router->BindRoute(
        FHttpPath(TEXT("/getSatiscopeInfo")),
        EHttpServerRequestVerbs::VERB_GET,
        FHttpRequestHandler::CreateUObject(this, &USatiscopeServer::HandleInfo)))
    {
        RouteHandles.Add(Handle);
    }

    RegisterEndpoint(TEXT("getSessionInfo"));
    RegisterEndpoint(TEXT("getPower"));
    RegisterEndpoint(TEXT("getProgression"));
    RegisterEndpoint(TEXT("getCentralStorage"));
    RegisterEndpoint(TEXT("getPlayer"));
    RegisterEndpoint(TEXT("getFluids"));
    RegisterEndpoint(TEXT("getFactory"));
    RegisterEndpoint(TEXT("getGenerators"));
    RegisterEndpoint(TEXT("getExtractor"));
    RegisterEndpoint(TEXT("getProdStats"));
    RegisterEndpoint(TEXT("getStorageInv"));
    RegisterEndpoint(TEXT("getTrains"));
    RegisterEndpoint(TEXT("getTrainStation"));
    RegisterEndpoint(TEXT("getElevators"));
    RegisterEndpoint(TEXT("getSwitches"));
    RegisterEndpoint(TEXT("getVehicles"));
    RegisterEndpoint(TEXT("getDrone"));
    RegisterEndpoint(TEXT("getDroneStation"));
    RegisterEndpoint(TEXT("getTruckStation"));
    RegisterEndpoint(TEXT("getResourceSink"));
    RegisterEndpoint(TEXT("getBelts"));
    RegisterEndpoint(TEXT("getPipes"));
    RegisterEndpoint(TEXT("getTrainRails"));
    RegisterEndpoint(TEXT("getHypertube"));
    RegisterEndpoint(TEXT("getCables"));
    RegisterEndpoint(TEXT("getPowerPoles"));
    RegisterEndpoint(TEXT("getHyperEntrance"));
    RegisterEndpoint(TEXT("getResourceNode"));
    RegisterEndpoint(TEXT("getPowerSlug"));
    RegisterEndpoint(TEXT("getArtifacts"));
    if (bEnableDropPodEndpoint)
    {
        RegisterEndpoint(TEXT("getDropPod"));
    }
    SlicedJobs.Add(Satiscope::CreateFluidsJob());
    SlicedJobs.Add(Satiscope::CreateFactoryJob());
    SlicedJobs.Add(Satiscope::CreateGeneratorsJob());
    SlicedJobs.Add(Satiscope::CreateExtractorJob());
    SlicedJobs.Add(Satiscope::CreateProdStatsJob());
    SlicedJobs.Add(Satiscope::CreateStorageInvJob());
    SlicedJobs.Add(Satiscope::CreateBeltsJob());
    SlicedJobs.Add(Satiscope::CreatePipesJob());
    SlicedJobs.Add(Satiscope::CreateTrainRailsJob());
    SlicedJobs.Add(Satiscope::CreateHypertubeJob());
    SlicedJobs.Add(Satiscope::CreateCablesJob());
    SlicedJobs.Add(Satiscope::CreatePowerPolesJob());
    SlicedJobs.Add(Satiscope::CreateHyperEntranceJob());
    SlicedJobs.Add(Satiscope::CreateResourceNodeJob());
    UpdateSessionSnapshot();

    TryRegisterFactoryTickHandler();
    CoreTickerHandle = FTSTicker::GetCoreTicker().AddTicker(
        FTickerDelegate::CreateUObject(this, &USatiscopeServer::HandleCoreTick),
        CoreTickIntervalSeconds);

    Server.StartAllListeners();
}

void USatiscopeServer::Deinitialize()
{
    if (CoreTickerHandle.IsValid())
    {
        FTSTicker::GetCoreTicker().RemoveTicker(CoreTickerHandle);
        CoreTickerHandle.Reset();
    }

    if (AFGBuildableSubsystem* Buildables = RegisteredBuildableSubsystem.Get())
    {
        Buildables->RemoveFactoryTickHandler(this);
    }
    RegisteredBuildableSubsystem.Reset();

    // Unbind only: StopAllListeners would also stop the game's own listeners.
    if (Router)
    {
        for (const FHttpRouteHandle& Handle : RouteHandles)
        {
            if (Handle)
            {
                Router->UnbindRoute(Handle);
            }
        }
    }
    RouteHandles.Reset();
    RegisteredEndpoints.Reset();
    Snapshots.Reset();
    InfoPayload.Reset();
    SlicedJobs.Reset();
    NextSlicedJobIndex = 0;
    Router.Reset();
    FastTickElapsed = 0.0f;
    bHasFastTickRun = false;
    SlowTickElapsed = 0.0f;
    bHasSlowTickRun = false;
    StaticTickElapsed = 0.0f;
    bHasStaticTickRun = false;

    Super::Deinitialize();
}

void USatiscopeServer::PostFactoryTick(AFGBuildableSubsystem* Subsystem, float DeltaTime)
{
    UWorld* World = GetWorld();
    if (!World)
    {
        return;
    }

    FastTickElapsed += DeltaTime;
    if (!bHasFastTickRun || FastTickElapsed >= FastSnapshotIntervalSeconds)
    {
        FastTickElapsed = 0.0f;
        bHasFastTickRun = true;
        FString Json;
        if (Satiscope::BuildPowerSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getPower"), MoveTemp(Json));
        }
        if (Satiscope::BuildPlayerSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getPlayer"), MoveTemp(Json));
        }
        if (Satiscope::BuildTrainsSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getTrains"), MoveTemp(Json));
        }
        if (Satiscope::BuildSwitchesSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getSwitches"), MoveTemp(Json));
        }
        if (Satiscope::BuildVehiclesSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getVehicles"), MoveTemp(Json));
        }
        if (Satiscope::BuildDroneSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getDrone"), MoveTemp(Json));
        }
    }

    SlowTickElapsed += DeltaTime;
    if (!bHasSlowTickRun || SlowTickElapsed >= SlowSnapshotIntervalSeconds)
    {
        SlowTickElapsed = 0.0f;
        bHasSlowTickRun = true;
        FString Json;
        if (Satiscope::BuildProgressionSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getProgression"), MoveTemp(Json));
        }
        if (Satiscope::BuildCentralStorageSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getCentralStorage"), MoveTemp(Json));
        }
        if (Satiscope::BuildTrainStationSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getTrainStation"), MoveTemp(Json));
        }
        if (Satiscope::BuildElevatorsSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getElevators"), MoveTemp(Json));
        }
        if (Satiscope::BuildDroneStationSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getDroneStation"), MoveTemp(Json));
        }
        if (Satiscope::BuildTruckStationSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getTruckStation"), MoveTemp(Json));
        }
        if (Satiscope::BuildResourceSinkSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getResourceSink"), MoveTemp(Json));
        }
    }

    StaticTickElapsed += DeltaTime;
    if (!bHasStaticTickRun || StaticTickElapsed >= StaticSnapshotIntervalSeconds)
    {
        StaticTickElapsed = 0.0f;
        bHasStaticTickRun = true;
        FString Json;
        if (Satiscope::BuildPowerSlugSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getPowerSlug"), MoveTemp(Json));
        }
        if (Satiscope::BuildArtifactsSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getArtifacts"), MoveTemp(Json));
        }
        if (bEnableDropPodEndpoint && Satiscope::BuildDropPodSnapshot(World, Json))
        {
            PublishSnapshot(TEXT("getDropPod"), MoveTemp(Json));
        }
    }

    // Share one 1 ms per-tick time budget across all sliced jobs, rotating the starting job each tick.
    const int32 NumJobs = SlicedJobs.Num();
    if (NumJobs > 0)
    {
        const double Deadline = FPlatformTime::Seconds() + Satiscope::SliceTimeBudgetSeconds;
        for (int32 Offset = 0; Offset < NumJobs; ++Offset)
        {
            const int32 Idx = (NextSlicedJobIndex + Offset) % NumJobs;
            FString FinishedJson;
            if (SlicedJobs[Idx]->Tick(World, DeltaTime, Deadline, FinishedJson))
            {
                PublishSnapshot(SlicedJobs[Idx]->GetEndpointName(), MoveTemp(FinishedJson));
            }
            if (FPlatformTime::Seconds() >= Deadline)
            {
                NextSlicedJobIndex = (Idx + 1) % NumJobs;
                break;
            }
        }
    }
}

void USatiscopeServer::RegisterEndpoint(const FString& EndpointName)
{
    if (!Router || RegisteredEndpoints.Contains(EndpointName))
    {
        return;
    }

    const FString RoutePath = FString::Printf(TEXT("/%s"), *EndpointName);
    if (FHttpRouteHandle Handle = Router->BindRoute(
        FHttpPath(RoutePath),
        EHttpServerRequestVerbs::VERB_GET,
        FHttpRequestHandler::CreateUObject(this, &USatiscopeServer::HandleEndpoint, EndpointName)))
    {
        RouteHandles.Add(Handle);
        RegisteredEndpoints.Add(EndpointName);
        RebuildInfoPayload();
    }
}

void USatiscopeServer::PublishSnapshot(const FString& EndpointName, FString&& JsonBody)
{
    Snapshots.Add(EndpointName, MoveTemp(JsonBody));
}

void USatiscopeServer::RebuildInfoPayload()
{
    FString Out;
    TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
    Writer->WriteObjectStart();
    Writer->WriteValue(TEXT("mod"), FString(TEXT(SATISCOPE_MOD_VERSION)));
    Writer->WriteValue(TEXT("schema"), SchemaVersion);
    Writer->WriteArrayStart(TEXT("endpoints"));
    for (const FString& Endpoint : RegisteredEndpoints)
    {
        Writer->WriteValue(Endpoint);
    }
    Writer->WriteArrayEnd();
    Writer->WriteObjectEnd();
    Writer->Close();
    InfoPayload = MoveTemp(Out);
}

void USatiscopeServer::TryRegisterFactoryTickHandler()
{
    if (RegisteredBuildableSubsystem.IsValid())
    {
        return;
    }
    if (AFGBuildableSubsystem* Buildables = AFGBuildableSubsystem::Get(GetWorld()))
    {
        Buildables->AddFactoryTickHandler(this);
        RegisteredBuildableSubsystem = Buildables;
    }
}

void USatiscopeServer::UpdateSessionSnapshot()
{
    UWorld* World = GetWorld();
    if (!World)
    {
        return;
    }

    const AFGGameState* GameState = World->GetGameState<AFGGameState>();
    const FString SessionName = GameState ? GameState->GetSessionName() : FString();
    const bool bIsPaused = World->IsPaused();

    FString Out;
    TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
    Writer->WriteObjectStart();
    if (!SessionName.IsEmpty())
    {
        Writer->WriteValue(TEXT("SessionName"), SessionName);
    }
    else
    {
        Writer->WriteNull(TEXT("SessionName"));
    }
    Writer->WriteValue(TEXT("IsPaused"), bIsPaused);
    Writer->WriteObjectEnd();
    Writer->Close();

    PublishSnapshot(TEXT("getSessionInfo"), MoveTemp(Out));
}

bool USatiscopeServer::HandleCoreTick(float DeltaTime)
{
    TryRegisterFactoryTickHandler();
    UpdateSessionSnapshot();
    return true;
}

bool USatiscopeServer::HandleInfo(const FHttpServerRequest& Request, const FHttpResultCallback& OnComplete)
{
    if (!IsLocalHost(Request))
    {
        OnComplete(MakeDeniedResponse());
        return true;
    }
    OnComplete(FHttpServerResponse::Create(InfoPayload, TEXT("application/json")));
    return true;
}

bool USatiscopeServer::HandleEndpoint(const FHttpServerRequest& Request, const FHttpResultCallback& OnComplete, FString EndpointName)
{
    if (!IsLocalHost(Request))
    {
        OnComplete(MakeDeniedResponse());
        return true;
    }
    const FString* Snapshot = Snapshots.Find(EndpointName);
    if (!Snapshot)
    {
        OnComplete(MakeNotReadyResponse());
        return true;
    }
    OnComplete(FHttpServerResponse::Create(*Snapshot, TEXT("application/json")));
    return true;
}
