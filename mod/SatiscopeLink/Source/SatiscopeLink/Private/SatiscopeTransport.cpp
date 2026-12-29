#include "SatiscopeTransport.h"

#include "Buildables/FGBuildableStorage.h"
#include "Buildables/FGCentralStorageContainer.h"
#include "FGBuildableSubsystem.h"
#include "SatiscopeHelpers.h"

namespace Satiscope
{
    namespace
    {
        struct FStorageRow
        {
            FString ID;
            FString Name;
            FString ClassName;
            FVector Location = FVector::ZeroVector;
            FRotator Rotation = FRotator::ZeroRotator;
            TArray<FInventorySummaryEntry> Inventory;
            int32 Slots = 0;
            int32 SlotsUsed = 0;
        };

        class FStorageInvSlicedJob final : public ISlicedJob
        {
        public:
            FStorageInvSlicedJob()
                : ISlicedJob(TEXT("getStorageInv"), 1.0f)
            {
            }

        protected:
            virtual void ResetWorkBuffers() override
            {
                Rows.Reset();
            }

            virtual bool BeginCopy(UWorld* World) override
            {
                static bool bLoggedMissing = false;
                ResetWorkBuffers();
                Queue.Reset();

                AFGBuildableSubsystem* Buildables = World ? AFGBuildableSubsystem::Get(World) : nullptr;
                if (!Buildables)
                {
                    if (!bLoggedMissing)
                    {
                        bLoggedMissing = true;
                        UE_LOG(LogSatiscope, Warning, TEXT("getStorageInv: AFGBuildableSubsystem not found."));
                    }
                    return false;
                }

                TArray<AFGBuildableStorage*> Storages;
                Buildables->GetTypedBuildable<AFGBuildableStorage>(Storages);
                Queue.Reserve(Storages.Num());
                for (AFGBuildableStorage* Storage : Storages)
                {
                    // Dimensional Depot uploaders inherit from AFGBuildableStorage; keep them in getCentralStorage only.
                    if (IsValid(Storage) && !Storage->IsA<AFGCentralStorageContainer>())
                    {
                        Queue.Add(Storage);
                    }
                }
                Rows.Reserve(Queue.Num());
                return true;
            }

            virtual void ProcessItem(UObject* Obj) override
            {
                AFGBuildableStorage* Storage = Cast<AFGBuildableStorage>(Obj);
                if (!Storage)
                {
                    return;
                }

                FStorageRow Row;
                Row.ID = Storage->GetName();
                Row.ClassName = ClassNameOf(Storage->GetClass());
                Row.Name = Storage->mDisplayName.ToString();
                if (Row.Name.IsEmpty())
                {
                    Row.Name = Row.ClassName;
                }
                Row.Location = Storage->GetActorLocation();
                Row.Rotation = Storage->GetActorRotation();

                if (UFGInventoryComponent* Inv = Storage->GetStorageInventory())
                {
                    CollectInventorySummary(Inv, Row.Inventory, &Row.Slots, &Row.SlotsUsed);
                }

                Rows.Add(MoveTemp(Row));
            }

            virtual FString FinishCopy() override
            {
                FString Out;
                TSharedRef<FCompactJsonWriter> Writer =
                    TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
                Writer->WriteArrayStart();
                for (const FStorageRow& R : Rows)
                {
                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("ID"), R.ID);
                    Writer->WriteValue(TEXT("Name"), R.Name);
                    Writer->WriteValue(TEXT("ClassName"), R.ClassName);
                    WriteLocationFull(*Writer, TEXT("location"), R.Location, R.Rotation);
                    WriteInventorySummary(*Writer, TEXT("Inventory"), R.Inventory);
                    Writer->WriteValue(TEXT("Slots"), R.Slots);
                    Writer->WriteValue(TEXT("SlotsUsed"), R.SlotsUsed);
                    Writer->WriteObjectEnd();
                }
                Writer->WriteArrayEnd();
                Writer->Close();
                ResetWorkBuffers();
                return Out;
            }

        private:
            TArray<FStorageRow> Rows;
        };
    }

    TUniquePtr<ISlicedJob> CreateStorageInvJob()
    {
        return MakeUnique<FStorageInvSlicedJob>();
    }
}
