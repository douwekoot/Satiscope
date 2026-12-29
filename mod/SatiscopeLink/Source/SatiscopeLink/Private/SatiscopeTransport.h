#pragma once

#include "CoreMinimal.h"
#include "SatiscopeSlicer.h"

namespace Satiscope
{
    // Creates the sliced job that builds GET /getStorageInv (storage containers).
    TUniquePtr<ISlicedJob> CreateStorageInvJob();

    // Builds GET /getTrains from AFGRailroadSubsystem. Returns false if the subsystem is missing.
    bool BuildTrainsSnapshot(UWorld* World, FString& OutJson);
}
