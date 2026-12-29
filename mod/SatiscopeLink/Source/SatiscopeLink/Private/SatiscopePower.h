#pragma once

#include "CoreMinimal.h"

class UWorld;

namespace Satiscope
{
    // Builds the JSON array for GET /getPower from AFGCircuitSubsystem.
    // Must be called on the game thread outside the parallel factory tick (e.g. PostFactoryTick).
    FString BuildPowerSnapshot(UWorld* World);
}
