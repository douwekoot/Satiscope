#pragma once

#include "CoreMinimal.h"
#include "SatiscopeSlicer.h"

namespace Satiscope
{
    // Creates the sliced job that builds GET /getBelts (conveyor belts, refreshed every 15 s).
    TUniquePtr<ISlicedJob> CreateBeltsJob();
}
