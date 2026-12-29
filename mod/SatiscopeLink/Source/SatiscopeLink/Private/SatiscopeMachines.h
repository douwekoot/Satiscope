#pragma once

#include "CoreMinimal.h"
#include "SatiscopeSlicer.h"

namespace Satiscope
{
    // Creates the sliced job that builds GET /getFactory (manufacturers: smelters, constructors, assemblers, refineries, etc.).
    TUniquePtr<ISlicedJob> CreateFactoryJob();

    // Creates the sliced job that builds GET /getGenerators (biomass, coal, fuel, nuclear, geothermal).
    TUniquePtr<ISlicedJob> CreateGeneratorsJob();

    // Creates the sliced job that builds GET /getExtractor (miners, water/oil extractors, fracking extractors).
    TUniquePtr<ISlicedJob> CreateExtractorJob();

    // Creates the sliced job that builds GET /getProdStats (world-wide production & consumption per item).
    TUniquePtr<ISlicedJob> CreateProdStatsJob();
}
