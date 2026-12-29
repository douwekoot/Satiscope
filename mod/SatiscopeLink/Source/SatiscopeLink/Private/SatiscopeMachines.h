#pragma once

#include "CoreMinimal.h"
#include "SatiscopeSlicer.h"

namespace Satiscope
{
    // Creates the sliced job that builds GET /getFactory (manufacturers: smelters, constructors, assemblers, refineries, etc.).
    TUniquePtr<ISlicedJob> CreateFactoryJob();
}
