#pragma once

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

        // Advances this job within the given wall-clock deadline.
        // Returns true when a complete JSON snapshot has been written to OutJson.
        bool Tick(UWorld* World, float DeltaTime, double DeadlineSeconds, FString& OutJson)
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
                if (!BeginCopy(World))
                {
                    CooldownRemaining = RefreshIntervalSeconds;
                    bHasCompletedOnce = true;
                    return false;
                }
                Cursor = 0;
                CopyStartSeconds = FPlatformTime::Seconds();
                SlowestTickMs = 0.0;
                TicksUsed = 0;
                bActive = true;
            }

            const double TickStart = FPlatformTime::Seconds();
            int32 ProcessedThisTick = 0;
            constexpr int32 ClockCheckBatch = 16;

            while (Cursor < Queue.Num())
            {
                UObject* Obj = Queue[Cursor].Get();
                ++Cursor;
                if (IsValid(Obj))
                {
                    ProcessItem(Obj);
                }
                ++ProcessedThisTick;
                if ((ProcessedThisTick % ClockCheckBatch) == 0 && FPlatformTime::Seconds() >= DeadlineSeconds)
                {
                    break;
                }
            }

            const double TickMs = (FPlatformTime::Seconds() - TickStart) * 1000.0;
            SlowestTickMs = FMath::Max(SlowestTickMs, TickMs);
            ++TicksUsed;

            if (Cursor >= Queue.Num())
            {
                OutJson = FinishCopy();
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
        virtual FString FinishCopy() = 0;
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
}
