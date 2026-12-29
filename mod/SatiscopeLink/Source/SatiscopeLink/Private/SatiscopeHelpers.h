#pragma once

#include "CoreMinimal.h"
#include "Policies/CondensedJsonPrintPolicy.h"
#include "Resources/FGItemDescriptor.h"
#include "Serialization/JsonWriter.h"

namespace Satiscope
{
    using FCompactJsonWriter = TJsonWriter<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>;

    inline double SafeNumber(double Value)
    {
        return FMath::IsFinite(Value) ? Value : 0.0;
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
}
