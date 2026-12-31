#include "SatiscopeInventory.h"

#include "Buildables/FGCentralStorageContainer.h"
#include "EngineUtils.h"
#include "Equipment/FGEquipment.h"
#include "FGCentralStorageSubsystem.h"
#include "FGCharacterPlayer.h"
#include "FGHealthComponent.h"
#include "FGInventoryComponent.h"
#include "FGInventoryComponentEquipment.h"
#include "FGPlayerState.h"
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

    bool BuildCentralStorageSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissing = false;
        AFGCentralStorageSubsystem* Central = World ? AFGCentralStorageSubsystem::Get(World) : nullptr;
        if (!Central)
        {
            if (!bLoggedMissing)
            {
                bLoggedMissing = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getCentralStorage: AFGCentralStorageSubsystem not available yet."));
            }
            return false;
        }
        bLoggedMissing = false;

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteObjectStart();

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
        OutJson = MoveTemp(Out);
        return true;
    }

    namespace
    {
        TSubclassOf<UFGItemDescriptor> ResolveEquippedItem(const AFGCharacterPlayer* Player, EEquipmentSlot Slot)
        {
            if (!Player)
            {
                return nullptr;
            }
            const FInventoryItem ActiveItem = Player->GetActiveEquipmentItem(Slot);
            if (ActiveItem.IsValid())
            {
                return ActiveItem.GetItemClass();
            }
            if (UFGInventoryComponentEquipment* EquipInv = Player->GetEquipmentSlot(Slot))
            {
                const int32 ActiveIdx = EquipInv->GetActiveIndex();
                if (ActiveIdx >= 0 && ActiveIdx < EquipInv->GetSizeLinear())
                {
                    FInventoryStack Stack;
                    if (EquipInv->GetStackFromIndex(ActiveIdx, Stack) && Stack.HasItems())
                    {
                        return Stack.Item.GetItemClass();
                    }
                }
                const int32 Size = EquipInv->GetSizeLinear();
                for (int32 i = 0; i < Size; ++i)
                {
                    FInventoryStack Stack;
                    if (EquipInv->GetStackFromIndex(i, Stack) && Stack.HasItems())
                    {
                        return Stack.Item.GetItemClass();
                    }
                }
            }
            return nullptr;
        }

        void WriteEquipmentEntry(FCompactJsonWriter& Writer, const TCHAR* Key, const AFGCharacterPlayer* Player, EEquipmentSlot Slot)
        {
            const TSubclassOf<UFGItemDescriptor> ItemClass = ResolveEquippedItem(Player, Slot);
            if (!ItemClass)
            {
                Writer.WriteNull(Key);
                return;
            }
            Writer.WriteObjectStart(Key);
            Writer.WriteValue(TEXT("ClassName"), ClassNameOf(ItemClass));
            WriteNullableString(Writer, TEXT("Name"), ItemNameOf(ItemClass));
            Writer.WriteObjectEnd();
        }
    }

    bool BuildPlayerSnapshot(UWorld* World, FString& OutJson)
    {
        if (!World)
        {
            return false;
        }
        FString Out;
        TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();

        for (TActorIterator<AFGCharacterPlayer> It(World); It; ++It)
            {
                AFGCharacterPlayer* Player = *It;
                if (!IsValid(Player))
                {
                    continue;
                }

                const AFGPlayerState* PlayerState = Player->GetControllingPlayerState();
                if (!PlayerState)
                {
                    PlayerState = Cast<AFGPlayerState>(Player->GetPlayerState());
                }

                FString PlayerName;
                if (PlayerState)
                {
                    PlayerName = PlayerState->GetUserName();
                    if (PlayerName.IsEmpty())
                    {
                        PlayerName = PlayerState->GetPlayerName();
                    }
                }
                // A player who is not connected has no state; the character keeps the name it had.
                if (PlayerName.IsEmpty())
                {
                    PlayerName = Player->GetCachedPlayerName();
                }
                if (PlayerName.IsEmpty())
                {
                    PlayerName = Player->GetName();
                }

                const FVector Loc = Player->GetActorLocation();
                const FRotator Rot = Player->GetActorRotation();
                // While driving, the controller sits on the vehicle and not on this character.
                const bool bOnline = Player->GetController() != nullptr
                    || (Player->IsDrivingVehicle() && Player->GetControllingPlayerState() != nullptr);
                const UFGHealthComponent* Health = Player->GetHealthComponent();
                const double PlayerHP = Health ? SafeNumber(Health->GetCurrentHealth()) : 0.0;
                const bool bDead = !Player->IsAliveAndWell() || (Health && Health->GetCurrentHealth() <= 0.0f);
                // Unreal velocity is cm/s; multiply by 0.036 to convert to km/h.
                const double SpeedKmh = SafeNumber(Player->GetVelocity().Size() * 0.036);

                Writer->WriteObjectStart();
                Writer->WriteValue(TEXT("ID"), Player->GetName());
                Writer->WriteValue(TEXT("Name"), PlayerName);
                Writer->WriteValue(TEXT("ClassName"), ClassNameOf(Player->GetClass()));

                Writer->WriteObjectStart(TEXT("location"));
                Writer->WriteValue(TEXT("x"), SafeNumber(Loc.X));
                Writer->WriteValue(TEXT("y"), SafeNumber(Loc.Y));
                Writer->WriteValue(TEXT("z"), SafeNumber(Loc.Z));
                // A compass heading, as FRM gives it: 0 is north, where Unreal yaw 0 is east.
                Writer->WriteValue(TEXT("rotation"), SafeNumber(FMath::Fmod(Rot.Yaw + 450.0, 360.0)));
                Writer->WriteValue(TEXT("pitch"), SafeNumber(Rot.Pitch));
                Writer->WriteObjectEnd();

                Writer->WriteValue(TEXT("Speed"), SpeedKmh);
                Writer->WriteValue(TEXT("Online"), bOnline);
                Writer->WriteValue(TEXT("PlayerHP"), PlayerHP);
                Writer->WriteValue(TEXT("Dead"), bDead);

                UFGInventoryComponent* Inv = Player->GetInventory();
                const int32 TotalSlots = Inv ? Inv->GetSizeLinear() : 0;
                int32 UsedSlots = 0;

                // Keep summed Inventory for existing FRM contract compatibility, and emit ordered Slots (including empty ones).
                TMap<TSubclassOf<UFGItemDescriptor>, int32> Summed;
                Writer->WriteArrayStart(TEXT("Slots"));
                for (int32 Idx = 0; Idx < TotalSlots; ++Idx)
                {
                    FInventoryStack Stack;
                    const bool bHasItems = Inv && Inv->GetStackFromIndex(Idx, Stack) && Stack.HasItems() && Stack.Item.GetItemClass();
                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("Index"), Idx);
                    if (bHasItems)
                    {
                        UsedSlots++;
                        const TSubclassOf<UFGItemDescriptor> ItemClass = Stack.Item.GetItemClass();
                        Summed.FindOrAdd(ItemClass) += Stack.NumItems;
                        Writer->WriteValue(TEXT("ClassName"), ClassNameOf(ItemClass));
                        WriteNullableString(*Writer, TEXT("Name"), ItemNameOf(ItemClass));
                        Writer->WriteValue(TEXT("Amount"), ConvertInventoryAmount(ItemClass, Stack.NumItems));
                        Writer->WriteValue(TEXT("MaxAmount"), SafeNumber(UFGItemDescriptor::GetStackSizeConverted(ItemClass)));
                    }
                    else
                    {
                        Writer->WriteNull(TEXT("ClassName"));
                        Writer->WriteNull(TEXT("Name"));
                        Writer->WriteValue(TEXT("Amount"), 0);
                        Writer->WriteValue(TEXT("MaxAmount"), 0);
                    }
                    Writer->WriteObjectEnd();
                }
                Writer->WriteArrayEnd();

                Writer->WriteValue(TEXT("SlotsTotal"), TotalSlots);
                Writer->WriteValue(TEXT("SlotsUsed"), UsedSlots);

                Writer->WriteArrayStart(TEXT("Inventory"));
                for (const TPair<TSubclassOf<UFGItemDescriptor>, int32>& Pair : Summed)
                {
                    Writer->WriteObjectStart();
                    WriteNullableString(*Writer, TEXT("Name"), ItemNameOf(Pair.Key));
                    Writer->WriteValue(TEXT("ClassName"), ClassNameOf(Pair.Key));
                    Writer->WriteValue(TEXT("Amount"), ConvertInventoryAmount(Pair.Key, Pair.Value));
                    Writer->WriteValue(TEXT("MaxAmount"), SafeNumber(UFGItemDescriptor::GetStackSizeConverted(Pair.Key)));
                    Writer->WriteObjectEnd();
                }
                Writer->WriteArrayEnd();

                Writer->WriteObjectStart(TEXT("Equipment"));
                WriteEquipmentEntry(*Writer, TEXT("Hands"), Player, EEquipmentSlot::ES_ARMS);
                WriteEquipmentEntry(*Writer, TEXT("Body"), Player, EEquipmentSlot::ES_BODY);
                WriteEquipmentEntry(*Writer, TEXT("Back"), Player, EEquipmentSlot::ES_BACK);
                WriteEquipmentEntry(*Writer, TEXT("Head"), Player, EEquipmentSlot::ES_HEAD);
                WriteEquipmentEntry(*Writer, TEXT("Legs"), Player, EEquipmentSlot::ES_LEGS);
                Writer->WriteObjectEnd();

                Writer->WriteObjectEnd();
        }

        Writer->WriteArrayEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }
}
