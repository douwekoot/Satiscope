#include "SatiscopeTransport.h"

#include "Buildables/FGBuildableCircuitSwitch.h"
#include "Buildables/FGBuildableDockingStation.h"
#include "Buildables/FGBuildableDroneStation.h"
#include "Buildables/FGBuildableElevator.h"
#include "Buildables/FGBuildablePriorityPowerSwitch.h"
#include "Buildables/FGBuildableRailroadStation.h"
#include "Buildables/FGBuildableStorage.h"
#include "Buildables/FGCentralStorageContainer.h"
#include "FGBuildableSubsystem.h"
#include "FGCharacterPlayer.h"
#include "FGDroneMovementComponent.h"
#include "FGDroneStationInfo.h"
#include "FGDroneSubsystem.h"
#include "FGDroneVehicle.h"
#include "FGFreightWagon.h"
#include "FGPlayerState.h"
#include "FGRailroadSubsystem.h"
#include "FGRailroadTimeTable.h"
#include "FGRailroadVehicle.h"
#include "FGRailroadVehicleMovementComponent.h"
#include "FGResourceSinkSubsystem.h"
#include "FGTrain.h"
#include "FGTrainStationIdentifier.h"
#include "SatiscopeHelpers.h"
#include "WheeledVehicles/FGDockingStationIdentifier.h"
#include "WheeledVehicles/FGVehicleSubsystem.h"
#include "WheeledVehicles/FGWheeledVehicle.h"
#include "WheeledVehicles/FGWheeledVehicleIdentifier.h"
#include "WheeledVehicles/FGWheeledVehicleMovementComponent.h"

namespace Satiscope
{
    namespace
    {
        struct FStorageRow
        {
            FString ID;
            FString Name;
            FString ClassName;
            FVector Location = FVector::ZeroVector;
            FRotator Rotation = FRotator::ZeroRotator;
            TArray<FInventorySummaryEntry> Inventory;
            int32 Slots = 0;
            int32 SlotsUsed = 0;
        };

        class FStorageInvSlicedJob final : public ISlicedJob
        {
        public:
            FStorageInvSlicedJob()
                : ISlicedJob(TEXT("getStorageInv"), 1.0f)
            {
            }

        protected:
            virtual void ResetWorkBuffers() override
            {
                Rows.Reset();
            }

            virtual bool BeginCopy(UWorld* World) override
            {
                static bool bLoggedMissing = false;
                ResetWorkBuffers();
                Queue.Reset();

                AFGBuildableSubsystem* Buildables = World ? AFGBuildableSubsystem::Get(World) : nullptr;
                if (!Buildables)
                {
                    if (!bLoggedMissing)
                    {
                        bLoggedMissing = true;
                        UE_LOG(LogSatiscope, Warning, TEXT("getStorageInv: AFGBuildableSubsystem not found."));
                    }
                    return false;
                }

                TArray<AFGBuildableStorage*> Storages;
                Buildables->GetTypedBuildable<AFGBuildableStorage>(Storages);
                Queue.Reserve(Storages.Num());
                for (AFGBuildableStorage* Storage : Storages)
                {
                    // Dimensional Depot uploaders inherit from AFGBuildableStorage; keep them in getCentralStorage only.
                    if (IsValid(Storage) && !Storage->IsA<AFGCentralStorageContainer>())
                    {
                        Queue.Add(Storage);
                    }
                }
                Rows.Reserve(Queue.Num());
                return true;
            }

            virtual void ProcessItem(UObject* Obj) override
            {
                AFGBuildableStorage* Storage = Cast<AFGBuildableStorage>(Obj);
                if (!Storage)
                {
                    return;
                }

                FStorageRow Row;
                Row.ID = Storage->GetName();
                Row.ClassName = ClassNameOf(Storage->GetClass());
                Row.Name = Storage->mDisplayName.ToString();
                if (Row.Name.IsEmpty())
                {
                    Row.Name = Row.ClassName;
                }
                Row.Location = Storage->GetActorLocation();
                Row.Rotation = Storage->GetActorRotation();

                if (UFGInventoryComponent* Inv = Storage->GetStorageInventory())
                {
                    CollectInventorySummary(Inv, Row.Inventory, &Row.Slots, &Row.SlotsUsed);
                }

                Rows.Add(MoveTemp(Row));
            }

            virtual FString FinishCopy() override
            {
                FString Out;
                TSharedRef<FCompactJsonWriter> Writer =
                    TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
                Writer->WriteArrayStart();
                for (const FStorageRow& R : Rows)
                {
                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("ID"), R.ID);
                    Writer->WriteValue(TEXT("Name"), R.Name);
                    Writer->WriteValue(TEXT("ClassName"), R.ClassName);
                    WriteLocationFull(*Writer, TEXT("location"), R.Location, R.Rotation);
                    WriteInventorySummary(*Writer, TEXT("Inventory"), R.Inventory);
                    Writer->WriteValue(TEXT("Slots"), R.Slots);
                    Writer->WriteValue(TEXT("SlotsUsed"), R.SlotsUsed);
                    Writer->WriteObjectEnd();
                }
                Writer->WriteArrayEnd();
                Writer->Close();
                ResetWorkBuffers();
                return Out;
            }

        private:
            TArray<FStorageRow> Rows;
        };
    }

    TUniquePtr<ISlicedJob> CreateStorageInvJob()
    {
        return MakeUnique<FStorageInvSlicedJob>();
    }

    namespace
    {
        FString TrainStatusToString(ETrainStatus Status)
        {
            switch (Status)
            {
            case ETrainStatus::TS_Parked: return TEXT("Parked");
            case ETrainStatus::TS_ManualDriving: return TEXT("Manual Driving");
            case ETrainStatus::TS_SelfDriving: return TEXT("Self-Driving");
            case ETrainStatus::TS_Derailed: return TEXT("Derailed");
            default: return TEXT("Unknown");
            }
        }

        FString DockingStateToString(ETrainDockingState State)
        {
            switch (State)
            {
            case ETrainDockingState::TDS_None: return TEXT("TDS_None");
            case ETrainDockingState::TDS_ReadyToDock: return TEXT("TDS_ReadyToDock");
            case ETrainDockingState::TDS_Docked: return TEXT("TDS_Docked");
            default: return TEXT("TDS_None");
            }
        }

        FString SelfDrivingErrorToString(ESelfDrivingLocomotiveError Err)
        {
            switch (Err)
            {
            case ESelfDrivingLocomotiveError::SDLE_NoError: return TEXT("SDLE_NoError");
            case ESelfDrivingLocomotiveError::SDLE_NoPower: return TEXT("SDLE_NoPower");
            case ESelfDrivingLocomotiveError::SDLE_NoTimeTable: return TEXT("SDLE_NoTimeTable");
            case ESelfDrivingLocomotiveError::SDLE_InvalidNextStop: return TEXT("SDLE_InvalidNextStop");
            case ESelfDrivingLocomotiveError::SDLE_InvalidLocomotivePlacement: return TEXT("SDLE_InvalidLocomotivePlacement");
            case ESelfDrivingLocomotiveError::SDLE_NoPath: return TEXT("SDLE_NoPath");
            case ESelfDrivingLocomotiveError::SDLE_StationUnreachable: return TEXT("SDLE_StationUnreachable");
            case ESelfDrivingLocomotiveError::SDLE_StationUnreachableWithSignals: return TEXT("SDLE_StationUnreachableWithSignals");
            case ESelfDrivingLocomotiveError::SDLE_LongWaitAtSignal: return TEXT("SDLE_LongWaitAtSignal");
            default: return TEXT("SDLE_NoError");
            }
        }

        FString PathErrorToString(EPathDiagnosticsError Err)
        {
            switch (Err)
            {
            case EPathDiagnosticsError::PDE_NoError: return TEXT("PDE_NoError");
            case EPathDiagnosticsError::PDE_StationUnreachable: return TEXT("PDE_StationUnreachable");
            case EPathDiagnosticsError::PDE_StationUnreachableWithSignals: return TEXT("PDE_StationUnreachableWithSignals");
            default: return TEXT("PDE_NoError");
            }
        }
    }

    bool BuildTrainsSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissing = false;
        AFGRailroadSubsystem* Railroad = World ? AFGRailroadSubsystem::Get(World) : nullptr;
        if (!Railroad)
        {
            if (!bLoggedMissing)
            {
                bLoggedMissing = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getTrains: AFGRailroadSubsystem not found."));
            }
            return false;
        }

        TArray<AFGTrain*> Trains;
        Railroad->GetAllTrains(Trains);

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer =
            TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();

        for (AFGTrain* Train : Trains)
        {
            if (!IsValid(Train))
            {
                continue;
            }

            Writer->WriteObjectStart();
            Writer->WriteValue(TEXT("ID"), Train->GetName());
            FString TrainName = Train->GetTrainName().ToString();
            if (TrainName.IsEmpty())
            {
                TrainName = TEXT("Train");
            }
            Writer->WriteValue(TEXT("Name"), TrainName);
            Writer->WriteValue(TEXT("ClassName"), ClassNameOf(Train->GetClass()));

            AFGRailroadVehicle* FirstVehicle = Train->GetFirstVehicle();
            FVector Loc = Train->mSimulationData.TrainLocation;
            FRotator Rot = FRotator::ZeroRotator;
            if (IsValid(FirstVehicle))
            {
                Loc = FirstVehicle->GetActorLocation();
                Rot = FirstVehicle->GetActorRotation();
            }
            WriteLocationFull(*Writer, TEXT("location"), Loc, Rot);

            double TotalMass = 0.0;
            double PayloadMass = 0.0;
            double MaxPayloadMass = 0.0;

            TArray<AFGRailroadVehicle*> Vehicles;
            for (const TObjectPtr<AFGRailroadVehicle>& V : Train->mConsistData.Vehicles)
            {
                if (IsValid(V))
                {
                    Vehicles.Add(V.Get());
                }
            }
            if (Vehicles.Num() == 0 && IsValid(FirstVehicle))
            {
                Vehicles.Add(FirstVehicle);
            }

            for (AFGRailroadVehicle* V : Vehicles)
            {
                if (const UFGRailroadVehicleMovementComponent* Move = V->GetRailroadVehicleMovementComponent())
                {
                    TotalMass += SafeNumber(Move->GetMass());
                    PayloadMass += SafeNumber(Move->GetPayloadMass());
                    MaxPayloadMass += SafeNumber(Move->GetMaxPayloadMass());
                }
            }

            double SpeedCmS = Train->mSimulationData.Velocity;
            if (IsValid(FirstVehicle))
            {
                if (const UFGRailroadVehicleMovementComponent* Move = FirstVehicle->GetRailroadVehicleMovementComponent())
                {
                    SpeedCmS = Move->GetForwardSpeed();
                }
            }
            // cm/s -> km/h (* 0.036)
            const double ForwardSpeedKmH = SafeNumber(SpeedCmS * 0.036);

            Writer->WriteValue(TEXT("TotalMass"), TotalMass);
            Writer->WriteValue(TEXT("PayloadMass"), PayloadMass);
            Writer->WriteValue(TEXT("MaxPayloadMass"), MaxPayloadMass);
            Writer->WriteValue(TEXT("ForwardSpeed"), ForwardSpeedKmH);

            FString CurrentStationName;
            int32 TimeTableIndex = 0;
            TArray<FTimeTableStop> Stops;
            if (AFGRailroadTimeTable* TimeTable = Train->GetTimeTable())
            {
                TimeTableIndex = TimeTable->GetCurrentStop();
                TimeTable->GetStops(Stops);
                if (Stops.IsValidIndex(TimeTableIndex) && IsValid(Stops[TimeTableIndex].Station))
                {
                    CurrentStationName = Stops[TimeTableIndex].Station->GetStationName().ToString();
                }
            }
            if (CurrentStationName.IsEmpty() && IsValid(Train->mDockedAtStation))
            {
                if (const AFGTrainStationIdentifier* Id = Train->mDockedAtStation->GetStationIdentifier())
                {
                    CurrentStationName = Id->GetStationName().ToString();
                }
            }

            WriteNullableString(*Writer, TEXT("TrainStation"), CurrentStationName);
            Writer->WriteValue(TEXT("Derailed"), Train->IsDerailed());
            Writer->WriteValue(TEXT("PendingDerail"), Train->HasPendingCollision());
            Writer->WriteValue(TEXT("Status"), TrainStatusToString(Train->GetTrainStatus()));

            Writer->WriteArrayStart(TEXT("TimeTable"));
            for (const FTimeTableStop& Stop : Stops)
            {
                Writer->WriteObjectStart();
                const FString StopName = IsValid(Stop.Station) ? Stop.Station->GetStationName().ToString() : FString();
                WriteNullableString(*Writer, TEXT("StationName"), StopName);
                Writer->WriteObjectEnd();
            }
            Writer->WriteArrayEnd();

            Writer->WriteValue(TEXT("TimeTableIndex"), TimeTableIndex);
            Writer->WriteValue(TEXT("SelfDriving"), SelfDrivingErrorToString(Train->GetSelfDrivingError()));
            Writer->WriteValue(TEXT("Docking"), DockingStateToString(Train->GetDockingState()));
            Writer->WriteValue(TEXT("Path"), PathErrorToString(Train->mAtcData.PathDiagnosticsError));

            Writer->WriteArrayStart(TEXT("Vehicles"));
            for (AFGRailroadVehicle* V : Vehicles)
            {
                Writer->WriteObjectStart();
                FString VehName = V->mDisplayName.ToString();
                const FString VehClass = ClassNameOf(V->GetClass());
                if (VehName.IsEmpty())
                {
                    VehName = VehClass;
                }
                Writer->WriteValue(TEXT("Name"), VehName);
                Writer->WriteValue(TEXT("ClassName"), VehClass);

                double VehMass = 0.0;
                double VehPayload = 0.0;
                double VehMaxPayload = 0.0;
                if (const UFGRailroadVehicleMovementComponent* Move = V->GetRailroadVehicleMovementComponent())
                {
                    VehMass = SafeNumber(Move->GetMass());
                    VehPayload = SafeNumber(Move->GetPayloadMass());
                    VehMaxPayload = SafeNumber(Move->GetMaxPayloadMass());
                }
                Writer->WriteValue(TEXT("TotalMass"), VehMass);
                Writer->WriteValue(TEXT("PayloadMass"), VehPayload);
                Writer->WriteValue(TEXT("MaxPayloadMass"), VehMaxPayload);

                TArray<FInventorySummaryEntry> VehInv;
                if (const AFGFreightWagon* Wagon = Cast<AFGFreightWagon>(V))
                {
                    CollectInventorySummary(Wagon->GetFreightInventory(), VehInv);
                }
                WriteInventorySummary(*Writer, TEXT("Inventory"), VehInv);
                Writer->WriteObjectEnd();
            }
            Writer->WriteArrayEnd();

            Writer->WriteObjectEnd();
        }

        Writer->WriteArrayEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }

    bool BuildTrainStationSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissing = false;
        AFGRailroadSubsystem* Railroad = World ? AFGRailroadSubsystem::Get(World) : nullptr;
        if (!Railroad)
        {
            if (!bLoggedMissing)
            {
                bLoggedMissing = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getTrainStation: AFGRailroadSubsystem not found."));
            }
            return false;
        }

        TArray<AFGTrainStationIdentifier*> Stations;
        Railroad->GetAllTrainStations(Stations);

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer =
            TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();

        for (AFGTrainStationIdentifier* StationId : Stations)
        {
            if (!IsValid(StationId))
            {
                continue;
            }
            AFGBuildableRailroadStation* Station = StationId->GetStation();

            Writer->WriteObjectStart();
            const FString ID = IsValid(Station) ? Station->GetName() : StationId->GetName();
            const FString ClassName = IsValid(Station) ? ClassNameOf(Station->GetClass()) : ClassNameOf(StationId->GetClass());
            FString Name = StationId->GetStationName().ToString();
            if (Name.IsEmpty())
            {
                Name = ClassName;
            }
            const FVector Loc = IsValid(Station) ? Station->GetActorLocation() : StationId->GetRealActorLocation();
            const FRotator Rot = IsValid(Station) ? Station->GetActorRotation() : StationId->GetRealActorRotation();

            Writer->WriteValue(TEXT("ID"), ID);
            Writer->WriteValue(TEXT("Name"), Name);
            Writer->WriteValue(TEXT("ClassName"), ClassName);
            WriteLocationFull(*Writer, TEXT("location"), Loc, Rot);
            if (IsValid(Station))
            {
                WritePowerInfo(*Writer, ReadPowerInfo(Station->GetPowerInfo()));
            }
            Writer->WriteObjectEnd();
        }

        Writer->WriteArrayEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }

    bool BuildElevatorsSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissing = false;
        AFGBuildableSubsystem* Buildables = World ? AFGBuildableSubsystem::Get(World) : nullptr;
        if (!Buildables)
        {
            if (!bLoggedMissing)
            {
                bLoggedMissing = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getElevators: AFGBuildableSubsystem not found."));
            }
            return false;
        }

        TArray<AFGBuildableElevator*> Elevators;
        Buildables->GetTypedBuildable<AFGBuildableElevator>(Elevators);

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer =
            TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();

        for (AFGBuildableElevator* Elevator : Elevators)
        {
            if (!IsValid(Elevator))
            {
                continue;
            }

            Writer->WriteObjectStart();
            Writer->WriteValue(TEXT("ID"), Elevator->GetName());
            const FString ClassName = ClassNameOf(Elevator->GetClass());
            FString Name = Elevator->mDisplayName.ToString();
            if (Name.IsEmpty())
            {
                Name = ClassName;
            }
            Writer->WriteValue(TEXT("Name"), Name);
            Writer->WriteValue(TEXT("ClassName"), ClassName);
            WriteLocationFull(*Writer, TEXT("location"), Elevator->GetActorLocation(), Elevator->GetActorRotation());

            TArray<FElevatorFloorStopInfo> Stops;
            Elevator->GetFloorStopInfos(Stops);
            Stops.Sort([](const FElevatorFloorStopInfo& A, const FElevatorFloorStopInfo& B)
            {
                return A.Height < B.Height;
            });

            Writer->WriteArrayStart(TEXT("FloorStops"));
            for (const FElevatorFloorStopInfo& Stop : Stops)
            {
                if (Stop.Height < 0)
                {
                    continue;
                }
                Writer->WriteObjectStart();
                WriteNullableString(*Writer, TEXT("Name"), Stop.FloorName);
                Writer->WriteValue(TEXT("Height"), Stop.Height);
                Writer->WriteObjectEnd();
            }
            Writer->WriteArrayEnd();

            Writer->WriteObjectEnd();
        }

        Writer->WriteArrayEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }

    bool BuildSwitchesSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissing = false;
        AFGBuildableSubsystem* Buildables = World ? AFGBuildableSubsystem::Get(World) : nullptr;
        if (!Buildables)
        {
            if (!bLoggedMissing)
            {
                bLoggedMissing = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getSwitches: AFGBuildableSubsystem not found."));
            }
            return false;
        }

        TArray<AFGBuildableCircuitSwitch*> Switches;
        Buildables->GetTypedBuildable<AFGBuildableCircuitSwitch>(Switches);

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer =
            TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();

        for (AFGBuildableCircuitSwitch* Switch : Switches)
        {
            if (!IsValid(Switch))
            {
                continue;
            }

            Writer->WriteObjectStart();
            Writer->WriteValue(TEXT("ID"), Switch->GetName());
            const FString ClassName = ClassNameOf(Switch->GetClass());
            FString Name = Switch->mDisplayName.ToString();
            if (Name.IsEmpty())
            {
                Name = ClassName;
            }
            Writer->WriteValue(TEXT("Name"), Name);
            Writer->WriteValue(TEXT("ClassName"), ClassName);
            WriteLocationFull(*Writer, TEXT("location"), Switch->GetActorLocation(), Switch->GetActorRotation());

            FString Tag;
            if (Switch->HasBuildingTag_Implementation())
            {
                Tag = Switch->GetBuildingTag_Implementation();
            }
            WriteNullableString(*Writer, TEXT("SwitchTag"), Tag);

            int32 Priority = INDEX_NONE;
            if (const AFGBuildablePriorityPowerSwitch* Prio = Cast<AFGBuildablePriorityPowerSwitch>(Switch))
            {
                Priority = Prio->GetPriority();
            }
            Writer->WriteValue(TEXT("Priority"), Priority);
            Writer->WriteValue(TEXT("IsOn"), Switch->IsSwitchOn());
            Writer->WriteValue(TEXT("Primary"), Switch->GetCircuitID0());
            Writer->WriteValue(TEXT("Secondary"), Switch->GetCircuitID1());
            Writer->WriteObjectEnd();
        }

        Writer->WriteArrayEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }

    namespace
    {
        FString AutopilotErrorToString(EVehicleAutopilotErrorStatus Status)
        {
            switch (Status)
            {
            case EVehicleAutopilotErrorStatus::None: return TEXT("None");
            case EVehicleAutopilotErrorStatus::StationUnreachable: return TEXT("StationUnreachable");
            case EVehicleAutopilotErrorStatus::NotOnPath: return TEXT("NotOnPath");
            case EVehicleAutopilotErrorStatus::TooFewStations: return TEXT("TooFewStations");
            case EVehicleAutopilotErrorStatus::NoFuel: return TEXT("NoFuel");
            case EVehicleAutopilotErrorStatus::Deadlocked: return TEXT("Deadlocked");
            default: return TEXT("None");
            }
        }
    }

    bool BuildVehiclesSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissing = false;
        AFGVehicleSubsystem* VehicleSub = World ? AFGVehicleSubsystem::Get(World) : nullptr;
        if (!VehicleSub)
        {
            if (!bLoggedMissing)
            {
                bLoggedMissing = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getVehicles: AFGVehicleSubsystem not found."));
            }
            return false;
        }

        TMap<FGuid, FString> StationNameByGuid;
        for (AFGDockingStationIdentifier* StationId : VehicleSub->GetDockingStations())
        {
            if (IsValid(StationId))
            {
                const FGuid NodeGuid = StationId->GetPathNodeGUID();
                if (NodeGuid.IsValid())
                {
                    StationNameByGuid.Add(NodeGuid, StationId->GetStationName().ToString());
                }
            }
        }

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer =
            TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();

        for (AFGWheeledVehicleIdentifier* VehId : VehicleSub->GetAllVehicles())
        {
            if (!IsValid(VehId))
            {
                continue;
            }
            AFGWheeledVehicle* Veh = VehId->GetOwnerVehicle();

            const FString ID = IsValid(Veh) ? Veh->GetName() : VehId->GetName();
            const TSubclassOf<AFGWheeledVehicle> VehClass = IsValid(Veh)
                ? TSubclassOf<AFGWheeledVehicle>(Veh->GetClass())
                : VehId->GetVehicleClass();
            const FString ClassName = ClassNameOf(VehClass);
            FString Name = VehId->GetVehicleName().ToString();
            if (Name.IsEmpty() && IsValid(Veh))
            {
                Name = Veh->mDisplayName.ToString();
            }
            if (Name.IsEmpty())
            {
                Name = ClassName;
            }

            FVector Loc = VehId->GetRealActorLocation();
            FRotator Rot = VehId->GetRealActorRotation();
            if (IsValid(Veh))
            {
                Veh->GetVehicleLocationAndRotation(Loc, Rot);
            }

            const TArray<FGuid>& RouteGuids = VehId->GetVehicleRoute();
            const int32 NextIdx = VehId->GetCurrentTargetWaypointIndex();
            TArray<FString> StopNames;
            StopNames.Reserve(RouteGuids.Num());
            for (const FGuid& Guid : RouteGuids)
            {
                FString StopName;
                if (const FString* Found = StationNameByGuid.Find(Guid))
                {
                    StopName = *Found;
                }
                else if (const AFGDockingStationIdentifier* FoundStation = VehicleSub->FindDockingStationIdentifierForPathNodeGuid(Guid))
                {
                    StopName = FoundStation->GetStationName().ToString();
                }
                StopNames.Add(MoveTemp(StopName));
            }

            FString PathName;
            for (const FString& StopName : StopNames)
            {
                if (StopName.IsEmpty())
                {
                    continue;
                }
                if (!PathName.IsEmpty())
                {
                    PathName += TEXT(" -> ");
                }
                PathName += StopName;
            }
            const FString NextStop = StopNames.IsValidIndex(NextIdx) ? StopNames[NextIdx] : FString();

            const bool bAutopilot = VehId->IsAutopilotEnabled();
            const bool bDocking = VehId->IsCurrentlyDocking();
            const FString AutoPilotStatus = AutopilotErrorToString(VehId->GetAutopilotErrorStatus());

            FString DriverName;
            double ForwardSpeedKmH = 0.0;
            bool bAirborne = false;
            bool bHasFuel = true;
            double FuelConsumption = 0.0;
            bool bHasFuelConsumption = false;
            TArray<FInventorySummaryEntry> StorageInv;
            TArray<FInventorySummaryEntry> FuelInv;

            if (IsValid(Veh))
            {
                if (const AFGCharacterPlayer* Driver = Veh->GetDriver())
                {
                    const AFGPlayerState* PS = Driver->GetControllingPlayerState();
                    if (!PS)
                    {
                        PS = Cast<AFGPlayerState>(Driver->GetPlayerState());
                    }
                    if (PS)
                    {
                        DriverName = PS->GetUserName();
                        if (DriverName.IsEmpty())
                        {
                            DriverName = PS->GetPlayerName();
                        }
                    }
                }
                ForwardSpeedKmH = SafeNumber(static_cast<double>(Veh->GetSpeedInKMH()));
                if (const UFGWheeledVehicleMovementComponent* Move = Veh->GetVehicleMovementComponent())
                {
                    bAirborne = Move->IsInAir();
                }
                bHasFuel = Veh->HasFuel();
                FuelConsumption = bAutopilot
                    ? static_cast<double>(Veh->GetAutopilotFuelConsumption())
                    : static_cast<double>(Veh->GetManualFuelConsumption());
                bHasFuelConsumption = FMath::IsFinite(FuelConsumption);
                CollectInventorySummary(Veh->GetStorageInventory(), StorageInv);
                CollectInventorySummary(Veh->GetFuelInventory(), FuelInv);
            }
            else if (VehClass)
            {
                if (const AFGWheeledVehicle* Cdo = VehClass->GetDefaultObject<AFGWheeledVehicle>())
                {
                    FuelConsumption = bAutopilot
                        ? static_cast<double>(Cdo->GetAutopilotFuelConsumption())
                        : static_cast<double>(Cdo->GetManualFuelConsumption());
                    bHasFuelConsumption = FMath::IsFinite(FuelConsumption);
                }
            }

            Writer->WriteObjectStart();
            Writer->WriteValue(TEXT("ID"), ID);
            WriteNullableString(*Writer, TEXT("Name"), Name);
            WriteNullableString(*Writer, TEXT("ClassName"), ClassName);
            WriteLocationFull(*Writer, TEXT("location"), Loc, Rot);
            WriteNullableString(*Writer, TEXT("PathName"), PathName);

            Writer->WriteArrayStart(TEXT("Route"));
            for (int32 i = 0; i < StopNames.Num(); ++i)
            {
                Writer->WriteObjectStart();
                Writer->WriteValue(TEXT("Index"), i);
                WriteNullableString(*Writer, TEXT("Name"), StopNames[i]);
                Writer->WriteValue(TEXT("IsStation"), !StopNames[i].IsEmpty());
                Writer->WriteValue(TEXT("IsNextStop"), i == NextIdx);
                Writer->WriteObjectEnd();
            }
            Writer->WriteArrayEnd();

            WriteNullableString(*Writer, TEXT("NextStop"), NextStop);
            Writer->WriteValue(TEXT("NextStopIndex"), NextIdx);
            Writer->WriteValue(TEXT("IsCurrentlyDocking"), bDocking);
            Writer->WriteValue(TEXT("AutoPilotStatus"), AutoPilotStatus);
            WriteNullableString(*Writer, TEXT("Driver"), DriverName);
            Writer->WriteValue(TEXT("ForwardSpeed"), ForwardSpeedKmH);
            Writer->WriteValue(TEXT("Airborne"), bAirborne);
            Writer->WriteValue(TEXT("Autopilot"), bAutopilot);
            Writer->WriteValue(TEXT("HasFuel"), bHasFuel);
            if (bHasFuelConsumption)
            {
                WriteOptionalNumber(*Writer, TEXT("FuelConsumption"), FuelConsumption);
            }
            WriteInventorySummary(*Writer, TEXT("Inventory"), StorageInv);
            WriteInventorySummary(*Writer, TEXT("FuelInventory"), FuelInv);
            Writer->WriteObjectEnd();
        }

        Writer->WriteArrayEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }

    namespace
    {
        FString DroneFlyingModeToString(EDroneFlyingMode Mode)
        {
            switch (Mode)
            {
            case EDroneFlyingMode::DFM_None: return TEXT("None");
            case EDroneFlyingMode::DFM_Flying: return TEXT("Flying");
            case EDroneFlyingMode::DFM_Travel: return TEXT("Travelling");
            default: return TEXT("None");
            }
        }

        FString DroneStationNameOf(const AFGBuildableDroneStation* Station)
        {
            if (!IsValid(Station))
            {
                return FString();
            }
            if (const AFGDroneStationInfo* Info = Station->GetInfo())
            {
                return Info->GetBuildingTag_Implementation();
            }
            return FString();
        }
    }

    bool BuildDroneSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissing = false;
        AFGDroneSubsystem* DroneSub = World ? AFGDroneSubsystem::Get(World) : nullptr;
        if (!DroneSub)
        {
            if (!bLoggedMissing)
            {
                bLoggedMissing = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getDrone: AFGDroneSubsystem not found."));
            }
            return false;
        }

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer =
            TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();

        for (AFGDroneVehicle* Drone : DroneSub->GetAllDrones())
        {
            if (!IsValid(Drone))
            {
                continue;
            }

            const FString ClassName = ClassNameOf(Drone->GetClass());
            FString Name = Drone->mDisplayName.ToString();
            if (Name.IsEmpty())
            {
                Name = TEXT("Drone");
            }

            AFGBuildableDroneStation* Home = Drone->GetHomeStation();
            const FString HomeName = DroneStationNameOf(Home);
            AFGDroneStationInfo* PairedInfo = (IsValid(Home) && Home->GetInfo()) ? Home->GetInfo()->GetPairedStation() : nullptr;
            const bool bHasPaired = IsValid(PairedInfo);
            const FString PairedName = bHasPaired ? PairedInfo->GetBuildingTag_Implementation() : FString();
            const FString DestName = DroneStationNameOf(Drone->GetCurrentDestinationStation());

            double FlyingSpeedKmH = 0.0;
            double MaxSpeedKmH = 0.0;
            FString FlyingMode = TEXT("None");
            if (const UFGDroneMovementComponent* Move = Drone->GetDroneMovementComponent())
            {
                // Unreal velocity is cm/s -> km/h (* 0.036).
                FlyingSpeedKmH = SafeNumber(Move->GetVelocity().Size() * 0.036);
                MaxSpeedKmH = SafeNumber(static_cast<double>(Move->GetMaxSpeed()) * 0.036);
                FlyingMode = DroneFlyingModeToString(Move->GetFlyingMode());
            }

            TArray<FInventorySummaryEntry> Inv;
            CollectInventorySummary(Drone->GetStorageInventory(), Inv);

            Writer->WriteObjectStart();
            Writer->WriteValue(TEXT("ID"), Drone->GetName());
            Writer->WriteValue(TEXT("Name"), Name);
            Writer->WriteValue(TEXT("ClassName"), ClassName);
            WriteLocationFull(*Writer, TEXT("location"), Drone->GetActorLocation(), Drone->GetActorRotation());
            WriteNullableString(*Writer, TEXT("HomeStation"), HomeName);
            WriteNullableString(*Writer, TEXT("PairedStation"), PairedName);
            Writer->WriteValue(TEXT("HasPairedStation"), bHasPaired);
            WriteNullableString(*Writer, TEXT("CurrentDestination"), DestName);
            Writer->WriteValue(TEXT("FlyingSpeed"), FlyingSpeedKmH);
            Writer->WriteValue(TEXT("MaxSpeed"), MaxSpeedKmH);
            Writer->WriteValue(TEXT("CurrentFlyingMode"), FlyingMode);
            WriteInventorySummary(*Writer, TEXT("Inventory"), Inv);
            Writer->WriteObjectEnd();
        }

        Writer->WriteArrayEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }

    namespace
    {
        FString DroneStatusToString(EDroneStatus Status)
        {
            switch (Status)
            {
            case EDroneStatus::EDS_NO_DRONE: return TEXT("No Drone");
            case EDroneStatus::EDS_DOCKED: return TEXT("Docked");
            case EDroneStatus::EDS_LOADING: return TEXT("Loading");
            case EDroneStatus::EDS_TAKEOFF: return TEXT("Takeoff");
            case EDroneStatus::EDS_EN_ROUTE: return TEXT("En Route");
            case EDroneStatus::EDS_DOCKING: return TEXT("Docking");
            case EDroneStatus::EDS_UNLOADING: return TEXT("Unloading");
            case EDroneStatus::EDS_NOT_ENOUGH_FUEL: return TEXT("Not Enough Fuel");
            case EDroneStatus::EDS_CANNOT_UNLOAD: return TEXT("Cannot Unload");
            default: return TEXT("No Drone");
            }
        }
    }

    bool BuildDroneStationSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissing = false;
        AFGDroneSubsystem* DroneSub = World ? AFGDroneSubsystem::Get(World) : nullptr;
        if (!DroneSub)
        {
            if (!bLoggedMissing)
            {
                bLoggedMissing = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getDroneStation: AFGDroneSubsystem not found."));
            }
            return false;
        }

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer =
            TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();

        for (AFGDroneStationInfo* Info : DroneSub->GetAllStations())
        {
            if (!IsValid(Info))
            {
                continue;
            }
            AFGBuildableDroneStation* Station = Info->GetStation();

            const FString ID = IsValid(Station) ? Station->GetName() : Info->GetName();
            const FString ClassName = IsValid(Station) ? ClassNameOf(Station->GetClass()) : ClassNameOf(Info->GetClass());
            FString Name = Info->GetBuildingTag_Implementation();
            if (Name.IsEmpty() && IsValid(Station))
            {
                Name = Station->mDisplayName.ToString();
            }
            if (Name.IsEmpty())
            {
                Name = ClassName;
            }

            const FVector Loc = IsValid(Station) ? Station->GetActorLocation() : Info->GetStationLocation();
            const FRotator Rot = IsValid(Station) ? Station->GetActorRotation() : FRotator::ZeroRotator;

            AFGDroneStationInfo* Paired = Info->GetPairedStation();
            const FString PairedName = IsValid(Paired) ? Paired->GetBuildingTag_Implementation() : FString();

            TArray<FInventorySummaryEntry> FuelInv;
            TArray<FInventorySummaryEntry> InputInv;
            TArray<FInventorySummaryEntry> OutputInv;
            if (IsValid(Station))
            {
                CollectInventorySummary(Station->GetFuelInventory(), FuelInv);
                CollectInventorySummary(Station->GetInputInventory(), InputInv);
                CollectInventorySummary(Station->GetOutputInventory(), OutputInv);
            }

            Writer->WriteObjectStart();
            Writer->WriteValue(TEXT("ID"), ID);
            Writer->WriteValue(TEXT("Name"), Name);
            Writer->WriteValue(TEXT("ClassName"), ClassName);
            WriteLocationFull(*Writer, TEXT("location"), Loc, Rot);
            WriteNullableString(*Writer, TEXT("PairedStation"), PairedName);
            Writer->WriteValue(TEXT("DroneStatus"), DroneStatusToString(Info->GetDroneStatus()));

            const FFGDroneFuelInformation* FuelInfo = Info->Native_GetActiveFuelInfo();
            if (FuelInfo && FuelInfo->FuelItemDescriptor)
            {
                Writer->WriteObjectStart(TEXT("ActiveFuel"));
                WriteNullableString(*Writer, TEXT("FuelName"), ItemNameOf(FuelInfo->FuelItemDescriptor));
                Writer->WriteValue(TEXT("EstimatedFuelCostRate"), SafeNumber(FuelInfo->EstimatedFuelCostRate));
                Writer->WriteObjectEnd();
            }
            else if (TSubclassOf<UFGItemDescriptor> ActiveFuelType = Info->GetDroneActiveFuelType())
            {
                Writer->WriteObjectStart(TEXT("ActiveFuel"));
                WriteNullableString(*Writer, TEXT("FuelName"), ItemNameOf(ActiveFuelType));
                Writer->WriteValue(TEXT("EstimatedFuelCostRate"), 0.0);
                Writer->WriteObjectEnd();
            }
            else
            {
                Writer->WriteNull(TEXT("ActiveFuel"));
            }

            Writer->WriteValue(TEXT("AvgIncRate"), SafeNumber(Info->GetAverageTotalIncomingItemRate()));
            Writer->WriteValue(TEXT("AvgOutRate"), SafeNumber(Info->GetAverageTotalOutgoingItemRate()));
            Writer->WriteValue(TEXT("AvgRndTrip"), FormatHMS(Info->GetAverageRoundTripTime()));
            WriteInventorySummary(*Writer, TEXT("FuelInventory"), FuelInv);
            WriteInventorySummary(*Writer, TEXT("InputInventory"), InputInv);
            WriteInventorySummary(*Writer, TEXT("OutputInventory"), OutputInv);
            Writer->WriteObjectEnd();
        }

        Writer->WriteArrayEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }

    namespace
    {
        FString DockingStationStatusToString(EDockingStationStatus Status)
        {
            switch (Status)
            {
            case EDockingStationStatus::DSS_Operational: return TEXT("Operational");
            case EDockingStationStatus::DSS_FuelTypeWarning: return TEXT("Fuel Type Warning");
            case EDockingStationStatus::DSS_NoPowerWarning: return TEXT("No Power");
            default: return TEXT("Operational");
            }
        }
    }

    bool BuildTruckStationSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissing = false;
        AFGVehicleSubsystem* VehicleSub = World ? AFGVehicleSubsystem::Get(World) : nullptr;
        if (!VehicleSub)
        {
            if (!bLoggedMissing)
            {
                bLoggedMissing = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getTruckStation: AFGVehicleSubsystem not found."));
            }
            return false;
        }

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer =
            TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();

        for (AFGDockingStationIdentifier* StationId : VehicleSub->GetDockingStations())
        {
            if (!IsValid(StationId))
            {
                continue;
            }
            AFGBuildableDockingStation* Station = StationId->GetStation();

            const FString ID = IsValid(Station) ? Station->GetName() : StationId->GetName();
            const FString ClassName = IsValid(Station) ? ClassNameOf(Station->GetClass()) : ClassNameOf(StationId->GetClass());
            FString Name = StationId->GetStationName().ToString();
            if (Name.IsEmpty() && IsValid(Station))
            {
                Name = Station->mDisplayName.ToString();
            }
            if (Name.IsEmpty())
            {
                Name = ClassName;
            }

            const FVector Loc = IsValid(Station) ? Station->GetActorLocation() : StationId->GetRealActorLocation();
            const FRotator Rot = IsValid(Station) ? Station->GetActorRotation() : StationId->GetRealActorRotation();

            FString LoadMode;
            double TransferRate = 0.0;
            double MaxTransferRate = 0.0;
            double FuelRate = 0.0;
            bool bHasRates = false;
            bool bIsTransferring = false;
            TArray<FInventorySummaryEntry> FuelInv;
            TArray<FInventorySummaryEntry> CargoInv;

            if (IsValid(Station))
            {
                LoadMode = Station->GetIsInLoadMode() ? TEXT("Loading") : TEXT("Unloading");
                bIsTransferring = Station->IsLoadUnloading();
                // Header-confirmed units from FGBuildableDockingStation.h:
                // GetItemTransferRate() = items/s, GetMaximumStackTransferRate() = stacks/s, GetVehicleFuelConsumptionRate() = fuel items/s.
                TransferRate = static_cast<double>(Station->GetItemTransferRate());
                MaxTransferRate = static_cast<double>(Station->GetMaximumStackTransferRate());
                FuelRate = static_cast<double>(Station->GetVehicleFuelConsumptionRate());
                bHasRates = true;
                CollectInventorySummary(Station->GetFuelInventory(), FuelInv);
                CollectInventorySummary(Station->GetInventory(), CargoInv);
            }

            Writer->WriteObjectStart();
            Writer->WriteValue(TEXT("ID"), ID);
            Writer->WriteValue(TEXT("Name"), Name);
            Writer->WriteValue(TEXT("ClassName"), ClassName);
            WriteLocationFull(*Writer, TEXT("location"), Loc, Rot);
            WriteNullableString(*Writer, TEXT("LoadMode"), LoadMode);
            Writer->WriteValue(TEXT("IsTransferring"), bIsTransferring);
            Writer->WriteValue(TEXT("StationStatus"), DockingStationStatusToString(StationId->GetStationStatus()));
            if (bHasRates)
            {
                WriteOptionalNumber(*Writer, TEXT("TransferRate"), TransferRate);
                WriteOptionalNumber(*Writer, TEXT("MaxTransferRate"), MaxTransferRate);
                WriteOptionalNumber(*Writer, TEXT("FuelRate"), FuelRate);
            }
            WriteInventorySummary(*Writer, TEXT("FuelInventory"), FuelInv);
            WriteInventorySummary(*Writer, TEXT("Inventory"), CargoInv);
            Writer->WriteObjectEnd();
        }

        Writer->WriteArrayEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }

    bool BuildResourceSinkSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissing = false;
        AFGResourceSinkSubsystem* Sink = World ? AFGResourceSinkSubsystem::Get(World) : nullptr;
        if (!Sink)
        {
            if (!bLoggedMissing)
            {
                bLoggedMissing = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getResourceSink: AFGResourceSinkSubsystem not found."));
            }
            return false;
        }

        const EResourceSinkTrack Track = EResourceSinkTrack::RST_Default;
        const int64 TotalPoints = Sink->GetNumTotalPoints(Track);
        const int32 NumCoupons = Sink->GetNumCoupons();
        const int64 PointsToCoupon = Sink->GetNumPointsToNextCoupon(Track);
        const double Percent = SafeNumber(static_cast<double>(Sink->GetProgressionTowardsNextCoupon(Track)) * 100.0);
        const TArray<int32> GraphPoints = Sink->GetGlobalPointHistory(Track);

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer =
            TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();
        Writer->WriteObjectStart();
        Writer->WriteValue(TEXT("Name"), FString(TEXT("A.W.E.S.O.M.E.")));
        Writer->WriteValue(TEXT("TotalPoints"), TotalPoints);
        Writer->WriteValue(TEXT("NumCoupon"), NumCoupons);
        Writer->WriteValue(TEXT("PointsToCoupon"), PointsToCoupon);
        Writer->WriteValue(TEXT("Percent"), Percent);
        Writer->WriteArrayStart(TEXT("GraphPoints"));
        for (int32 Pt : GraphPoints)
        {
            Writer->WriteValue(Pt);
        }
        Writer->WriteArrayEnd();
        Writer->WriteObjectEnd();
        Writer->WriteArrayEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }
}
