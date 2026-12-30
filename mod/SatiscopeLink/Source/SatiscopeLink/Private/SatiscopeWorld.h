#pragma once

#include "CoreMinimal.h"
#include "SatiscopeSlicer.h"

namespace Satiscope
{
    // Creates the sliced job that builds GET /getBelts (conveyor belts, refreshed every 15 s).
    TUniquePtr<ISlicedJob> CreateBeltsJob();

    // Creates the sliced job that builds GET /getPipes (fluid pipelines, refreshed every 15 s).
    TUniquePtr<ISlicedJob> CreatePipesJob();

    // Creates the sliced job that builds GET /getTrainRails (railroad tracks, refreshed every 15 s).
    TUniquePtr<ISlicedJob> CreateTrainRailsJob();

    // Creates the sliced job that builds GET /getHypertube (hypertube segments, refreshed every 15 s).
    TUniquePtr<ISlicedJob> CreateHypertubeJob();

    // Creates the sliced job that builds GET /getCables (power lines, refreshed every 15 s).
    TUniquePtr<ISlicedJob> CreateCablesJob();

    // Creates the sliced job that builds GET /getPowerPoles (power poles, wall outlets, power towers, refreshed every 15 s).
    TUniquePtr<ISlicedJob> CreatePowerPolesJob();

    // Creates the sliced job that builds GET /getHyperEntrance (hypertube entrances, refreshed every 15 s).
    TUniquePtr<ISlicedJob> CreateHyperEntranceJob();

    // Creates the sliced job that builds GET /getResourceNode (resource nodes, wells, geysers, refreshed every 15 s).
    TUniquePtr<ISlicedJob> CreateResourceNodeJob();

    // Builds GET /getPowerSlug from AFGScannableSubsystem (world-wide, independent of streaming).
    bool BuildPowerSlugSnapshot(UWorld* World, FString& OutJson);

    // Builds GET /getArtifacts (Somersloops and Mercer Spheres) from AFGScannableSubsystem.
    bool BuildArtifactsSnapshot(UWorld* World, FString& OutJson);

    // Builds GET /getDropPod (crash sites) from AFGScannableSubsystem, enriched with loaded AFGDropPod details.
    bool BuildDropPodSnapshot(UWorld* World, FString& OutJson);
}
