#pragma once

#include "CoreMinimal.h"

class UWorld;

namespace Satiscope
{
    // Builds the JSON object for GET /getCentralStorage (Dimensional Depot).
    FString BuildCentralStorageSnapshot(UWorld* World);

    // Builds the JSON array for GET /getPlayer (positions, status, summed Inventory, ordered Slots, and Equipment).
    FString BuildPlayerSnapshot(UWorld* World);
}
