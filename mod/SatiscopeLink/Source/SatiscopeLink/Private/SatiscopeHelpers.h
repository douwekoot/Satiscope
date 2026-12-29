#pragma once

#include "CoreMinimal.h"
#include "Policies/CondensedJsonPrintPolicy.h"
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
}
