#include "SatiscopePower.h"

#include "FGCircuit.h"
#include "FGCircuitSubsystem.h"
#include "FGPowerCircuit.h"
#include "SatiscopeHelpers.h"
#include "UObject/UnrealType.h"

namespace Satiscope
{
    FString BuildPowerSnapshot(UWorld* World)
    {
        FString Out;
        TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();

        AFGCircuitSubsystem* CircuitSubsystem = World ? AFGCircuitSubsystem::Get(World) : nullptr;
        if (CircuitSubsystem)
        {
            // AFGCircuitSubsystem::mCircuits is private, so read it through Unreal's UPROPERTY reflection.
            const FMapProperty* CircuitsProp = FindFProperty<FMapProperty>(AFGCircuitSubsystem::StaticClass(), TEXT("mCircuits"));
            const FObjectPropertyBase* ValueProp = CircuitsProp ? CastField<FObjectPropertyBase>(CircuitsProp->ValueProp) : nullptr;

            if (CircuitsProp && ValueProp)
            {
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

                    // Every UFGPowerCircuit in the same group shares the group's stats.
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

                    const double PowerProduction = SafeNumber(Stats.PowerProduced);
                    const double PowerConsumed = SafeNumber(Stats.PowerConsumed);
                    const double PowerCapacity = SafeNumber(Rep->GetPowerProductionCapacity());
                    const double PowerMaxConsumed = SafeNumber(Rep->GetMaximumPowerConsumption());

                    const double BatteryCapacity = SafeNumber(Rep->GetBatterySumPowerStoreCapacity());
                    const double BatteryStore = SafeNumber(Rep->GetBatterySumPowerStore());
                    const double BatteryPercent = BatteryCapacity > 0.0
                        ? FMath::Clamp((BatteryStore / BatteryCapacity) * 100.0, 0.0, 100.0)
                        : 0.0;
                    const double BatteryInput = SafeNumber(Rep->GetBatterySumPowerInput());
                    const double BatteryOutput = SafeNumber(Rep->GetBatterySumPowerOutput());
                    const double BatteryDifferential = BatteryInput - BatteryOutput;

                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("CircuitGroupID"), GroupID);
                    Writer->WriteValue(TEXT("PowerProduction"), PowerProduction);
                    Writer->WriteValue(TEXT("PowerConsumed"), PowerConsumed);
                    Writer->WriteValue(TEXT("PowerCapacity"), PowerCapacity);
                    Writer->WriteValue(TEXT("PowerMaxConsumed"), PowerMaxConsumed);
                    Writer->WriteValue(TEXT("BatteryInput"), BatteryInput);
                    Writer->WriteValue(TEXT("BatteryOutput"), BatteryOutput);
                    Writer->WriteValue(TEXT("BatteryDifferential"), BatteryDifferential);
                    Writer->WriteValue(TEXT("BatteryPercent"), BatteryPercent);
                    Writer->WriteValue(TEXT("BatteryCapacity"), BatteryCapacity);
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
            }
        }

        Writer->WriteArrayEnd();
        Writer->Close();
        return Out;
    }
}
