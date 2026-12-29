#include "SatiscopeMachines.h"

#include "Buildables/FGBuildableManufacturer.h"
#include "FGBuildableSubsystem.h"
#include "FGRecipe.h"
#include "SatiscopeHelpers.h"

namespace Satiscope
{
    namespace
    {
        struct FRateEntry
        {
            FString Name;
            FString ClassName;
            double Amount = 0.0;
            double MaxAmount = 0.0;
            double CurrentRate = 0.0;
            double MaxRate = 0.0;
            double Percent = 0.0;
        };

        struct FFactoryRow
        {
            FString ID;
            FString Name;
            FString ClassName;
            FVector Location = FVector::ZeroVector;
            FRotator Rotation = FRotator::ZeroRotator;
            FString Recipe;
            FString RecipeClassName;
            TArray<FRateEntry> Production;
            TArray<FRateEntry> Ingredients;
            TArray<FInventorySummaryEntry> InputInventory;
            TArray<FInventorySummaryEntry> OutputInventory;
            double Productivity = 0.0;
            double ManuSpeed = 100.0;
            int32 Somersloops = 0;
            int32 PowerShards = 0;
            bool bIsConfigured = false;
            bool bIsProducing = false;
            bool bIsPaused = false;
            FPowerInfoSnapshot PowerInfo;
        };

        class FFactorySlicedJob final : public ISlicedJob
        {
        public:
            FFactorySlicedJob()
                : ISlicedJob(TEXT("getFactory"), 1.0f)
            {
            }

        protected:
            virtual void ResetWorkBuffers() override
            {
                Rows.Reset();
                CachedWorld.Reset();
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
                        UE_LOG(LogSatiscope, Warning, TEXT("getFactory: AFGBuildableSubsystem not available yet."));
                    }
                    return false;
                }
                bLoggedMissing = false;
                CachedWorld = World;

                TArray<AFGBuildableManufacturer*> Manufacturers;
                Buildables->GetTypedBuildable<AFGBuildableManufacturer>(Manufacturers);
                Queue.Reserve(Manufacturers.Num());
                Rows.Reserve(Manufacturers.Num());
                for (AFGBuildableManufacturer* M : Manufacturers)
                {
                    if (IsValid(M))
                    {
                        Queue.Add(M);
                    }
                }
                return true;
            }

            virtual void ProcessItem(UObject* Item) override
            {
                const AFGBuildableManufacturer* M = Cast<AFGBuildableManufacturer>(Item);
                if (!IsValid(M))
                {
                    return;
                }

                FFactoryRow Row;
                Row.ID = M->GetName();
                Row.Name = M->mDisplayName.ToString();
                if (Row.Name.IsEmpty())
                {
                    Row.Name = ClassNameOf(M->GetClass());
                }
                Row.ClassName = ClassNameOf(M->GetClass());
                Row.Location = M->GetActorLocation();
                Row.Rotation = M->GetActorRotation();

                const double ProdFrac = FMath::Clamp(static_cast<double>(M->GetProductivity()), 0.0, 1.0);
                Row.Productivity = ProdFrac * 100.0;
                Row.ManuSpeed = SafeNumber(static_cast<double>(M->GetCurrentPotential()) * 100.0);
                Row.bIsConfigured = M->IsConfigured();
                Row.bIsProducing = M->IsProducing();
                Row.bIsPaused = M->IsProductionPaused();
                CountOverclockItems(M->GetPotentialInventory(), Row.PowerShards, Row.Somersloops);
                Row.PowerInfo = ReadPowerInfo(M->GetPowerInfo(), M->GetProducingPowerConsumption());

                CollectInventorySummary(M->GetInputInventory(), Row.InputInventory);
                CollectInventorySummary(M->GetOutputInventory(), Row.OutputInventory);

                if (const TSubclassOf<UFGRecipe> Recipe = M->GetCurrentRecipe())
                {
                    Row.Recipe = UFGRecipe::GetRecipeName(Recipe).ToString();
                    Row.RecipeClassName = ClassNameOf(Recipe);

                    double CycleTime = M->GetProductionCycleTime();
                    if (!FMath::IsFinite(CycleTime) || CycleTime <= 0.0)
                    {
                        CycleTime = UFGRecipe::GetManufacturingDuration(Recipe);
                    }
                    const double CyclesPerMin = (FMath::IsFinite(CycleTime) && CycleTime > 0.0) ? (60.0 / CycleTime) : 0.0;
                    const double BoostRaw = M->GetCurrentProductionBoost();
                    const double Boost = (FMath::IsFinite(BoostRaw) && BoostRaw > 1.0) ? BoostRaw : 1.0;

                    for (const FItemAmount& Prod : UFGRecipe::GetProducts(Recipe))
                    {
                        if (!Prod.ItemClass)
                        {
                            continue;
                        }
                        FRateEntry E;
                        E.Name = ItemNameOf(Prod.ItemClass);
                        E.ClassName = ClassNameOf(Prod.ItemClass);
                        E.Amount = ConvertInventoryAmount(Prod.ItemClass, Prod.Amount);
                        E.MaxAmount = SafeNumber(UFGItemDescriptor::GetStackSizeConverted(Prod.ItemClass));
                        E.MaxRate = SafeNumber(E.Amount * CyclesPerMin * Boost);
                        E.CurrentRate = SafeNumber(E.MaxRate * ProdFrac);
                        E.Percent = Row.Productivity;
                        Row.Production.Add(MoveTemp(E));
                    }

                    UWorld* World = CachedWorld.Get();
                    for (const FItemAmount& Ing : UFGRecipe::GetIngredients(World, Recipe))
                    {
                        if (!Ing.ItemClass)
                        {
                            continue;
                        }
                        FRateEntry E;
                        E.Name = ItemNameOf(Ing.ItemClass);
                        E.ClassName = ClassNameOf(Ing.ItemClass);
                        E.Amount = ConvertInventoryAmount(Ing.ItemClass, Ing.Amount);
                        E.MaxAmount = SafeNumber(UFGItemDescriptor::GetStackSizeConverted(Ing.ItemClass));
                        E.MaxRate = SafeNumber(E.Amount * CyclesPerMin);
                        E.CurrentRate = SafeNumber(E.MaxRate * ProdFrac);
                        E.Percent = Row.Productivity;
                        Row.Ingredients.Add(MoveTemp(E));
                    }
                }

                Rows.Add(MoveTemp(Row));
            }

            virtual FString FinishCopy() override
            {
                FString Out;
                TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
                Writer->WriteArrayStart();

                for (const FFactoryRow& Row : Rows)
                {
                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("ID"), Row.ID);
                    Writer->WriteValue(TEXT("Name"), Row.Name);
                    Writer->WriteValue(TEXT("ClassName"), Row.ClassName);
                    WriteLocationFull(*Writer, TEXT("location"), Row.Location, Row.Rotation);
                    WriteNullableString(*Writer, TEXT("Recipe"), Row.Recipe);
                    WriteNullableString(*Writer, TEXT("RecipeClassName"), Row.RecipeClassName);

                    Writer->WriteArrayStart(TEXT("production"));
                    for (const FRateEntry& P : Row.Production)
                    {
                        Writer->WriteObjectStart();
                        WriteNullableString(*Writer, TEXT("Name"), P.Name);
                        Writer->WriteValue(TEXT("ClassName"), P.ClassName);
                        Writer->WriteValue(TEXT("Amount"), P.Amount);
                        Writer->WriteValue(TEXT("MaxAmount"), P.MaxAmount);
                        Writer->WriteValue(TEXT("CurrentProd"), P.CurrentRate);
                        Writer->WriteValue(TEXT("MaxProd"), P.MaxRate);
                        Writer->WriteValue(TEXT("ProdPercent"), P.Percent);
                        Writer->WriteObjectEnd();
                    }
                    Writer->WriteArrayEnd();

                    Writer->WriteArrayStart(TEXT("ingredients"));
                    for (const FRateEntry& I : Row.Ingredients)
                    {
                        Writer->WriteObjectStart();
                        WriteNullableString(*Writer, TEXT("Name"), I.Name);
                        Writer->WriteValue(TEXT("ClassName"), I.ClassName);
                        Writer->WriteValue(TEXT("Amount"), I.Amount);
                        Writer->WriteValue(TEXT("MaxAmount"), I.MaxAmount);
                        Writer->WriteValue(TEXT("CurrentConsumed"), I.CurrentRate);
                        Writer->WriteValue(TEXT("MaxConsumed"), I.MaxRate);
                        Writer->WriteValue(TEXT("ConsPercent"), I.Percent);
                        Writer->WriteObjectEnd();
                    }
                    Writer->WriteArrayEnd();

                    WriteInventorySummary(*Writer, TEXT("InputInventory"), Row.InputInventory);
                    WriteInventorySummary(*Writer, TEXT("OutputInventory"), Row.OutputInventory);
                    Writer->WriteValue(TEXT("Productivity"), Row.Productivity);
                    Writer->WriteValue(TEXT("ManuSpeed"), Row.ManuSpeed);
                    Writer->WriteValue(TEXT("Somersloops"), Row.Somersloops);
                    Writer->WriteValue(TEXT("PowerShards"), Row.PowerShards);
                    Writer->WriteValue(TEXT("IsConfigured"), Row.bIsConfigured);
                    Writer->WriteValue(TEXT("IsProducing"), Row.bIsProducing);
                    Writer->WriteValue(TEXT("IsPaused"), Row.bIsPaused);
                    WritePowerInfo(*Writer, Row.PowerInfo);
                    Writer->WriteObjectEnd();
                }

                Writer->WriteArrayEnd();
                Writer->Close();
                ResetWorkBuffers();
                return Out;
            }

            TWeakObjectPtr<UWorld> CachedWorld;
            TArray<FFactoryRow> Rows;
        };
    }

    TUniquePtr<ISlicedJob> CreateFactoryJob()
    {
        return MakeUnique<FFactorySlicedJob>();
    }
}
