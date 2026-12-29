#pragma once

#include "CoreMinimal.h"
#include "SatiscopeSlicer.h"

namespace Satiscope
{
    // Creates the sliced job that builds GET /getStorageInv (storage containers).
    TUniquePtr<ISlicedJob> CreateStorageInvJob();

    // Builds GET /getTrains from AFGRailroadSubsystem. Returns false if the subsystem is missing.
    bool BuildTrainsSnapshot(UWorld* World, FString& OutJson);

    // Builds GET /getTrainStation from AFGRailroadSubsystem. Returns false if the subsystem is missing.
    bool BuildTrainStationSnapshot(UWorld* World, FString& OutJson);

    // Builds GET /getElevators from AFGBuildableSubsystem. Returns false if the subsystem is missing.
    bool BuildElevatorsSnapshot(UWorld* World, FString& OutJson);

    // Builds GET /getSwitches (regular and priority power switches). Returns false if the subsystem is missing.
    bool BuildSwitchesSnapshot(UWorld* World, FString& OutJson);

    // Builds GET /getVehicles from AFGVehicleSubsystem. Returns false if the subsystem is missing.
    bool BuildVehiclesSnapshot(UWorld* World, FString& OutJson);

    // Builds GET /getDrone from AFGDroneSubsystem. Returns false if the subsystem is missing.
    bool BuildDroneSnapshot(UWorld* World, FString& OutJson);

    // Builds GET /getDroneStation from AFGDroneSubsystem. Returns false if the subsystem is missing.
    bool BuildDroneStationSnapshot(UWorld* World, FString& OutJson);

    // Builds GET /getTruckStation from AFGVehicleSubsystem. Returns false if the subsystem is missing.
    bool BuildTruckStationSnapshot(UWorld* World, FString& OutJson);

    // Builds GET /getResourceSink from AFGResourceSinkSubsystem. Returns false if the subsystem is missing.
    bool BuildResourceSinkSnapshot(UWorld* World, FString& OutJson);
}
