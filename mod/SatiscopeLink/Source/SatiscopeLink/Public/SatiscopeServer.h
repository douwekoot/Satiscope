#pragma once

#include "CoreMinimal.h"
#include "HttpResultCallback.h"
#include "HttpRouteHandle.h"
#include "Subsystems/WorldSubsystem.h"
#include "SatiscopeServer.generated.h"

class IHttpRouter;
struct FHttpServerRequest;

// The local HTTP server, one per game world with authority. Read only.
UCLASS()
class USatiscopeServer : public UWorldSubsystem
{
    GENERATED_BODY()

public:
    virtual void OnWorldBeginPlay(UWorld& World) override;
    virtual void Deinitialize() override;

private:
    bool HandleInfo(const FHttpServerRequest& Request, const FHttpResultCallback& OnComplete);

    TSharedPtr<IHttpRouter> Router;
    FHttpRouteHandle InfoRoute;
};
