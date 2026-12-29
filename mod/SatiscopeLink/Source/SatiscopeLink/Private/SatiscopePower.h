#pragma once

#include "CoreMinimal.h"

class UWorld;

namespace Satiscope
{
    // Builds the JSON array for GET /getPower from AFGCircuitSubsystem.
    // Returns false when the subsystem or reflected map is missing (so the server keeps returning 503 instead of []).
    bool BuildPowerSnapshot(UWorld* World, FString& OutJson);
}
