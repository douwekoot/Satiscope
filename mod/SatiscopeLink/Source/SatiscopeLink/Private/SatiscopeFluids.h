#pragma once

#include "CoreMinimal.h"
#include "SatiscopeSlicer.h"

namespace Satiscope
{
    // Creates the sliced job that builds GET /getFluids (buffers, pumps, pipes, pipe connections, networks, fluids).
    TUniquePtr<ISlicedJob> CreateFluidsJob();
}
