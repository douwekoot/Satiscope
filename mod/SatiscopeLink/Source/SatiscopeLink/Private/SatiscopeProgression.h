#pragma once

#include "CoreMinimal.h"

class UWorld;

namespace Satiscope
{
    // Builds the JSON object for GET /getProgression (Space Elevator, HUB, MAM, alternate recipes, collectibles).
    FString BuildProgressionSnapshot(UWorld* World);
}
