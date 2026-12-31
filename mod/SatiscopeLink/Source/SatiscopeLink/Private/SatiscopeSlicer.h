#pragma once

#include "Containers/Utf8String.h"
#include "CoreMinimal.h"
#include "HAL/PlatformTime.h"
#include "SatiscopeHelpers.h"

class UWorld;

namespace Satiscope
{
    // Shared per-tick budget across all sliced snapshot jobs (1 ms).
    constexpr double SliceTimeBudgetSeconds = 0.001;

    // Base interface for a time-budgeted sliced snapshot builder.
    // Holds TWeakObjectPtr between slices and only publishes when a full copy is finished.
    class ISlicedJob
    {
    public:
        explicit ISlicedJob(FString InEndpointName, float InRefreshIntervalSeconds)
            : EndpointName(MoveTemp(InEndpointName))
            , RefreshIntervalSeconds(InRefreshIntervalSeconds)
        {
        }

        virtual ~ISlicedJob() = default;

        const FString& GetEndpointName() const { return EndpointName; }
        bool IsActive() const { return bActive; }

        // Advances this job within the given wall-clock deadline.
        // Returns true when a complete JSON snapshot has been written to OutJson.
        bool Tick(UWorld* World, float DeltaTime, double DeadlineSeconds, FUtf8String& OutJson)
        {
            if (!World)
            {
                return false;
            }

            if (!bActive)
            {
                if (bHasCompletedOnce)
                {
                    CooldownRemaining -= DeltaTime;
                    if (CooldownRemaining > 0.0f)
                    {
                        return false;
                    }
                }
                if (FPlatformTime::Seconds() >= DeadlineSeconds)
                {
                    return false;
                }
                CopyStartSeconds = FPlatformTime::Seconds();
                if (!BeginCopy(World))
                {
                    CooldownRemaining = RefreshIntervalSeconds;
                    bHasCompletedOnce = true;
                    return false;
                }
                Cursor = 0;
                SlowestTickMs = (FPlatformTime::Seconds() - CopyStartSeconds) * 1000.0;
                TicksUsed = 0;
                bActive = true;
            }

            const double TickStart = FPlatformTime::Seconds();
            while (Cursor < Queue.Num())
            {
                UObject* Obj = Queue[Cursor].Get();
                ++Cursor;
                if (IsValid(Obj))
                {
                    ProcessItem(Obj);
                }
                // One machine with its JSON can take tens of microseconds, reading the clock almost nothing.
                if (FPlatformTime::Seconds() >= DeadlineSeconds)
                {
                    break;
                }
            }

            const bool bDone = Cursor >= Queue.Num();
            if (bDone)
            {
                OutJson = FinishCopy();
            }
            SlowestTickMs = FMath::Max(SlowestTickMs, (FPlatformTime::Seconds() - TickStart) * 1000.0);
            ++TicksUsed;

            if (bDone)
            {
                const double TotalMs = (FPlatformTime::Seconds() - CopyStartSeconds) * 1000.0;
                UE_LOG(LogSatiscope, Verbose,
                    TEXT("%s sliced copy finished: %d item(s) in %.2f ms across %d tick(s), slowest tick %.2f ms."),
                    *EndpointName, Queue.Num(), TotalMs, TicksUsed, SlowestTickMs);

                Queue.Reset();
                Cursor = 0;
                bActive = false;
                bHasCompletedOnce = true;
                CooldownRemaining = RefreshIntervalSeconds;
                return true;
            }
            return false;
        }

        void ResetState()
        {
            Queue.Reset();
            Cursor = 0;
            bActive = false;
            bHasCompletedOnce = false;
            CooldownRemaining = 0.0f;
            ResetWorkBuffers();
        }

    protected:
        // Return false if required game subsystems or reflected fields are missing (nothing is published -> HTTP 503).
        virtual bool BeginCopy(UWorld* World) = 0;
        virtual void ProcessItem(UObject* Item) = 0;
        virtual FUtf8String FinishCopy() = 0;
        virtual void ResetWorkBuffers() {}

        TArray<TWeakObjectPtr<UObject>> Queue;

    private:
        FString EndpointName;
        float RefreshIntervalSeconds = 1.0f;
        float CooldownRemaining = 0.0f;
        int32 Cursor = 0;
        double CopyStartSeconds = 0.0;
        double SlowestTickMs = 0.0;
        int32 TicksUsed = 0;
        bool bActive = false;
        bool bHasCompletedOnce = false;
    };

    // The rows of one JSON array, written one at a time so that a large world's text is spread over many ticks.
    class FJsonRows
    {
    public:
        template <typename TRow>
        void Add(const TRow& Row, void (*Write)(FCompactJsonWriter*, const TRow&))
        {
            FString RowJson;
            TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&RowJson);
            Write(&Writer.Get(), Row);
            Writer->Close();
            Text.Append(Text.IsEmpty() ? UTF8TEXT("[") : UTF8TEXT(","));
            Text.Append(FUtf8String(RowJson));
        }

        // Closes the array, hands it over and starts empty again.
        FUtf8String Take()
        {
            Text.Append(Text.IsEmpty() ? UTF8TEXT("[]") : UTF8TEXT("]"));
            FUtf8String Out = MoveTemp(Text);
            Text.Empty();
            LastLen = Out.Len();
            return Out;
        }

        // Makes room for the size of last time, so the text is not moved again and again while it grows.
        void Reset()
        {
            Text.Reset(LastLen + LastLen / 16);
        }

    private:
        FUtf8String Text;
        int32 LastLen = 0;
    };

    // A sliced job whose whole answer is one array: ProcessItem calls AddRow for each entry.
    class FArraySlicedJob : public ISlicedJob
    {
    public:
        using ISlicedJob::ISlicedJob;

    protected:
        template <typename TRow>
        void AddRow(const TRow& Row, void (*Write)(FCompactJsonWriter*, const TRow&))
        {
            JsonRows.Add(Row, Write);
        }

        virtual void ResetWorkBuffers() override
        {
            JsonRows.Reset();
        }

        virtual FUtf8String FinishCopy() override
        {
            return JsonRows.Take();
        }

    private:
        FJsonRows JsonRows;
    };
}
