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
    // The core ticker drives both /getChanges timeouts/batching (while paused too) and session snapshots.
    constexpr float CoreTickIntervalSeconds = 0.1f;
    constexpr float SessionSnapshotIntervalSeconds = 0.5f;
    constexpr float FastSnapshotIntervalSeconds = 0.5f;
    constexpr float SlowSnapshotIntervalSeconds = 2.0f;
    // The largest one built in one go, and it changes rarely.
    constexpr float ProgressionIntervalSeconds = 5.0f;
    constexpr float StaticSnapshotIntervalSeconds = 15.0f;
    // Long polling (/getChanges).
    constexpr double DefaultChangeWaitSeconds = 20.0;
    constexpr double MinChangeWaitSeconds = 1.0;
    constexpr double MaxChangeWaitSeconds = 25.0;
    constexpr double ChangeCoalesceSeconds = 0.25;
    constexpr int32 MaxChangeWaiters = 8;
    // What the sliced jobs always get, also when the timed builders used up the tick.
    constexpr double MinSliceSeconds = 0.00025;
    // Longer than this in one tick is written to the log.
    constexpr double SlowTickMs = 2.0;
    // Keep getDropPod out of getSatiscopeInfo.endpoints until all other endpoints pass their game test,
    // so LiveSource (src/livesource.js) stays on FRM instead of auto-switching early.
    constexpr bool bEnableDropPodEndpoint = true;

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

    // The engine waits BeginReadWaitTimeMS on the game thread for every idle connection, every frame; a companion keeps
    // its connections open, so the default 1 ms each costs frames. Not zero: the idle timeout would then never run out.
    // The engine reads this when a connection opens. A value the player set themselves stays.
    void ShortenReadWait()
    {
        const TCHAR* Section = TEXT("HTTPServer.Connections");
        const TCHAR* Key = TEXT("BeginReadWaitTimeMS");
        float Current = 0.0f;
        if (!GConfig->GetFloat(Section, Key, Current, GEngineIni))
        {
            GConfig->SetFloat(Section, Key, 0.001f, GEngineIni);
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

    TUniquePtr<FHttpServerResponse> MakeUnavailableResponse(const TCHAR* Message)
    {
        FString Out;
        TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteObjectStart();
        Writer->WriteValue(TEXT("error"), FString(Message));
        Writer->WriteObjectEnd();
        Writer->Close();
        TUniquePtr<FHttpServerResponse> Response = FHttpServerResponse::Create(MoveTemp(Out), TEXT("application/json"));
        Response->Code = EHttpServerResponseCodes::ServiceUnavail;
        return Response;
    }

    // Exact byte comparison: FString/FUtf8String operator== is case-insensitive in Unreal.
    bool SameUtf8Bytes(const FUtf8String& A, const FUtf8String& B)
    {
        return A.Len() == B.Len()
            && (A.Len() == 0 || FMemory::Memcmp(*A, *B, static_cast<SIZE_T>(A.Len()) * sizeof(UTF8CHAR)) == 0);
    }

    int64 ParseSinceParam(const FHttpServerRequest& Request, int64 LatestSeq)
    {
        const FString* Raw = Request.QueryParams.Find(TEXT("since"));
        if (!Raw || Raw->IsEmpty())
        {
            return 0;
        }
        for (TCHAR Ch : *Raw)
        {
            if (Ch < TEXT('0') || Ch > TEXT('9'))
            {
                return 0;
            }
        }
        int64 Value = 0;
        if (!LexTryParseString(Value, **Raw) || Value < 0 || Value > LatestSeq)
        {
            return 0;
        }
        return Value;
    }

    double ParseWaitParam(const FHttpServerRequest& Request)
    {
        const FString* Raw = Request.QueryParams.Find(TEXT("wait"));
        if (!Raw || Raw->IsEmpty())
        {
            return DefaultChangeWaitSeconds;
        }
        bool bHasDot = false;
        bool bHasDigit = false;
        for (TCHAR Ch : *Raw)
        {
            if (Ch >= TEXT('0') && Ch <= TEXT('9'))
            {
                bHasDigit = true;
            }
            else if (Ch == TEXT('.') && !bHasDot)
            {
                bHasDot = true;
            }
            else
            {
                return DefaultChangeWaitSeconds;
            }
        }
        if (!bHasDigit)
        {
            return DefaultChangeWaitSeconds;
        }
        double Value = DefaultChangeWaitSeconds;
        if (!LexTryParseString(Value, **Raw) || !FMath::IsFinite(Value))
        {
            return DefaultChangeWaitSeconds;
        }
        return FMath::Clamp(Value, MinChangeWaitSeconds, MaxChangeWaitSeconds);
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
    ShortenReadWait();

    FHttpServerModule& Server = FHttpServerModule::Get();
    Router = Server.GetHttpRouter(Port, true);
    if (!Router)
    {
        UE_LOG(LogSatiscope, Warning, TEXT("Port %u is not available."), Port);
        return;
    }

    WorldId = FGuid::NewGuid().ToString(EGuidFormats::DigitsWithHyphensLower);
    ChangeSeq = 0;
    EndpointSeqs.Reset();
    PendingWaiters.Reset();
    SessionUpdateDueSeconds = SessionSnapshotIntervalSeconds;
    bHasTickedFactory = false;
    bWasPaused = false;
    bPauseRefreshActive = false;
    PauseRefreshDelayTicks = 0;
    PauseRefreshTimedIndex = 0;
    PauseRefreshSlicedIndex = 0;
    bPauseRefreshStartJob = true;

    RebuildInfoPayload();
    if (FHttpRouteHandle Handle = Router->BindRoute(
        FHttpPath(TEXT("/getSatiscopeInfo")),
        EHttpServerRequestVerbs::VERB_GET,
        FHttpRequestHandler::CreateUObject(this, &USatiscopeServer::HandleInfo)))
    {
        RouteHandles.Add(Handle);
    }
    if (FHttpRouteHandle Handle = Router->BindRoute(
        FHttpPath(TEXT("/getChanges")),
        EHttpServerRequestVerbs::VERB_GET,
        FHttpRequestHandler::CreateUObject(this, &USatiscopeServer::HandleChanges)))
    {
        RouteHandles.Add(Handle);
        RegisteredEndpoints.Add(TEXT("getChanges"));
        RebuildInfoPayload();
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

    // Move waiters out before invoking callbacks so no callback can ever be called twice or left hanging.
    TArray<FChangeWaiter> WaitersToClose = MoveTemp(PendingWaiters);
    PendingWaiters.Reset();
    for (FChangeWaiter& Waiter : WaitersToClose)
    {
        if (Waiter.OnComplete)
        {
            FHttpResultCallback Callback = MoveTemp(Waiter.OnComplete);
            Waiter.OnComplete = nullptr;
            Callback(MakeUnavailableResponse(TEXT("world closing")));
        }
    }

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
    EndpointSeqs.Reset();
    InfoPayload.Reset();
    WorldId.Reset();
    ChangeSeq = 0;
    SessionUpdateDueSeconds = 0.0f;
    SlicedJobs.Reset();
    NextSlicedJobIndex = 0;
    bHasTickedFactory = false;
    bWasPaused = false;
    bPauseRefreshActive = false;
    PauseRefreshDelayTicks = 0;
    PauseRefreshTimedIndex = 0;
    PauseRefreshSlicedIndex = 0;
    bPauseRefreshStartJob = true;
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

    bHasTickedFactory = true;
    bWasPaused = false;
    bPauseRefreshActive = false;
    PauseRefreshDelayTicks = 0;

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

    FlushChangeWaiters();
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
    const FUtf8String* Previous = Snapshots.Find(EndpointName);
    if (Previous && SameUtf8Bytes(*Previous, JsonBody))
    {
        return;
    }

    Snapshots.Add(EndpointName, MoveTemp(JsonBody));
    ++ChangeSeq;
    EndpointSeqs.Add(EndpointName, ChangeSeq);

    if (!PendingWaiters.IsEmpty())
    {
        const double Now = FPlatformTime::Seconds();
        for (FChangeWaiter& Waiter : PendingWaiters)
        {
            if (Waiter.FirstChangeAt < 0.0 && ChangeSeq > Waiter.Since)
            {
                Waiter.FirstChangeAt = Now;
            }
        }
    }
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

void USatiscopeServer::RunPauseRefreshStep(UWorld* World)
{
    if (!World || !World->IsPaused())
    {
        bPauseRefreshActive = false;
        return;
    }

    const double TickDeadline = FPlatformTime::Seconds() + Satiscope::SliceTimeBudgetSeconds;
    while (PauseRefreshTimedIndex < TimedBuilders.Num())
    {
        FTimedBuilder& Builder = TimedBuilders[PauseRefreshTimedIndex++];
        const double Start = FPlatformTime::Seconds();
        Builder.DueInSeconds = Builder.IntervalSeconds;
        FString Json;
        if (Builder.Build(World, Json))
        {
            PublishSnapshot(Builder.EndpointName, FUtf8String(Json));
        }
        NoteTickTime(Builder.EndpointName, (FPlatformTime::Seconds() - Start) * 1000.0);
        if (FPlatformTime::Seconds() >= TickDeadline)
        {
            return;
        }
    }

    while (PauseRefreshSlicedIndex < SlicedJobs.Num())
    {
        Satiscope::ISlicedJob* Job = SlicedJobs[PauseRefreshSlicedIndex].Get();
        if (!Job)
        {
            ++PauseRefreshSlicedIndex;
            bPauseRefreshStartJob = true;
            continue;
        }
        if (bPauseRefreshStartJob)
        {
            Job->ResetState();
            bPauseRefreshStartJob = false;
        }
        const double JobDeadline = FMath::Max(TickDeadline, FPlatformTime::Seconds() + MinSliceSeconds);
        FUtf8String FinishedJson;
        const double JobStart = FPlatformTime::Seconds();
        const bool bFinished = Job->Tick(World, 0.0f, JobDeadline, FinishedJson);
        NoteTickTime(Job->GetEndpointName(), (FPlatformTime::Seconds() - JobStart) * 1000.0);
        if (bFinished)
        {
            PublishSnapshot(Job->GetEndpointName(), MoveTemp(FinishedJson));
            ++PauseRefreshSlicedIndex;
            bPauseRefreshStartJob = true;
        }
        else if (!Job->IsActive())
        {
            ++PauseRefreshSlicedIndex;
            bPauseRefreshStartJob = true;
        }
        if (FPlatformTime::Seconds() >= TickDeadline)
        {
            return;
        }
    }

    bPauseRefreshActive = false;
}

bool USatiscopeServer::HandleCoreTick(float DeltaTime)
{
    SessionUpdateDueSeconds -= DeltaTime;
    if (SessionUpdateDueSeconds <= 0.0f)
    {
        SessionUpdateDueSeconds = SessionSnapshotIntervalSeconds;
        TryRegisterFactoryTickHandler();
        UpdateSessionSnapshot();
    }

    // PostFactoryTick stops while paused; do one time-budgeted pass after a 1-tick settle so paused data is current.
    UWorld* World = GetWorld();
    const bool bIsPaused = World && World->IsPaused();
    if (!bIsPaused)
    {
        bWasPaused = false;
        bPauseRefreshActive = false;
        PauseRefreshDelayTicks = 0;
    }
    else if (!bWasPaused)
    {
        bWasPaused = true;
        if (bHasTickedFactory)
        {
            bPauseRefreshActive = true;
            PauseRefreshDelayTicks = 1;
            PauseRefreshTimedIndex = 0;
            PauseRefreshSlicedIndex = 0;
            bPauseRefreshStartJob = true;
        }
    }
    else if (bPauseRefreshActive)
    {
        if (PauseRefreshDelayTicks > 0)
        {
            --PauseRefreshDelayTicks;
        }
        else
        {
            RunPauseRefreshStep(World);
        }
    }

    FlushChangeWaiters();
    return true;
}

bool USatiscopeServer::HandleChanges(const FHttpServerRequest& Request, const FHttpResultCallback& OnComplete)
{
    if (!IsLocalHost(Request))
    {
        OnComplete(MakeDeniedResponse());
        return true;
    }

    const int64 Since = ParseSinceParam(Request, ChangeSeq);
    if (ChangeSeq > Since)
    {
        OnComplete(MakeChangesResponse(Since));
        return true;
    }

    if (PendingWaiters.Num() >= MaxChangeWaiters)
    {
        OnComplete(MakeUnavailableResponse(TEXT("too many waiting requests")));
        return true;
    }

    const double WaitSeconds = ParseWaitParam(Request);
    FChangeWaiter Waiter;
    Waiter.Since = Since;
    Waiter.Deadline = FPlatformTime::Seconds() + WaitSeconds;
    Waiter.FirstChangeAt = -1.0;
    Waiter.OnComplete = OnComplete;
    PendingWaiters.Add(MoveTemp(Waiter));
    return true;
}

void USatiscopeServer::FlushChangeWaiters()
{
    if (PendingWaiters.IsEmpty())
    {
        return;
    }

    const double Now = FPlatformTime::Seconds();
    TArray<FChangeWaiter> Ready;
    for (int32 Idx = PendingWaiters.Num() - 1; Idx >= 0; --Idx)
    {
        const FChangeWaiter& Waiter = PendingWaiters[Idx];
        const bool bBatchReady = Waiter.FirstChangeAt >= 0.0 && (Now - Waiter.FirstChangeAt) >= ChangeCoalesceSeconds;
        const bool bTimedOut = Now >= Waiter.Deadline;
        if (bBatchReady || bTimedOut)
        {
            Ready.Add(MoveTemp(PendingWaiters[Idx]));
            PendingWaiters.RemoveAtSwap(Idx, EAllowShrinking::No);
        }
    }

    for (FChangeWaiter& Waiter : Ready)
    {
        if (Waiter.OnComplete)
        {
            // Move callback out and clear it before invoking so it is guaranteed to run at most once.
            FHttpResultCallback Callback = MoveTemp(Waiter.OnComplete);
            Waiter.OnComplete = nullptr;
            Callback(MakeChangesResponse(Waiter.Since));
        }
    }
}

TUniquePtr<FHttpServerResponse> USatiscopeServer::MakeChangesResponse(int64 Since) const
{
    TArray<FString> Changed;
    for (const TPair<FString, int64>& Entry : EndpointSeqs)
    {
        if (Entry.Value > Since)
        {
            Changed.Add(Entry.Key);
        }
    }
    Changed.Sort();

    FString Out;
    TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
    Writer->WriteObjectStart();
    Writer->WriteValue(TEXT("World"), WorldId);
    Writer->WriteValue(TEXT("Seq"), ChangeSeq);
    Writer->WriteArrayStart(TEXT("Changed"));
    for (const FString& Endpoint : Changed)
    {
        Writer->WriteValue(Endpoint);
    }
    Writer->WriteArrayEnd();
    Writer->WriteObjectEnd();
    Writer->Close();

    return FHttpServerResponse::Create(MoveTemp(Out), TEXT("application/json"));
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
