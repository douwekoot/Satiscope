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
    bool HandleCoreTick(float DeltaTime);

    bool HandleInfo(const FHttpServerRequest& Request, const FHttpResultCallback& OnComplete);
    bool HandleEndpoint(const FHttpServerRequest& Request, const FHttpResultCallback& OnComplete, FString EndpointName);

    TSharedPtr<IHttpRouter> Router;
    TArray<FHttpRouteHandle> RouteHandles;
    TArray<FString> RegisteredEndpoints;
    TMap<FString, FUtf8String> Snapshots;
    FString InfoPayload;

    TWeakObjectPtr<AFGBuildableSubsystem> RegisteredBuildableSubsystem;
    FTSTicker::FDelegateHandle CoreTickerHandle;
    TArray<TUniquePtr<Satiscope::ISlicedJob>> SlicedJobs;
    int32 NextSlicedJobIndex = 0;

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
