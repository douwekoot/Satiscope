#include "SatiscopeProgression.h"

#include "FGGamePhase.h"
#include "FGGamePhaseManager.h"
#include "SatiscopeHelpers.h"

namespace Satiscope
{
    namespace
    {
        void WritePhaseObject(FCompactJsonWriter& Writer, const TCHAR* Key, AFGGamePhaseManager* Manager, UFGGamePhase* Phase)
        {
            if (!Phase)
            {
                Writer.WriteNull(Key);
                return;
            }
            Writer.WriteObjectStart(Key);
            Writer.WriteValue(TEXT("Number"), Manager->GetGamePhaseIndexFromGamePhase(Phase));
            WriteNullableString(Writer, TEXT("Name"), Phase->mDisplayName.ToString());
            Writer.WriteValue(TEXT("LastTier"), Phase->mLastTierOfPhase);
            Writer.WriteObjectEnd();
        }

        void WriteSpaceElevator(FCompactJsonWriter& Writer, UWorld* World)
        {
            Writer.WriteObjectStart(TEXT("SpaceElevator"));
            AFGGamePhaseManager* PhaseManager = World ? AFGGamePhaseManager::Get(World) : nullptr;
            if (!PhaseManager)
            {
                Writer.WriteNull(TEXT("CurrentPhase"));
                Writer.WriteNull(TEXT("TargetPhase"));
                Writer.WriteValue(TEXT("Completed"), false);
                Writer.WriteArrayStart(TEXT("Parts"));
                Writer.WriteArrayEnd();
                Writer.WriteObjectEnd();
                return;
            }

            UFGGamePhase* CurrentPhase = PhaseManager->GetCurrentGamePhase();
            UFGGamePhase* TargetPhase = PhaseManager->GetTargetGamePhase();
            WritePhaseObject(Writer, TEXT("CurrentPhase"), PhaseManager, CurrentPhase);
            WritePhaseObject(Writer, TEXT("TargetPhase"), PhaseManager, TargetPhase);
            Writer.WriteValue(TEXT("Completed"), PhaseManager->GetGameIsCompleted());

            Writer.WriteArrayStart(TEXT("Parts"));
            TArray<FRemainingPhaseCost> RemainingCosts;
            PhaseManager->GetRemainingPhaseCosts(RemainingCosts);
            if (RemainingCosts.Num() > 0)
            {
                for (const FRemainingPhaseCost& Cost : RemainingCosts)
                {
                    if (!Cost.ItemClass)
                    {
                        continue;
                    }
                    const int32 Needed = FMath::Max(0, Cost.TotalCost);
                    const int32 Remaining = FMath::Clamp(Cost.RemainingCost, 0, Needed);
                    const int32 Delivered = Needed - Remaining;

                    Writer.WriteObjectStart();
                    Writer.WriteValue(TEXT("ClassName"), ClassNameOf(Cost.ItemClass));
                    WriteNullableString(Writer, TEXT("Name"), ItemNameOf(Cost.ItemClass));
                    Writer.WriteValue(TEXT("Needed"), Needed);
                    Writer.WriteValue(TEXT("Delivered"), Delivered);
                    Writer.WriteValue(TEXT("Remaining"), Remaining);
                    Writer.WriteObjectEnd();
                }
            }
            else if (TargetPhase)
            {
                const TArray<FItemAmount> TargetCosts = PhaseManager->GetTargetGamePhaseCosts();
                for (const FItemAmount& Cost : TargetCosts)
                {
                    if (!Cost.ItemClass)
                    {
                        continue;
                    }
                    const int32 Needed = FMath::Max(0, Cost.Amount);
                    Writer.WriteObjectStart();
                    Writer.WriteValue(TEXT("ClassName"), ClassNameOf(Cost.ItemClass));
                    WriteNullableString(Writer, TEXT("Name"), ItemNameOf(Cost.ItemClass));
                    Writer.WriteValue(TEXT("Needed"), Needed);
                    Writer.WriteValue(TEXT("Delivered"), Needed);
                    Writer.WriteValue(TEXT("Remaining"), 0);
                    Writer.WriteObjectEnd();
                }
            }
            Writer.WriteArrayEnd();
            Writer.WriteObjectEnd();
        }
    }

    FString BuildProgressionSnapshot(UWorld* World)
    {
        FString Out;
        TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteObjectStart();
        WriteSpaceElevator(*Writer, World);
        Writer->WriteObjectEnd();
        Writer->Close();
        return Out;
    }
}
