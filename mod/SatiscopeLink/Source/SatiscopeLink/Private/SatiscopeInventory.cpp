#include "SatiscopeInventory.h"

#include "Buildables/FGCentralStorageContainer.h"
#include "FGCentralStorageSubsystem.h"
#include "FGInventoryComponent.h"
#include "FGRecipe.h"
#include "FGSchematic.h"
#include "FGSchematicManager.h"
#include "SatiscopeHelpers.h"
#include "Unlocks/FGCentralStorageUnlock.h"
#include "Unlocks/FGUnlock.h"
#include "Unlocks/FGUnlockRecipe.h"

namespace Satiscope
{
    namespace
    {
        bool IsCentralStorageResearched(UWorld* World, const AFGCentralStorageSubsystem* CentralStorage)
        {
            if (CentralStorage && CentralStorage->IsCentralStorageBuilt())
            {
                return true;
            }
            AFGSchematicManager* Schematics = World ? AFGSchematicManager::Get(World) : nullptr;
            if (!Schematics)
            {
                return false;
            }
            TArray<TSubclassOf<UFGSchematic>> Purchased;
            Schematics->GetAllPurchasedSchematics(Purchased);
            for (const TSubclassOf<UFGSchematic>& Schematic : Purchased)
            {
                if (!Schematic)
                {
                    continue;
                }
                for (const UFGUnlock* Unlock : UFGSchematic::GetUnlocks(Schematic))
                {
                    if (!Unlock)
                    {
                        continue;
                    }
                    if (Cast<UFGUnlockCentralStorageItemLimit>(Unlock)
                        || Cast<UFGUnlockCentralStorageUploadSpeed>(Unlock)
                        || Cast<UFGUnlockCentralStorageUploadSlots>(Unlock))
                    {
                        return true;
                    }
                    if (const UFGUnlockRecipe* RecipeUnlock = Cast<UFGUnlockRecipe>(Unlock))
                    {
                        for (const TSubclassOf<UFGRecipe>& Recipe : RecipeUnlock->GetRecipesToUnlock())
                        {
                            if (Recipe && ClassNameOf(Recipe).Contains(TEXT("CentralStorage")))
                            {
                                return true;
                            }
                        }
                    }
                }
            }
            return false;
        }
    }

    FString BuildCentralStorageSnapshot(UWorld* World)
    {
        FString Out;
        TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteObjectStart();

        AFGCentralStorageSubsystem* Central = World ? AFGCentralStorageSubsystem::Get(World) : nullptr;
        if (!Central)
        {
            Writer->WriteValue(TEXT("Researched"), false);
            Writer->WriteValue(TEXT("Built"), false);
            Writer->WriteValue(TEXT("StackLimit"), 0);
            Writer->WriteValue(TEXT("TimeToUploadSeconds"), 0.0);
            Writer->WriteArrayStart(TEXT("Items"));
            Writer->WriteArrayEnd();
            Writer->WriteObjectEnd();
            Writer->Close();
            return Out;
        }

        const bool bBuilt = Central->IsCentralStorageBuilt();
        const bool bResearched = IsCentralStorageResearched(World, Central);
        const int32 StackLimit = Central->GetCentralStorageItemStackLimit();
        const float TimeToUpload = Central->GetCentralStorageTimeToUpload();
        const double RatePerUploaderPerMin = (FMath::IsFinite(TimeToUpload) && TimeToUpload > 0.0f)
            ? (60.0 / static_cast<double>(TimeToUpload))
            : 0.0;

        Writer->WriteValue(TEXT("Researched"), bResearched);
        Writer->WriteValue(TEXT("Built"), bBuilt);
        Writer->WriteValue(TEXT("StackLimit"), StackLimit);
        Writer->WriteValue(TEXT("TimeToUploadSeconds"), SafeNumber(TimeToUpload));

        // Sum active upload rates per item class across all built uploaders.
        TMap<TSubclassOf<UFGItemDescriptor>, double> UploadRates;
        for (AFGCentralStorageContainer* Container : Central->GetCentralStorageContainers())
        {
            if (!Container || !Container->IsUploadingToCentralStorage())
            {
                continue;
            }
            UFGInventoryComponent* Inv = Container->GetStorageInventory();
            if (!Inv)
            {
                continue;
            }
            const int32 Size = Inv->GetSizeLinear();
            for (int32 Idx = 0; Idx < Size; ++Idx)
            {
                FInventoryStack Stack;
                if (Inv->GetStackFromIndex(Idx, Stack) && Stack.HasItems())
                {
                    if (TSubclassOf<UFGItemDescriptor> ItemClass = Stack.Item.GetItemClass())
                    {
                        UploadRates.FindOrAdd(ItemClass) += RatePerUploaderPerMin;
                        break;
                    }
                }
            }
        }

        TMap<TSubclassOf<UFGItemDescriptor>, int32> AmountsByClass;
        TArray<FItemAmount> StoredItems;
        Central->GetAllItemsFromCentralStorage(StoredItems);
        for (const FItemAmount& Entry : StoredItems)
        {
            if (Entry.ItemClass)
            {
                AmountsByClass.FindOrAdd(Entry.ItemClass) += FMath::Max(0, Entry.Amount);
            }
        }
        for (const TPair<TSubclassOf<UFGItemDescriptor>, double>& Uploading : UploadRates)
        {
            if (Uploading.Key && !AmountsByClass.Contains(Uploading.Key))
            {
                AmountsByClass.Add(Uploading.Key, 0);
            }
        }

        TArray<TSubclassOf<UFGItemDescriptor>> ItemClasses;
        AmountsByClass.GetKeys(ItemClasses);
        ItemClasses.Sort([](const TSubclassOf<UFGItemDescriptor>& A, const TSubclassOf<UFGItemDescriptor>& B)
        {
            const FString NameA = ItemNameOf(A);
            const FString NameB = ItemNameOf(B);
            if (NameA != NameB)
            {
                return NameA < NameB;
            }
            return ClassNameOf(A) < ClassNameOf(B);
        });

        Writer->WriteArrayStart(TEXT("Items"));
        for (const TSubclassOf<UFGItemDescriptor>& ItemClass : ItemClasses)
        {
            const int32 RawAmount = AmountsByClass.FindRef(ItemClass);
            const int32 RawLimit = Central->GetCentralStorageItemLimit(ItemClass);
            const double UploadRate = SafeNumber(UploadRates.FindRef(ItemClass));

            Writer->WriteObjectStart();
            Writer->WriteValue(TEXT("ClassName"), ClassNameOf(ItemClass));
            WriteNullableString(*Writer, TEXT("Name"), ItemNameOf(ItemClass));
            Writer->WriteValue(TEXT("Amount"), ConvertInventoryAmount(ItemClass, RawAmount));
            Writer->WriteValue(TEXT("Limit"), ConvertInventoryAmount(ItemClass, RawLimit));
            Writer->WriteValue(TEXT("UploadRate"), UploadRate);
            Writer->WriteObjectEnd();
        }
        Writer->WriteArrayEnd();

        Writer->WriteObjectEnd();
        Writer->Close();
        return Out;
    }
}
