#include "SatiscopeProgression.h"

#include "FGGamePhase.h"
#include "FGGamePhaseManager.h"
#include "FGRecipe.h"
#include "FGSchematic.h"
#include "FGSchematicManager.h"
#include "SatiscopeHelpers.h"
#include "Unlocks/FGUnlock.h"
#include "Unlocks/FGUnlockArmEquipmentSlot.h"
#include "Unlocks/FGUnlockInfoOnly.h"
#include "Unlocks/FGUnlockInventorySlot.h"
#include "Unlocks/FGUnlockRecipe.h"
#include "UObject/UnrealType.h"

namespace Satiscope
{
    namespace
    {
        FString SchematicStateToString(ESchematicState State)
        {
            switch (State)
            {
            case ESchematicState::ESS_Purchased: return TEXT("Purchased");
            case ESchematicState::ESS_Available: return TEXT("Available");
            case ESchematicState::ESS_Hidden: return TEXT("Hidden");
            default: return TEXT("Locked");
            }
        }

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

        void WriteSchematicRewards(FCompactJsonWriter& Writer, TSubclassOf<UFGSchematic> Schematic)
        {
            Writer.WriteArrayStart(TEXT("Rewards"));
            const TArray<UFGUnlock*> Unlocks = UFGSchematic::GetUnlocks(Schematic);
            for (const UFGUnlock* Unlock : Unlocks)
            {
                if (!Unlock)
                {
                    continue;
                }
                if (const UFGUnlockRecipe* RecipeUnlock = Cast<UFGUnlockRecipe>(Unlock))
                {
                    for (const TSubclassOf<UFGRecipe>& Recipe : RecipeUnlock->GetRecipesToUnlock())
                    {
                        if (!Recipe)
                        {
                            continue;
                        }
                        Writer.WriteObjectStart();
                        Writer.WriteValue(TEXT("Type"), TEXT("Recipe"));
                        Writer.WriteValue(TEXT("ClassName"), ClassNameOf(Recipe));
                        WriteNullableString(Writer, TEXT("Name"), UFGRecipe::GetRecipeName(Recipe).ToString());
                        Writer.WriteObjectEnd();
                    }
                }
                else if (const UFGUnlockInventorySlot* SlotUnlock = Cast<UFGUnlockInventorySlot>(Unlock))
                {
                    Writer.WriteObjectStart();
                    Writer.WriteValue(TEXT("Type"), TEXT("InventorySlots"));
                    Writer.WriteValue(TEXT("Amount"), SlotUnlock->GetNumInventorySlotsToUnlock());
                    Writer.WriteObjectEnd();
                }
                else if (const UFGUnlockArmEquipmentSlot* ArmUnlock = Cast<UFGUnlockArmEquipmentSlot>(Unlock))
                {
                    Writer.WriteObjectStart();
                    Writer.WriteValue(TEXT("Type"), TEXT("HandSlots"));
                    Writer.WriteValue(TEXT("Amount"), ArmUnlock->GetNumArmEquipmentSlotsToUnlock());
                    Writer.WriteObjectEnd();
                }
                else
                {
                    Writer.WriteObjectStart();
                    Writer.WriteValue(TEXT("Type"), ClassNameOf(Unlock->GetClass()));
                    if (const FTextProperty* NameProp = FindFProperty<FTextProperty>(Unlock->GetClass(), TEXT("mUnlockName")))
                    {
                        const FText* NameVal = NameProp->ContainerPtrToValuePtr<FText>(Unlock);
                        if (NameVal && !NameVal->IsEmpty())
                        {
                            Writer.WriteValue(TEXT("Name"), NameVal->ToString());
                        }
                    }
                    Writer.WriteObjectEnd();
                }
            }
            Writer.WriteArrayEnd();
        }

        void WriteHub(FCompactJsonWriter& Writer, UWorld* World)
        {
            Writer.WriteObjectStart(TEXT("Hub"));
            AFGSchematicManager* Schematics = World ? AFGSchematicManager::Get(World) : nullptr;
            if (!Schematics)
            {
                Writer.WriteValue(TEXT("HighestTier"), 0);
                Writer.WriteNull(TEXT("ActiveMilestone"));
                Writer.WriteValue(TEXT("ShipAtHub"), true);
                Writer.WriteValue(TEXT("ShipReturnSeconds"), 0.0);
                Writer.WriteArrayStart(TEXT("Milestones"));
                Writer.WriteArrayEnd();
                Writer.WriteObjectEnd();
                return;
            }

            const int32 HighestTier = Schematics->GetHighestAvailableTechTier();
            const TSubclassOf<UFGSchematic> ActiveSchematic = Schematics->GetActiveSchematic();
            Writer.WriteValue(TEXT("HighestTier"), HighestTier);
            WriteNullableString(Writer, TEXT("ActiveMilestone"), ClassNameOf(ActiveSchematic));
            Writer.WriteValue(TEXT("ShipAtHub"), Schematics->IsShipAtTradingPost());
            Writer.WriteValue(TEXT("ShipReturnSeconds"), SafeNumber(Schematics->GetTimeUntilShipReturn()));

            TArray<TSubclassOf<UFGSchematic>> AllHub;
            TArray<TSubclassOf<UFGSchematic>> TutorialSchematics;
            TArray<TSubclassOf<UFGSchematic>> MilestoneSchematics;
            Schematics->GetAllSchematicsOfType(ESchematicType::EST_Tutorial, TutorialSchematics);
            Schematics->GetAllSchematicsOfType(ESchematicType::EST_Milestone, MilestoneSchematics);
            AllHub.Append(TutorialSchematics);
            AllHub.Append(MilestoneSchematics);

            AllHub.RemoveAll([HighestTier](const TSubclassOf<UFGSchematic>& S)
            {
                return !S || UFGSchematic::GetTechTier(S) > HighestTier;
            });

            AllHub.Sort([](const TSubclassOf<UFGSchematic>& A, const TSubclassOf<UFGSchematic>& B)
            {
                const int32 TierA = UFGSchematic::GetTechTier(A);
                const int32 TierB = UFGSchematic::GetTechTier(B);
                if (TierA != TierB)
                {
                    return TierA < TierB;
                }
                const float PrioA = UFGSchematic::GetMenuPriority(A);
                const float PrioB = UFGSchematic::GetMenuPriority(B);
                if (!FMath::IsNearlyEqual(PrioA, PrioB))
                {
                    return PrioA < PrioB;
                }
                return ClassNameOf(A) < ClassNameOf(B);
            });

            Writer.WriteArrayStart(TEXT("Milestones"));
            for (const TSubclassOf<UFGSchematic>& Schematic : AllHub)
            {
                const bool bPurchased = Schematics->IsSchematicPurchased(Schematic);
                const FString State = bPurchased
                    ? TEXT("Purchased")
                    : SchematicStateToString(UFGSchematic::GetSchematicState(Schematic, World));
                const TArray<FItemAmount> BaseCost = UFGSchematic::GetCost(Schematic);
                const TArray<FItemAmount> PaidOffCost = Schematics->GetPaidOffCostFor(Schematic);
                const TArray<FItemAmount> RemainingCost = Schematics->GetRemainingCostFor(Schematic);

                Writer.WriteObjectStart();
                Writer.WriteValue(TEXT("ClassName"), ClassNameOf(Schematic));
                WriteNullableString(Writer, TEXT("Name"), UFGSchematic::GetSchematicDisplayName(Schematic).ToString());
                Writer.WriteValue(TEXT("Tier"), UFGSchematic::GetTechTier(Schematic));
                Writer.WriteValue(TEXT("State"), State);
                Writer.WriteValue(TEXT("IsActive"), Schematic == ActiveSchematic);

                Writer.WriteArrayStart(TEXT("Cost"));
                for (const FItemAmount& CostItem : BaseCost)
                {
                    if (!CostItem.ItemClass)
                    {
                        continue;
                    }
                    const int32 Needed = FMath::Max(0, CostItem.Amount);
                    const int32 PaidOff = bPurchased
                        ? Needed
                        : FMath::Clamp(FItemAmount::GetAmountFromItemAmounts(PaidOffCost, CostItem.ItemClass), 0, Needed);
                    const int32 Remaining = bPurchased
                        ? 0
                        : FMath::Clamp(FItemAmount::GetAmountFromItemAmounts(RemainingCost, CostItem.ItemClass), 0, Needed);

                    Writer.WriteObjectStart();
                    Writer.WriteValue(TEXT("ClassName"), ClassNameOf(CostItem.ItemClass));
                    WriteNullableString(Writer, TEXT("Name"), ItemNameOf(CostItem.ItemClass));
                    Writer.WriteValue(TEXT("Needed"), Needed);
                    Writer.WriteValue(TEXT("PaidOff"), PaidOff);
                    Writer.WriteValue(TEXT("Remaining"), Remaining);
                    Writer.WriteObjectEnd();
                }
                Writer.WriteArrayEnd();

                WriteSchematicRewards(Writer, Schematic);
                Writer.WriteObjectEnd();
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
        WriteHub(*Writer, World);
        Writer->WriteObjectEnd();
        Writer->Close();
        return Out;
    }
}
