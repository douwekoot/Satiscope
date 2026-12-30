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
    // The largest one built in one go, and it changes rarely.
    constexpr float ProgressionIntervalSeconds = 5.0f;
    constexpr float StaticSnapshotIntervalSeconds = 15.0f;
    // What the sliced jobs always get, also when the timed builders used up the tick.
    constexpr double MinSliceSeconds = 0.00025;
    // Longer than this in one tick is written to the log.
    constexpr double SlowTickMs = 2.0;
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
    TimedBuilders.Add({TEXT("getPower"), FastSnapshotIntervalSeconds, &Satiscope::BuildPowerSnapshot});
    TimedBuilders.Add({TEXT("getPlayer"), FastSnapshotIntervalSeconds, &Satiscope::BuildPlayerSnapshot});
    TimedBuilders.Add({TEXT("getTrains"), FastSnapshotIntervalSeconds, &Satiscope::BuildTrainsSnapshot});
    TimedBuilders.Add({TEXT("getSwitches"), FastSnapshotIntervalSeconds, &Satiscope::BuildSwitchesSnapshot});
    TimedBuilders.Add({TEXT("getVehicles"), FastSnapshotIntervalSeconds, &Satiscope::BuildVehiclesSnapshot});
    TimedBuilders.Add({TEXT("getDrone"), FastSnapshotIntervalSeconds, &Satiscope::BuildDroneSnapshot});
    TimedBuilders.Add({TEXT("getProgression"), ProgressionIntervalSeconds, &Satiscope::BuildProgressionSnapshot});
    TimedBuilders.Add({TEXT("getCentralStorage"), SlowSnapshotIntervalSeconds, &Satiscope::BuildCentralStorageSnapshot});
    TimedBuilders.Add({TEXT("getTrainStation"), SlowSnapshotIntervalSeconds, &Satiscope::BuildTrainStationSnapshot});
    TimedBuilders.Add({TEXT("getElevators"), SlowSnapshotIntervalSeconds, &Satiscope::BuildElevatorsSnapshot});
    TimedBuilders.Add({TEXT("getDroneStation"), SlowSnapshotIntervalSeconds, &Satiscope::BuildDroneStationSnapshot});
    TimedBuilders.Add({TEXT("getTruckStation"), SlowSnapshotIntervalSeconds, &Satiscope::BuildTruckStationSnapshot});
    TimedBuilders.Add({TEXT("getResourceSink"), SlowSnapshotIntervalSeconds, &Satiscope::BuildResourceSinkSnapshot});
    TimedBuilders.Add({TEXT("getPowerSlug"), StaticSnapshotIntervalSeconds, &Satiscope::BuildPowerSlugSnapshot});
    TimedBuilders.Add({TEXT("getArtifacts"), StaticSnapshotIntervalSeconds, &Satiscope::BuildArtifactsSnapshot});
    if (bEnableDropPodEndpoint)
    {
        TimedBuilders.Add({TEXT("getDropPod"), StaticSnapshotIntervalSeconds, &Satiscope::BuildDropPodSnapshot});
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
    TimedBuilders.Reset();
    SlowestTickMs.Reset();

    Super::Deinitialize();
}

void USatiscopeServer::PostFactoryTick(AFGBuildableSubsystem* Subsystem, float DeltaTime)
{
    UWorld* World = GetWorld();
    if (!World)
    {
        return;
    }

    for (FTimedBuilder& Builder : TimedBuilders)
    {
        Builder.DueInSeconds -= DeltaTime;
    }

    // All work of one tick shares 1 ms. At least one overdue snapshot is built, so nothing waits forever.
    const double TickDeadline = FPlatformTime::Seconds() + Satiscope::SliceTimeBudgetSeconds;
    do
    {
        FTimedBuilder* Next = nullptr;
        for (FTimedBuilder& Builder : TimedBuilders)
        {
            if (Builder.DueInSeconds <= 0.0f && (!Next || Builder.DueInSeconds < Next->DueInSeconds))
            {
                Next = &Builder;
            }
        }
        if (!Next)
        {
            break;
        }
        const double Start = FPlatformTime::Seconds();
        Next->DueInSeconds = Next->IntervalSeconds;
        FString Json;
        if (Next->Build(World, Json))
        {
            PublishSnapshot(Next->EndpointName, FUtf8String(Json));
        }
        NoteTickTime(Next->EndpointName, (FPlatformTime::Seconds() - Start) * 1000.0);
    }
    while (FPlatformTime::Seconds() < TickDeadline);

    // The sliced jobs share what is left, rotating the starting job each tick.
    const int32 NumJobs = SlicedJobs.Num();
    if (NumJobs > 0)
    {
        const double Deadline = FMath::Max(TickDeadline, FPlatformTime::Seconds() + MinSliceSeconds);
        for (int32 Offset = 0; Offset < NumJobs; ++Offset)
        {
            const int32 Idx = (NextSlicedJobIndex + Offset) % NumJobs;
            FUtf8String FinishedJson;
            const double JobStart = FPlatformTime::Seconds();
            if (SlicedJobs[Idx]->Tick(World, DeltaTime, Deadline, FinishedJson))
            {
                PublishSnapshot(SlicedJobs[Idx]->GetEndpointName(), MoveTemp(FinishedJson));
            }
            NoteTickTime(SlicedJobs[Idx]->GetEndpointName(), (FPlatformTime::Seconds() - JobStart) * 1000.0);
            if (FPlatformTime::Seconds() >= Deadline)
            {
                NextSlicedJobIndex = (Idx + 1) % NumJobs;
                break;
            }
        }
    }
}

void USatiscopeServer::NoteTickTime(const FString& EndpointName, double Milliseconds)
{
    if (Milliseconds < SlowTickMs)
    {
        return;
    }
    double& Slowest = SlowestTickMs.FindOrAdd(EndpointName, 0.0);
    if (Milliseconds > Slowest * 1.5)
    {
        Slowest = Milliseconds;
        UE_LOG(LogSatiscope, Log, TEXT("%s took %.1f ms in one tick."), *EndpointName, Milliseconds);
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

void USatiscopeServer::PublishSnapshot(const FString& EndpointName, FUtf8String&& JsonBody)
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

    PublishSnapshot(TEXT("getSessionInfo"), FUtf8String(Out));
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
    const FUtf8String* Snapshot = Snapshots.Find(EndpointName);
    if (!Snapshot)
    {
        OnComplete(MakeNotReadyResponse());
        return true;
    }
    OnComplete(FHttpServerResponse::Create(*Snapshot, TEXT("application/json")));
    return true;
}
