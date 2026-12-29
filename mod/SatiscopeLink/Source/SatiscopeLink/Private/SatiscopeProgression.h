#pragma once

#include "CoreMinimal.h"

class UWorld;

namespace Satiscope
{
    // Builds the JSON object for GET /getProgression (Space Elevator, HUB, MAM, alternate recipes, collectibles).
    // Returns false if required game subsystems are not available yet.
    bool BuildProgressionSnapshot(UWorld* World, FString& OutJson);
}
