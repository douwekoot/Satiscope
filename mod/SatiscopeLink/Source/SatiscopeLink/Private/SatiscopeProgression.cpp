#include "SatiscopeProgression.h"

#include "FGGamePhase.h"
#include "FGGamePhaseManager.h"
#include "FGRecipe.h"
#include "FGResearchManager.h"
#include "FGResearchTree.h"
#include "FGResearchTreeNode.h"
#include "FGScannableSubsystem.h"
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

        FString ResearchTreeStatusToString(EResearchTreeStatus Status)
        {
            switch (Status)
            {
            case ERTS_Unlocked: return TEXT("Unlocked");
            case ERTS_StartedResearch: return TEXT("Started");
            case ERTS_FinishedAllResearch: return TEXT("Finished");
            default: return TEXT("Locked");
            }
        }

        bool ReadIntPointStruct(const UScriptStruct* Struct, const void* Data, FIntPoint& OutPoint)
        {
            if (!Struct || !Data)
            {
                return false;
            }
            if (Struct == TBaseStructure<FIntPoint>::Get())
            {
                OutPoint = *static_cast<const FIntPoint*>(Data);
                return true;
            }
            bool bFoundX = false;
            bool bFoundY = false;
            int32 X = 0;
            int32 Y = 0;
            for (TFieldIterator<FIntProperty> It(Struct); It; ++It)
            {
                const FString FieldName = It->GetName();
                if (FieldName == TEXT("X") || FieldName.StartsWith(TEXT("X_")))
                {
                    X = It->GetPropertyValue_InContainer(Data);
                    bFoundX = true;
                }
                else if (FieldName == TEXT("Y") || FieldName.StartsWith(TEXT("Y_")))
                {
                    Y = It->GetPropertyValue_InContainer(Data);
                    bFoundY = true;
                }
            }
            if (bFoundX && bFoundY)
            {
                OutPoint = FIntPoint(X, Y);
                return true;
            }
            return false;
        }

        // UFGResearchTreeNode subclasses in Blueprint store grid coordinates and parent coordinates inside a Blueprint
        // struct property (mNodeDataStruct). Inspect it defensively by field prefix so missing/changed fields are skipped.
        void ExtractResearchNodeLayout(const UFGResearchTreeNode* Node, bool& bOutHasCoords, FIntPoint& OutCoords, TArray<FIntPoint>& OutParents)
        {
            bOutHasCoords = false;
            OutCoords = FIntPoint::ZeroValue;
            OutParents.Reset();
            if (!Node)
            {
                return;
            }
            for (TFieldIterator<FStructProperty> PropIt(Node->GetClass()); PropIt; ++PropIt)
            {
                const FStructProperty* StructProp = *PropIt;
                const UScriptStruct* InnerStruct = StructProp ? StructProp->Struct : nullptr;
                if (!InnerStruct)
                {
                    continue;
                }
                const void* StructData = StructProp->ContainerPtrToValuePtr<void>(Node);
                if (!StructData)
                {
                    continue;
                }
                for (TFieldIterator<FProperty> FieldIt(InnerStruct); FieldIt; ++FieldIt)
                {
                    const FProperty* Field = *FieldIt;
                    const FString Name = Field->GetName();
                    if (!bOutHasCoords && Name.StartsWith(TEXT("Coordinates")))
                    {
                        if (const FStructProperty* CoordsProp = CastField<FStructProperty>(Field))
                        {
                            bOutHasCoords = ReadIntPointStruct(
                                CoordsProp->Struct,
                                CoordsProp->ContainerPtrToValuePtr<void>(StructData),
                                OutCoords);
                        }
                    }
                    else if (OutParents.Num() == 0 && Name.StartsWith(TEXT("Parents")))
                    {
                        if (const FArrayProperty* ParentsArr = CastField<FArrayProperty>(Field))
                        {
                            if (const FStructProperty* ElemProp = CastField<FStructProperty>(ParentsArr->Inner))
                            {
                                FScriptArrayHelper Helper(ParentsArr, ParentsArr->ContainerPtrToValuePtr<void>(StructData));
                                for (int32 i = 0; i < Helper.Num(); ++i)
                                {
                                    FIntPoint ParentPt;
                                    if (ReadIntPointStruct(ElemProp->Struct, Helper.GetRawPtr(i), ParentPt))
                                    {
                                        OutParents.Add(ParentPt);
                                    }
                                }
                            }
                        }
                    }
                }
                if (bOutHasCoords || OutParents.Num() > 0)
                {
                    break;
                }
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

        void WriteMam(FCompactJsonWriter& Writer, UWorld* World)
        {
            Writer.WriteObjectStart(TEXT("Mam"));
            AFGResearchManager* Research = World ? AFGResearchManager::Get(World) : nullptr;
            AFGSchematicManager* Schematics = World ? AFGSchematicManager::Get(World) : nullptr;
            if (!Research)
            {
                Writer.WriteValue(TEXT("Activated"), false);
                Writer.WriteNull(TEXT("Ongoing"));
                Writer.WriteArrayStart(TEXT("CompletedUnclaimed"));
                Writer.WriteArrayEnd();
                Writer.WriteArrayStart(TEXT("HardDrives"));
                Writer.WriteArrayEnd();
                Writer.WriteArrayStart(TEXT("Trees"));
                Writer.WriteArrayEnd();
                Writer.WriteObjectEnd();
                return;
            }

            Writer.WriteValue(TEXT("Activated"), Research->IsActivated());

            const TSubclassOf<UFGSchematic> OngoingSchematic = Research->GetResearchBeingConducted();
            if (OngoingSchematic)
            {
                const float TimeLeft = Research->GetOngoingResearchTimeLeft(OngoingSchematic);
                const TSubclassOf<UFGResearchTree> InitiatingTree = Research->GetInitiatingResearchTree(OngoingSchematic);
                Writer.WriteObjectStart(TEXT("Ongoing"));
                Writer.WriteValue(TEXT("Schematic"), ClassNameOf(OngoingSchematic));
                WriteNullableString(Writer, TEXT("Name"), UFGSchematic::GetSchematicDisplayName(OngoingSchematic).ToString());
                WriteNullableString(Writer, TEXT("Tree"), ClassNameOf(InitiatingTree));
                Writer.WriteValue(TEXT("TimeLeftSeconds"), SafeNumber(FMath::Max(0.0f, TimeLeft)));
                Writer.WriteValue(TEXT("DurationSeconds"), SafeNumber(UFGSchematic::GetTimeToComplete(OngoingSchematic)));
                Writer.WriteObjectEnd();
            }
            else
            {
                Writer.WriteNull(TEXT("Ongoing"));
            }

            TArray<TSubclassOf<UFGSchematic>> CompletedUnclaimed;
            Research->GetAllCompletedResearch(CompletedUnclaimed);
            Writer.WriteArrayStart(TEXT("CompletedUnclaimed"));
            for (const TSubclassOf<UFGSchematic>& S : CompletedUnclaimed)
            {
                if (S)
                {
                    Writer.WriteValue(ClassNameOf(S));
                }
            }
            Writer.WriteArrayEnd();

            // Read unclaimed hard drives purely from the private UPROPERTY array without creating UI objects or mutating state.
            Writer.WriteArrayStart(TEXT("HardDrives"));
            if (const FArrayProperty* DrivesProp = FindFProperty<FArrayProperty>(AFGResearchManager::StaticClass(), TEXT("mUnclaimedHardDriveData")))
            {
                if (const FStructProperty* ElemStruct = CastField<FStructProperty>(DrivesProp->Inner))
                {
                    if (ElemStruct->Struct == FHardDriveData::StaticStruct())
                    {
                        const TArray<FHardDriveData>* Drives = DrivesProp->ContainerPtrToValuePtr<TArray<FHardDriveData>>(Research);
                        if (Drives)
                        {
                            for (const FHardDriveData& Drive : *Drives)
                            {
                                Writer.WriteObjectStart();
                                Writer.WriteValue(TEXT("Id"), Drive.HardDriveID);
                                Writer.WriteValue(TEXT("Choices"), Drive.PendingRewards.Num());
                                Writer.WriteValue(TEXT("RerollsUsed"), Drive.PendingRewardsRerollsExecuted);
                                Writer.WriteArrayStart(TEXT("Rewards"));
                                for (const TSubclassOf<UFGSchematic>& Reward : Drive.PendingRewards)
                                {
                                    if (!Reward)
                                    {
                                        continue;
                                    }
                                    Writer.WriteObjectStart();
                                    Writer.WriteValue(TEXT("ClassName"), ClassNameOf(Reward));
                                    WriteNullableString(Writer, TEXT("Name"), UFGSchematic::GetSchematicDisplayName(Reward).ToString());
                                    Writer.WriteObjectEnd();
                                }
                                Writer.WriteArrayEnd();
                                Writer.WriteObjectEnd();
                            }
                        }
                    }
                }
            }
            Writer.WriteArrayEnd();

            TArray<TSubclassOf<UFGResearchTree>> AllTrees;
            Research->GetAllResearchTrees(AllTrees);
            Writer.WriteArrayStart(TEXT("Trees"));
            for (const TSubclassOf<UFGResearchTree>& Tree : AllTrees)
            {
                if (!Tree)
                {
                    continue;
                }
                const bool bUnlocked = Research->IsResesearchTreeUnlocked(Tree);
                const EResearchTreeStatus Status = UFGResearchTree::GetResearchTreeStatus(Tree, World);
                const FString TreeName = bUnlocked
                    ? UFGResearchTree::GetDisplayName(Tree).ToString()
                    : UFGResearchTree::GetPreUnlockDisplayName(Tree).ToString();

                Writer.WriteObjectStart();
                Writer.WriteValue(TEXT("ClassName"), ClassNameOf(Tree));
                WriteNullableString(Writer, TEXT("Name"), TreeName);
                Writer.WriteValue(TEXT("Unlocked"), bUnlocked);
                Writer.WriteValue(TEXT("Status"), ResearchTreeStatusToString(Status));

                Writer.WriteArrayStart(TEXT("Nodes"));
                const TArray<UFGResearchTreeNode*> Nodes = UFGResearchTree::GetNodes(Tree);
                for (const UFGResearchTreeNode* Node : Nodes)
                {
                    if (!Node)
                    {
                        continue;
                    }
                    const TSubclassOf<UFGSchematic> Schematic = Node->GetNodeSchematic();
                    if (!Schematic)
                    {
                        continue;
                    }

                    FString NodeState;
                    if (Schematics && Schematics->IsSchematicPurchased(Schematic))
                    {
                        NodeState = TEXT("Purchased");
                    }
                    else if (Research->IsResearchBeingConducted(Schematic))
                    {
                        NodeState = TEXT("Researching");
                    }
                    else if (Research->IsResearchComplete(Schematic))
                    {
                        NodeState = TEXT("Completed");
                    }
                    else
                    {
                        NodeState = SchematicStateToString(UFGSchematic::GetSchematicState(Schematic, World));
                    }

                    bool bHasCoords = false;
                    FIntPoint Coords;
                    TArray<FIntPoint> Parents;
                    ExtractResearchNodeLayout(Node, bHasCoords, Coords, Parents);

                    Writer.WriteObjectStart();
                    Writer.WriteValue(TEXT("ClassName"), ClassNameOf(Schematic));
                    WriteNullableString(Writer, TEXT("Name"), UFGSchematic::GetSchematicDisplayName(Schematic).ToString());
                    Writer.WriteValue(TEXT("State"), NodeState);
                    Writer.WriteValue(TEXT("DurationSeconds"), SafeNumber(UFGSchematic::GetTimeToComplete(Schematic)));

                    if (bHasCoords)
                    {
                        Writer.WriteObjectStart(TEXT("Coordinates"));
                        Writer.WriteValue(TEXT("X"), Coords.X);
                        Writer.WriteValue(TEXT("Y"), Coords.Y);
                        Writer.WriteObjectEnd();
                    }
                    else
                    {
                        Writer.WriteNull(TEXT("Coordinates"));
                    }

                    Writer.WriteArrayStart(TEXT("Parents"));
                    for (const FIntPoint& P : Parents)
                    {
                        Writer.WriteObjectStart();
                        Writer.WriteValue(TEXT("X"), P.X);
                        Writer.WriteValue(TEXT("Y"), P.Y);
                        Writer.WriteObjectEnd();
                    }
                    Writer.WriteArrayEnd();

                    Writer.WriteArrayStart(TEXT("Cost"));
                    const TArray<FItemAmount> Costs = UFGSchematic::GetCost(Schematic);
                    for (const FItemAmount& Cost : Costs)
                    {
                        if (!Cost.ItemClass)
                        {
                            continue;
                        }
                        Writer.WriteObjectStart();
                        Writer.WriteValue(TEXT("ClassName"), ClassNameOf(Cost.ItemClass));
                        WriteNullableString(Writer, TEXT("Name"), ItemNameOf(Cost.ItemClass));
                        Writer.WriteValue(TEXT("Amount"), FMath::Max(0, Cost.Amount));
                        Writer.WriteObjectEnd();
                    }
                    Writer.WriteArrayEnd();

                    Writer.WriteObjectEnd();
                }
                Writer.WriteArrayEnd();
                Writer.WriteObjectEnd();
            }
            Writer.WriteArrayEnd();
            Writer.WriteObjectEnd();
        }

        void WriteAlternateRecipes(FCompactJsonWriter& Writer, UWorld* World)
        {
            Writer.WriteArrayStart(TEXT("AlternateRecipes"));
            AFGSchematicManager* Schematics = World ? AFGSchematicManager::Get(World) : nullptr;
            if (Schematics)
            {
                TArray<TSubclassOf<UFGSchematic>> Alts;
                Schematics->GetAllSchematicsOfType(ESchematicType::EST_Alternate, Alts);
                Alts.RemoveAll([](const TSubclassOf<UFGSchematic>& S) { return !S; });
                Alts.Sort([](const TSubclassOf<UFGSchematic>& A, const TSubclassOf<UFGSchematic>& B)
                {
                    const int32 TierA = UFGSchematic::GetTechTier(A);
                    const int32 TierB = UFGSchematic::GetTechTier(B);
                    if (TierA != TierB)
                    {
                        return TierA < TierB;
                    }
                    const FString NameA = UFGSchematic::GetSchematicDisplayName(A).ToString();
                    const FString NameB = UFGSchematic::GetSchematicDisplayName(B).ToString();
                    if (NameA != NameB)
                    {
                        return NameA < NameB;
                    }
                    return ClassNameOf(A) < ClassNameOf(B);
                });

                for (const TSubclassOf<UFGSchematic>& Alt : Alts)
                {
                    const bool bUnlocked = Schematics->IsSchematicPurchased(Alt);
                    const bool bAvailable = !bUnlocked && UFGSchematic::AreSchematicDependenciesMet(Alt, World);
                    Writer.WriteObjectStart();
                    Writer.WriteValue(TEXT("ClassName"), ClassNameOf(Alt));
                    WriteNullableString(Writer, TEXT("Name"), UFGSchematic::GetSchematicDisplayName(Alt).ToString());
                    Writer.WriteValue(TEXT("Tier"), UFGSchematic::GetTechTier(Alt));
                    Writer.WriteValue(TEXT("Unlocked"), bUnlocked);
                    Writer.WriteValue(TEXT("Available"), bAvailable);

                    Writer.WriteArrayStart(TEXT("Recipes"));
                    for (const UFGUnlock* Unlock : UFGSchematic::GetUnlocks(Alt))
                    {
                        if (const UFGUnlockRecipe* RecipeUnlock = Cast<UFGUnlockRecipe>(Unlock))
                        {
                            for (const TSubclassOf<UFGRecipe>& Recipe : RecipeUnlock->GetRecipesToUnlock())
                            {
                                if (!Recipe)
                                {
                                    continue;
                                }
                                Writer.WriteObjectStart();
                                Writer.WriteValue(TEXT("ClassName"), ClassNameOf(Recipe));
                                WriteNullableString(Writer, TEXT("Name"), UFGRecipe::GetRecipeName(Recipe).ToString());
                                Writer.WriteObjectEnd();
                            }
                        }
                    }
                    Writer.WriteArrayEnd();
                    Writer.WriteObjectEnd();
                }
            }
            Writer.WriteArrayEnd();
        }

        void WriteCollectibles(FCompactJsonWriter& Writer, UWorld* World)
        {
            Writer.WriteObjectStart(TEXT("Collectibles"));
            AFGScannableSubsystem* Scannables = World ? AFGScannableSubsystem::Get(World) : nullptr;
            if (!Scannables)
            {
                Writer.WriteArrayStart(TEXT("Pickups"));
                Writer.WriteArrayEnd();
                Writer.WriteObjectStart(TEXT("DropPods"));
                Writer.WriteValue(TEXT("Total"), 0);
                Writer.WriteValue(TEXT("Looted"), 0);
                Writer.WriteValue(TEXT("Remaining"), 0);
                Writer.WriteObjectEnd();
                Writer.WriteObjectEnd();
                return;
            }

            struct FPickupCount
            {
                int32 Total = 0;
                int32 Remaining = 0;
            };
            TMap<FString, FPickupCount> ByClass;
            for (const FWorldScannableData& Pickup : Scannables->GetAvailableItemPickups())
            {
                const FString ClassName = ClassNameOf(Pickup.ActorClass);
                if (ClassName.IsEmpty())
                {
                    continue;
                }
                FPickupCount& Entry = ByClass.FindOrAdd(ClassName);
                Entry.Total++;
                if (Scannables->DoesPickupExist(Pickup.ActorGuid))
                {
                    Entry.Remaining++;
                }
            }

            TArray<FString> ClassNames;
            ByClass.GetKeys(ClassNames);
            ClassNames.Sort();

            Writer.WriteArrayStart(TEXT("Pickups"));
            for (const FString& ClassName : ClassNames)
            {
                const FPickupCount& Entry = ByClass[ClassName];
                Writer.WriteObjectStart();
                Writer.WriteValue(TEXT("ClassName"), ClassName);
                Writer.WriteValue(TEXT("Total"), Entry.Total);
                Writer.WriteValue(TEXT("Remaining"), Entry.Remaining);
                Writer.WriteValue(TEXT("Collected"), Entry.Total - Entry.Remaining);
                Writer.WriteObjectEnd();
            }
            Writer.WriteArrayEnd();

            int32 PodTotal = 0;
            int32 PodLooted = 0;
            for (const FWorldScannableData& Pod : Scannables->GetAvailableDropPods())
            {
                PodTotal++;
                if (Scannables->HasDropPodBeenLooted(Pod.ActorGuid))
                {
                    PodLooted++;
                }
            }
            Writer.WriteObjectStart(TEXT("DropPods"));
            Writer.WriteValue(TEXT("Total"), PodTotal);
            Writer.WriteValue(TEXT("Looted"), PodLooted);
            Writer.WriteValue(TEXT("Remaining"), PodTotal - PodLooted);
            Writer.WriteObjectEnd();

            Writer.WriteObjectEnd();
        }
    }

    bool BuildProgressionSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissing = false;
        if (!World
            || !AFGGamePhaseManager::Get(World)
            || !AFGSchematicManager::Get(World)
            || !AFGResearchManager::Get(World)
            || !AFGScannableSubsystem::Get(World))
        {
            if (!bLoggedMissing)
            {
                bLoggedMissing = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getProgression: one or more progression subsystems are not available yet."));
            }
            return false;
        }
        bLoggedMissing = false;

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteObjectStart();
        WriteSpaceElevator(*Writer, World);
        WriteHub(*Writer, World);
        WriteMam(*Writer, World);
        WriteAlternateRecipes(*Writer, World);
        WriteCollectibles(*Writer, World);
        Writer->WriteObjectEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }
}
