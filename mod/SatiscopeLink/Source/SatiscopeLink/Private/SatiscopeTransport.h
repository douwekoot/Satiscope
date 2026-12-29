#pragma once

#include "CoreMinimal.h"
#include "SatiscopeSlicer.h"

namespace Satiscope
{
    // Creates the sliced job that builds GET /getStorageInv (storage containers).
    TUniquePtr<ISlicedJob> CreateStorageInvJob();
}
