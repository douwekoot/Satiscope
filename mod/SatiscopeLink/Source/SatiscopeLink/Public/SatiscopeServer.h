#pragma once

#include "CoreMinimal.h"
#include "Containers/Ticker.h"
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
    void PublishSnapshot(const FString& EndpointName, FString&& JsonBody);
    void RebuildInfoPayload();
    void TryRegisterFactoryTickHandler();
    void UpdateSessionSnapshot();
    bool HandleCoreTick(float DeltaTime);

    bool HandleInfo(const FHttpServerRequest& Request, const FHttpResultCallback& OnComplete);
    bool HandleEndpoint(const FHttpServerRequest& Request, const FHttpResultCallback& OnComplete, FString EndpointName);

    TSharedPtr<IHttpRouter> Router;
    TArray<FHttpRouteHandle> RouteHandles;
    TArray<FString> RegisteredEndpoints;
    TMap<FString, FString> Snapshots;
    FString InfoPayload;

    TWeakObjectPtr<AFGBuildableSubsystem> RegisteredBuildableSubsystem;
    FTSTicker::FDelegateHandle CoreTickerHandle;
    TArray<TUniquePtr<Satiscope::ISlicedJob>> SlicedJobs;
    int32 NextSlicedJobIndex = 0;
    float FastTickElapsed = 0.0f;
    bool bHasFastTickRun = false;
    float SlowTickElapsed = 0.0f;
    bool bHasSlowTickRun = false;
    float StaticTickElapsed = 0.0f;
    bool bHasStaticTickRun = false;
};
