#pragma once

#include "CoreMinimal.h"

class UWorld;

namespace Satiscope
{
    // Builds the JSON object for GET /getCentralStorage (Dimensional Depot).
    FString BuildCentralStorageSnapshot(UWorld* World);
}
