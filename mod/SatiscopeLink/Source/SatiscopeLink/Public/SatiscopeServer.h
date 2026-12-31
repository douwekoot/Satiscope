#pragma once

#include "CoreMinimal.h"
#include "Containers/Ticker.h"
#include "Containers/Utf8String.h"
#include "FGBuildableSubsystem.h"
#include "HttpResultCallback.h"
#include "HttpRouteHandle.h"
#include "Subsystems/WorldSubsystem.h"
#include "SatiscopeServer.generated.h"

class IHttpRouter;
struct FHttpServerRequest;

namespace Satiscope
{
    class ISlicedJob;
}

// The local HTTP server, one per game world with authority. Read only.
// HTTP handlers only serve the last finished JSON snapshot; factory data is copied in PostFactoryTick.
UCLASS()
class USatiscopeServer : public UWorldSubsystem, public IFGFactoryTickHandlerInterface
{
    GENERATED_BODY()

public:
    virtual void OnWorldBeginPlay(UWorld& World) override;
    virtual void Deinitialize() override;
    virtual void PostFactoryTick(AFGBuildableSubsystem* Subsystem, float DeltaTime) override;

private:
    void RegisterEndpoint(const FString& EndpointName);
    void PublishSnapshot(const FString& EndpointName, FUtf8String&& JsonBody);
    void RebuildInfoPayload();
    void TryRegisterFactoryTickHandler();
    void UpdateSessionSnapshot();
    void RunPauseRefreshStep(UWorld* World);
    bool HandleCoreTick(float DeltaTime);

    bool HandleInfo(const FHttpServerRequest& Request, const FHttpResultCallback& OnComplete);
    bool HandleEndpoint(const FHttpServerRequest& Request, const FHttpResultCallback& OnComplete, FString EndpointName);
    bool HandleChanges(const FHttpServerRequest& Request, const FHttpResultCallback& OnComplete);
    void FlushChangeWaiters();
    TUniquePtr<FHttpServerResponse> MakeChangesResponse(int64 Since) const;

    TSharedPtr<IHttpRouter> Router;
    TArray<FHttpRouteHandle> RouteHandles;
    TArray<FString> RegisteredEndpoints;
    TMap<FString, FUtf8String> Snapshots;
    TMap<FString, int64> EndpointSeqs;
    FString InfoPayload;
    FString WorldId;
    int64 ChangeSeq = 0;

    // A waiting /getChanges request. Its callback is removed and cleared before calling, so it runs exactly once.
    struct FChangeWaiter
    {
        int64 Since = 0;
        double Deadline = 0.0;
        double FirstChangeAt = -1.0;
        FHttpResultCallback OnComplete;
    };
    TArray<FChangeWaiter> PendingWaiters;

    TWeakObjectPtr<AFGBuildableSubsystem> RegisteredBuildableSubsystem;
    FTSTicker::FDelegateHandle CoreTickerHandle;
    float SessionUpdateDueSeconds = 0.0f;
    TArray<TUniquePtr<Satiscope::ISlicedJob>> SlicedJobs;
    int32 NextSlicedJobIndex = 0;

    // One-shot refresh across all snapshots when the game pauses, so paused data is not stuck pre-pause.
    bool bHasTickedFactory = false;
    bool bWasPaused = false;
    bool bPauseRefreshActive = false;
    int32 PauseRefreshDelayTicks = 0;
    int32 PauseRefreshTimedIndex = 0;
    int32 PauseRefreshSlicedIndex = 0;
    bool bPauseRefreshStartJob = true;

    // A snapshot built in one go. The most overdue one runs first, and what does not fit in this tick waits for the next.
    struct FTimedBuilder
    {
        const TCHAR* EndpointName = nullptr;
        float IntervalSeconds = 0.0f;
        bool (*Build)(UWorld* World, FString& OutJson) = nullptr;
        float DueInSeconds = 0.0f;
    };
    TArray<FTimedBuilder> TimedBuilders;

    // Logs an endpoint that held the game up, once and again only when it gets clearly worse.
    void NoteTickTime(const FString& EndpointName, double Milliseconds);
    TMap<FString, double> SlowestTickMs;
};
