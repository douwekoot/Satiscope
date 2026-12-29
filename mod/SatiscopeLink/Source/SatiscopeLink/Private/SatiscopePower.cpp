#include "SatiscopePower.h"

#include "FGCircuit.h"
#include "FGCircuitSubsystem.h"
#include "FGPowerCircuit.h"
#include "SatiscopeHelpers.h"
#include "UObject/UnrealType.h"

namespace Satiscope
{
    bool BuildPowerSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissingSubsystem = false;
        static bool bLoggedMissingProperty = false;

        AFGCircuitSubsystem* CircuitSubsystem = World ? AFGCircuitSubsystem::Get(World) : nullptr;
        if (!CircuitSubsystem)
        {
            if (!bLoggedMissingSubsystem)
            {
                bLoggedMissingSubsystem = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getPower: AFGCircuitSubsystem not available yet."));
            }
            return false;
        }
        bLoggedMissingSubsystem = false;

        // AFGCircuitSubsystem::mCircuits is private, so read it through Unreal's UPROPERTY reflection.
        const FMapProperty* CircuitsProp = FindFProperty<FMapProperty>(AFGCircuitSubsystem::StaticClass(), TEXT("mCircuits"));
        const FObjectPropertyBase* ValueProp = CircuitsProp ? CastField<FObjectPropertyBase>(CircuitsProp->ValueProp) : nullptr;
        if (!CircuitsProp || !ValueProp)
        {
            if (!bLoggedMissingProperty)
            {
                bLoggedMissingProperty = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getPower: AFGCircuitSubsystem::mCircuits property not found or unexpected type."));
            }
            return false;
        }

        TMap<int32, TArray<UFGPowerCircuit*>> Groups;
        FScriptMapHelper MapHelper(CircuitsProp, CircuitsProp->ContainerPtrToValuePtr<void>(CircuitSubsystem));
        for (int32 Index = 0; Index < MapHelper.GetMaxIndex(); ++Index)
        {
            if (!MapHelper.IsValidIndex(Index))
            {
                continue;
            }
            UObject* RawCircuit = ValueProp->GetObjectPropertyValue(MapHelper.GetValuePtr(Index));
            UFGPowerCircuit* PowerCircuit = Cast<UFGPowerCircuit>(RawCircuit);
            if (!PowerCircuit)
            {
                continue;
            }
            const int32 GroupID = PowerCircuit->GetCircuitGroupID();
            if (GroupID < 0)
            {
                continue;
            }
            Groups.FindOrAdd(GroupID).Add(PowerCircuit);
        }

        TArray<int32> GroupIDs;
        Groups.GetKeys(GroupIDs);
        GroupIDs.Sort();

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();

        for (const int32 GroupID : GroupIDs)
        {
            TArray<UFGPowerCircuit*>& Circuits = Groups[GroupID];
            if (Circuits.Num() == 0)
            {
                continue;
            }
            Circuits.Sort([](const UFGPowerCircuit& A, const UFGPowerCircuit& B)
            {
                return A.GetCircuitID() < B.GetCircuitID();
            });

            // Unproven assumption (to verify in the switch game test): Circuits[0] holds the combined group totals
            // written by UFGPowerCircuitGroup::TickPowerCircuitGroup. If sub-circuits differ, sum them instead.
            UFGPowerCircuit* Rep = Circuits[0];
            FPowerCircuitStats Stats;
            Rep->GetStats(Stats);

            bool bFuseTriggered = false;
            for (UFGPowerCircuit* Circuit : Circuits)
            {
                if (Circuit->IsFuseTriggered())
                {
                    bFuseTriggered = true;
                    break;
                }
            }

            const double BatteryCapacityRaw = Rep->GetBatterySumPowerStoreCapacity();
            const double BatteryStoreRaw = Rep->GetBatterySumPowerStore();
            const double BatteryInputRaw = Rep->GetBatterySumPowerInput();
            const double BatteryOutputRaw = Rep->GetBatterySumPowerOutput();
            const bool bBatteryValid = FMath::IsFinite(BatteryCapacityRaw) && FMath::IsFinite(BatteryStoreRaw);
            const double BatteryPercent = (bBatteryValid && BatteryCapacityRaw > 0.0)
                ? FMath::Clamp((BatteryStoreRaw / BatteryCapacityRaw) * 100.0, 0.0, 100.0)
                : 0.0;

            Writer->WriteObjectStart();
            Writer->WriteValue(TEXT("CircuitGroupID"), GroupID);
            Writer->WriteValue(TEXT("PowerProduction"), SafeNumber(Stats.PowerProduced));
            Writer->WriteValue(TEXT("PowerConsumed"), SafeNumber(Stats.PowerConsumed));
            Writer->WriteValue(TEXT("PowerCapacity"), SafeNumber(Rep->GetPowerProductionCapacity()));
            Writer->WriteValue(TEXT("PowerMaxConsumed"), SafeNumber(Rep->GetMaximumPowerConsumption()));
            WriteOptionalNumber(*Writer, TEXT("BatteryInput"), BatteryInputRaw);
            WriteOptionalNumber(*Writer, TEXT("BatteryOutput"), BatteryOutputRaw);
            if (FMath::IsFinite(BatteryInputRaw) && FMath::IsFinite(BatteryOutputRaw))
            {
                Writer->WriteValue(TEXT("BatteryDifferential"), BatteryInputRaw - BatteryOutputRaw);
            }
            if (bBatteryValid)
            {
                Writer->WriteValue(TEXT("BatteryPercent"), BatteryPercent);
                Writer->WriteValue(TEXT("BatteryCapacity"), BatteryCapacityRaw);
            }
            Writer->WriteValue(TEXT("BatteryTimeEmpty"), FormatHMS(Rep->GetTimeToBatteriesEmpty()));
            Writer->WriteValue(TEXT("BatteryTimeFull"), FormatHMS(Rep->GetTimeToBatteriesFull()));
            Writer->WriteArrayStart(TEXT("AssociatedCircuits"));
            for (const UFGPowerCircuit* Circuit : Circuits)
            {
                Writer->WriteValue(Circuit->GetCircuitID());
            }
            Writer->WriteArrayEnd();
            Writer->WriteValue(TEXT("FuseTriggered"), bFuseTriggered);
            Writer->WriteObjectEnd();
        }

        Writer->WriteArrayEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }
}
