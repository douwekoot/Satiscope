#pragma once

#include "CoreMinimal.h"

class UWorld;

namespace Satiscope
{
    // Builds the JSON object for GET /getCentralStorage (Dimensional Depot). Returns false if subsystem is missing.
    bool BuildCentralStorageSnapshot(UWorld* World, FString& OutJson);

    // Builds the JSON array for GET /getPlayer (positions, status, summed Inventory, ordered Slots, and Equipment).
    bool BuildPlayerSnapshot(UWorld* World, FString& OutJson);
}
