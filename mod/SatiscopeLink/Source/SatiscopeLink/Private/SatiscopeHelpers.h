#pragma once

#include "CoreMinimal.h"
#include "FGCircuit.h"
#include "FGInventoryComponent.h"
#include "FGPowerCircuit.h"
#include "FGPowerInfoComponent.h"
#include "Policies/CondensedJsonPrintPolicy.h"
#include "Resources/FGItemDescriptor.h"
#include "Serialization/JsonWriter.h"

DECLARE_LOG_CATEGORY_EXTERN(LogSatiscope, Log, All);

namespace Satiscope
{
    using FCompactJsonWriter = TJsonWriter<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>;

    inline double SafeNumber(double Value)
    {
        return FMath::IsFinite(Value) ? Value : 0.0;
    }

    // Positions go out in whole cm: a double is otherwise written with up to 17 digits, which doubles the big map layers.
    inline int64 WholeCm(double Value)
    {
        return FMath::RoundToInt64(SafeNumber(Value));
    }

    // Omit optional numbers when non-finite instead of fabricating 0.
    inline void WriteOptionalNumber(FCompactJsonWriter& Writer, const TCHAR* Key, double Value)
    {
        if (FMath::IsFinite(Value))
        {
            Writer.WriteValue(Key, Value);
        }
    }

    inline FString FormatHMS(float Seconds)
    {
        if (!FMath::IsFinite(Seconds) || Seconds <= 0.0f)
        {
            return TEXT("00:00:00");
        }
        const int64 TotalSeconds = FMath::Max<int64>(0, FMath::RoundToInt64(Seconds));
        const int64 Hours = TotalSeconds / 3600;
        const int64 Minutes = (TotalSeconds % 3600) / 60;
        const int64 Secs = TotalSeconds % 60;
        return FString::Printf(TEXT("%02lld:%02lld:%02lld"), Hours, Minutes, Secs);
    }

    inline FString ClassNameOf(const UClass* Class)
    {
        return Class ? Class->GetName() : FString();
    }

    inline FString ItemNameOf(TSubclassOf<UFGItemDescriptor> ItemClass)
    {
        if (!ItemClass)
        {
            return FString();
        }
        return UFGItemDescriptor::GetItemName(ItemClass).ToString();
    }

    inline bool IsFluidForm(EResourceForm Form)
    {
        return Form == EResourceForm::RF_LIQUID || Form == EResourceForm::RF_GAS;
    }

    // Fluids and gases in Satisfactory inventories are stored in litres (1000 L = 1 m3).
    inline double ConvertInventoryAmount(TSubclassOf<UFGItemDescriptor> ItemClass, int32 RawAmount)
    {
        if (!ItemClass)
        {
            return static_cast<double>(RawAmount);
        }
        const EResourceForm Form = UFGItemDescriptor::GetForm(ItemClass);
        return IsFluidForm(Form) ? static_cast<double>(RawAmount) / 1000.0 : static_cast<double>(RawAmount);
    }

    inline FString ResourceFormToString(EResourceForm Form)
    {
        switch (Form)
        {
        case EResourceForm::RF_SOLID: return TEXT("Solid");
        case EResourceForm::RF_LIQUID: return TEXT("Liquid");
        case EResourceForm::RF_GAS: return TEXT("Gas");
        default: return TEXT("Invalid");
        }
    }

    inline FString ColorToHex(const FColor& Color)
    {
        return FString::Printf(TEXT("#%02X%02X%02X"), Color.R, Color.G, Color.B);
    }

    inline void WriteNullableString(FCompactJsonWriter& Writer, const TCHAR* Key, const FString& Value)
    {
        if (Value.IsEmpty())
        {
            Writer.WriteNull(Key);
        }
        else
        {
            Writer.WriteValue(Key, Value);
        }
    }

    inline void WriteLocationXYZ(FCompactJsonWriter& Writer, const TCHAR* Key, const FVector& Loc)
    {
        Writer.WriteObjectStart(Key);
        Writer.WriteValue(TEXT("x"), WholeCm(Loc.X));
        Writer.WriteValue(TEXT("y"), WholeCm(Loc.Y));
        Writer.WriteValue(TEXT("z"), WholeCm(Loc.Z));
        Writer.WriteObjectEnd();
    }

    inline void WriteLocationFull(FCompactJsonWriter& Writer, const TCHAR* Key, const FVector& Loc, const FRotator& Rot)
    {
        Writer.WriteObjectStart(Key);
        Writer.WriteValue(TEXT("x"), WholeCm(Loc.X));
        Writer.WriteValue(TEXT("y"), WholeCm(Loc.Y));
        Writer.WriteValue(TEXT("z"), WholeCm(Loc.Z));
        Writer.WriteValue(TEXT("rotation"), SafeNumber(Rot.Yaw));
        Writer.WriteValue(TEXT("pitch"), SafeNumber(Rot.Pitch));
        Writer.WriteObjectEnd();
    }

    struct FInventorySummaryEntry
    {
        FString Name;
        FString ClassName;
        double Amount = 0.0;
        double MaxAmount = 0.0;
    };

    // Use the slot's real capacity when the building sets one (for example Water Extractors hold 200 m3, not 50 m3).
    inline double SlotMaxAmountOf(const UFGInventoryComponent* Inv, int32 SlotIndex, TSubclassOf<UFGItemDescriptor> ItemClass)
    {
        if (Inv && ItemClass)
        {
            const int32 RawSlotSize = Inv->GetSlotSize(SlotIndex, ItemClass);
            if (RawSlotSize > 0)
            {
                return SafeNumber(ConvertInventoryAmount(ItemClass, RawSlotSize));
            }
        }
        return ItemClass ? SafeNumber(UFGItemDescriptor::GetStackSizeConverted(ItemClass)) : 0.0;
    }

    inline void CollectInventorySummary(const UFGInventoryComponent* Inv, TArray<FInventorySummaryEntry>& OutEntries, int32* OutSlotsTotal = nullptr, int32* OutSlotsUsed = nullptr)
    {
        OutEntries.Reset();
        if (OutSlotsTotal) *OutSlotsTotal = 0;
        if (OutSlotsUsed) *OutSlotsUsed = 0;
        if (!Inv)
        {
            return;
        }
        const int32 Size = Inv->GetSizeLinear();
        if (OutSlotsTotal) *OutSlotsTotal = Size;
        int32 Used = 0;
        struct FItemTotals
        {
            int32 Amount = 0;
            double MaxAmount = 0.0;
        };
        TMap<TSubclassOf<UFGItemDescriptor>, FItemTotals> Totals;
        for (int32 i = 0; i < Size; ++i)
        {
            FInventoryStack Stack;
            if (Inv->GetStackFromIndex(i, Stack) && Stack.HasItems() && Stack.Item.GetItemClass())
            {
                Used++;
                const TSubclassOf<UFGItemDescriptor> ItemClass = Stack.Item.GetItemClass();
                FItemTotals& Total = Totals.FindOrAdd(ItemClass);
                Total.Amount += Stack.NumItems;
                Total.MaxAmount = FMath::Max(Total.MaxAmount, SlotMaxAmountOf(Inv, i, ItemClass));
            }
        }
        if (OutSlotsUsed) *OutSlotsUsed = Used;
        for (const TPair<TSubclassOf<UFGItemDescriptor>, FItemTotals>& Pair : Totals)
        {
            FInventorySummaryEntry Entry;
            Entry.Name = ItemNameOf(Pair.Key);
            Entry.ClassName = ClassNameOf(Pair.Key);
            Entry.Amount = ConvertInventoryAmount(Pair.Key, Pair.Value.Amount);
            Entry.MaxAmount = Pair.Value.MaxAmount;
            OutEntries.Add(MoveTemp(Entry));
        }
    }

    inline void WriteInventorySummary(FCompactJsonWriter& Writer, const TCHAR* Key, const TArray<FInventorySummaryEntry>& Entries)
    {
        Writer.WriteArrayStart(Key);
        for (const FInventorySummaryEntry& E : Entries)
        {
            Writer.WriteObjectStart();
            WriteNullableString(Writer, TEXT("Name"), E.Name);
            Writer.WriteValue(TEXT("ClassName"), E.ClassName);
            Writer.WriteValue(TEXT("Amount"), SafeNumber(E.Amount));
            Writer.WriteValue(TEXT("MaxAmount"), SafeNumber(E.MaxAmount));
            Writer.WriteObjectEnd();
        }
        Writer.WriteArrayEnd();
    }

    struct FPowerInfoSnapshot
    {
        int32 CircuitGroupID = INDEX_NONE;
        int32 CircuitID = INDEX_NONE;
        bool bFuseTriggered = false;
        double PowerConsumed = 0.0;
        double MaxPowerConsumed = 0.0;
        bool bValid = false;
    };

    inline FPowerInfoSnapshot ReadPowerInfo(const UFGPowerInfoComponent* PowerInfo, double FallbackMaxPower = 0.0)
    {
        FPowerInfoSnapshot Snap;
        if (!PowerInfo)
        {
            return Snap;
        }
        Snap.bValid = true;
        if (UFGPowerCircuit* Circuit = PowerInfo->GetPowerCircuit())
        {
            Snap.CircuitID = Circuit->GetCircuitID();
            Snap.CircuitGroupID = Circuit->GetCircuitGroupID();
            Snap.bFuseTriggered = Circuit->IsFuseTriggered();
        }
        Snap.PowerConsumed = SafeNumber(PowerInfo->GetActualConsumption());
        const double TargetMax = PowerInfo->GetMaximumTargetConsumption();
        Snap.MaxPowerConsumed = SafeNumber(FMath::Max(FMath::IsFinite(TargetMax) ? TargetMax : 0.0, FallbackMaxPower));
        return Snap;
    }

    inline void WritePowerInfo(FCompactJsonWriter& Writer, const FPowerInfoSnapshot& Info)
    {
        if (!Info.bValid)
        {
            Writer.WriteNull(TEXT("PowerInfo"));
            return;
        }
        Writer.WriteObjectStart(TEXT("PowerInfo"));
        Writer.WriteValue(TEXT("CircuitGroupID"), Info.CircuitGroupID);
        Writer.WriteValue(TEXT("CircuitID"), Info.CircuitID);
        Writer.WriteValue(TEXT("FuseTriggered"), Info.bFuseTriggered);
        Writer.WriteValue(TEXT("PowerConsumed"), Info.PowerConsumed);
        Writer.WriteValue(TEXT("MaxPowerConsumed"), Info.MaxPowerConsumed);
        Writer.WriteObjectEnd();
    }

    inline void CountOverclockItems(const UFGInventoryComponent* PotentialInv, int32& OutPowerShards, int32& OutSomersloops)
    {
        OutPowerShards = 0;
        OutSomersloops = 0;
        if (!PotentialInv)
        {
            return;
        }
        const int32 Size = PotentialInv->GetSizeLinear();
        for (int32 i = 0; i < Size; ++i)
        {
            FInventoryStack Stack;
            if (PotentialInv->GetStackFromIndex(i, Stack) && Stack.HasItems() && Stack.Item.GetItemClass())
            {
                const FString ClassName = ClassNameOf(Stack.Item.GetItemClass());
                if (ClassName.Contains(TEXT("WAT1")) || ClassName.Contains(TEXT("Somersloop")))
                {
                    OutSomersloops += Stack.NumItems;
                }
                else
                {
                    OutPowerShards += Stack.NumItems;
                }
            }
        }
    }
}
