#include "SatiscopeMachines.h"

#include "Buildables/FGBuildableGenerator.h"
#include "Buildables/FGBuildableGeneratorFuel.h"
#include "Buildables/FGBuildableGeneratorGeoThermal.h"
#include "Buildables/FGBuildableGeneratorNuclear.h"
#include "Buildables/FGBuildableManufacturer.h"
#include "Buildables/FGBuildableResourceExtractor.h"
#include "FGBuildableSubsystem.h"
#include "FGRecipe.h"
#include "Resources/FGExtractableResourceInterface.h"
#include "Resources/FGResourceDescriptor.h"
#include "SatiscopeHelpers.h"
#include "UObject/UnrealType.h"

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

    namespace
    {
        struct FAvailableFuelRow
        {
            FString Name;
            FString ClassName;
            double EnergyMJ = 0.0;
        };

        struct FSupplementRow
        {
            bool bValid = false;
            FString Name;
            FString ClassName;
            double CurrentConsumed = 0.0;
            double MaxConsumed = 0.0;
            double Amount = 0.0;
            double Capacity = 0.0;
        };

        struct FGeneratorRow
        {
            FString ID;
            FString Name;
            FString ClassName;
            FVector Location = FVector::ZeroVector;
            FRotator Rotation = FRotator::ZeroRotator;
            bool bIsPaused = false;
            double LoadPercentage = 0.0;
            double CurrentPotential = 100.0;
            double ProductionCapacity = 0.0;
            double DefaultProductionCapacity = 0.0;
            double PowerProductionPotential = 0.0;
            int32 Somersloops = 0;
            int32 PowerShards = 0;
            double FuelAmount = 0.0;
            FString FuelResource;
            double GeoMinPower = 0.0;
            double GeoMaxPower = 0.0;
            FSupplementRow Supplement;
            FString NuclearWarning;
            TArray<FAvailableFuelRow> AvailableFuel;
            TArray<FInventorySummaryEntry> FuelInventory;
            TArray<FInventorySummaryEntry> WasteInventory;
            FPowerInfoSnapshot PowerInfo;
        };

        FString ReadNuclearWarning(const AFGBuildableGeneratorNuclear* NucGen)
        {
            if (!NucGen)
            {
                return FString();
            }
            const FEnumProperty* WarnProp = FindFProperty<FEnumProperty>(AFGBuildableGeneratorNuclear::StaticClass(), TEXT("mCurrentGeneratorNuclearWarning"));
            if (!WarnProp)
            {
                return FString();
            }
            const int64 RawVal = WarnProp->GetUnderlyingProperty()->GetSignedIntPropertyValue(WarnProp->ContainerPtrToValuePtr<void>(NucGen));
            switch (static_cast<EGeneratorNuclearWarning>(RawVal))
            {
            case EGeneratorNuclearWarning::GNW_WasteFull: return TEXT("WasteFull");
            case EGeneratorNuclearWarning::GNW_MissmatchBetweenInputAndWaste: return TEXT("MismatchBetweenInputAndWaste");
            default: return FString();
            }
        }

        class FGeneratorsSlicedJob final : public ISlicedJob
        {
        public:
            FGeneratorsSlicedJob()
                : ISlicedJob(TEXT("getGenerators"), 1.0f)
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
                        UE_LOG(LogSatiscope, Warning, TEXT("getGenerators: AFGBuildableSubsystem not available yet."));
                    }
                    return false;
                }
                bLoggedMissing = false;

                TArray<AFGBuildableGenerator*> Generators;
                Buildables->GetTypedBuildable<AFGBuildableGenerator>(Generators);
                Queue.Reserve(Generators.Num());
                Rows.Reserve(Generators.Num());
                for (AFGBuildableGenerator* G : Generators)
                {
                    if (IsValid(G))
                    {
                        Queue.Add(G);
                    }
                }
                return true;
            }

            virtual void ProcessItem(UObject* Item) override
            {
                const AFGBuildableGenerator* Gen = Cast<AFGBuildableGenerator>(Item);
                if (!IsValid(Gen))
                {
                    return;
                }

                FGeneratorRow Row;
                Row.ID = Gen->GetName();
                Row.Name = Gen->mDisplayName.ToString();
                if (Row.Name.IsEmpty())
                {
                    Row.Name = ClassNameOf(Gen->GetClass());
                }
                Row.ClassName = ClassNameOf(Gen->GetClass());
                Row.Location = Gen->GetActorLocation();
                Row.Rotation = Gen->GetActorRotation();
                Row.bIsPaused = Gen->IsProductionPaused();
                Row.LoadPercentage = FMath::Clamp(static_cast<double>(Gen->GetLoadPercentage()), 0.0, 1.0) * 100.0;
                Row.CurrentPotential = SafeNumber(static_cast<double>(Gen->GetCurrentPotential()) * 100.0);
                Row.ProductionCapacity = SafeNumber(Gen->GetPowerProductionCapacity());
                Row.DefaultProductionCapacity = SafeNumber(Gen->GetDefaultPowerProductionCapacity());
                Row.PowerProductionPotential = SafeNumber(Gen->CalcPowerProductionCapacityForPotential(Gen->GetCurrentPotential()));
                CountOverclockItems(Gen->GetPotentialInventory(), Row.PowerShards, Row.Somersloops);
                Row.PowerInfo = ReadPowerInfo(Gen->GetPowerInfo());

                if (const AFGBuildableGeneratorGeoThermal* Geo = Cast<AFGBuildableGeneratorGeoThermal>(Gen))
                {
                    Row.FuelResource = TEXT("Geothermal");
                    Row.GeoMinPower = SafeNumber(Geo->GetMinPowerProduction());
                    Row.GeoMaxPower = SafeNumber(Geo->GetMaxPowerProduction());
                }
                else if (const AFGBuildableGeneratorFuel* FuelGen = Cast<AFGBuildableGeneratorFuel>(Gen))
                {
                    Row.FuelAmount = SafeNumber(FuelGen->GetFuelAmount());
                    const TSubclassOf<UFGItemDescriptor> CurrentFuel = FuelGen->GetCurrentFuelClass();
                    if (CurrentFuel)
                    {
                        Row.FuelResource = ResourceFormToString(UFGItemDescriptor::GetForm(CurrentFuel));
                    }

                    // Collect already-loaded fuel classes without triggering synchronous asset loads.
                    TSet<TSubclassOf<UFGItemDescriptor>> SeenFuelClasses;
                    if (CurrentFuel)
                    {
                        SeenFuelClasses.Add(CurrentFuel);
                    }
                    for (const TSoftClassPtr<UFGItemDescriptor>& SoftFuel : FuelGen->GetDefaultFuelClasses())
                    {
                        if (UClass* Loaded = SoftFuel.Get())
                        {
                            TSubclassOf<UFGItemDescriptor> FuelClass = Loaded;
                            if (FuelClass)
                            {
                                SeenFuelClasses.Add(FuelClass);
                                if (Row.FuelResource.IsEmpty())
                                {
                                    Row.FuelResource = ResourceFormToString(UFGItemDescriptor::GetForm(FuelClass));
                                }
                            }
                        }
                    }
                    for (const TSubclassOf<UFGItemDescriptor>& FuelClass : SeenFuelClasses)
                    {
                        FAvailableFuelRow F;
                        F.Name = ItemNameOf(FuelClass);
                        F.ClassName = ClassNameOf(FuelClass);
                        F.EnergyMJ = SafeNumber(UFGItemDescriptor::GetEnergyValue(FuelClass));
                        Row.AvailableFuel.Add(MoveTemp(F));
                    }

                    const UFGInventoryComponent* FuelInv = FuelGen->GetFuelInventory();
                    const bool bNeedsSupp = FuelGen->GetRequiresSupplementalResource();
                    const int32 SuppSlotIdx = FuelGen->GetSupplementalResourceInventoryIndex();

                    if (FuelInv)
                    {
                        const int32 Size = FuelInv->GetSizeLinear();
                        TMap<TSubclassOf<UFGItemDescriptor>, int32> FuelTotals;
                        for (int32 i = 0; i < Size; ++i)
                        {
                            if (bNeedsSupp && i == SuppSlotIdx)
                            {
                                continue;
                            }
                            FInventoryStack Stack;
                            if (FuelInv->GetStackFromIndex(i, Stack) && Stack.HasItems() && Stack.Item.GetItemClass())
                            {
                                FuelTotals.FindOrAdd(Stack.Item.GetItemClass()) += Stack.NumItems;
                            }
                        }
                        for (const TPair<TSubclassOf<UFGItemDescriptor>, int32>& Pair : FuelTotals)
                        {
                            FInventorySummaryEntry E;
                            E.Name = ItemNameOf(Pair.Key);
                            E.ClassName = ClassNameOf(Pair.Key);
                            E.Amount = ConvertInventoryAmount(Pair.Key, Pair.Value);
                            E.MaxAmount = SafeNumber(UFGItemDescriptor::GetStackSizeConverted(Pair.Key));
                            Row.FuelInventory.Add(MoveTemp(E));
                        }
                    }

                    if (bNeedsSupp)
                    {
                        Row.Supplement.bValid = true;
                        const TSubclassOf<UFGItemDescriptor> SuppClass = FuelGen->GetSupplementalResourceClass();
                        Row.Supplement.Name = ItemNameOf(SuppClass);
                        Row.Supplement.ClassName = ClassNameOf(SuppClass);
                        // Headers return m3/s; multiply by 60 for m3/min.
                        Row.Supplement.CurrentConsumed = SafeNumber(FuelGen->GetSupplementalConsumptionRateCurrent() * 60.0);
                        Row.Supplement.MaxConsumed = SafeNumber(FuelGen->GetSupplementalConsumptionRateMaximum() * 60.0);
                        if (SuppClass)
                        {
                            Row.Supplement.Capacity = SafeNumber(UFGItemDescriptor::GetStackSizeConverted(SuppClass));
                        }
                        if (FuelInv && SuppSlotIdx >= 0 && SuppSlotIdx < FuelInv->GetSizeLinear())
                        {
                            FInventoryStack SuppStack;
                            if (FuelInv->GetStackFromIndex(SuppSlotIdx, SuppStack) && SuppStack.HasItems() && SuppStack.Item.GetItemClass())
                            {
                                Row.Supplement.Amount = ConvertInventoryAmount(SuppStack.Item.GetItemClass(), SuppStack.NumItems);
                                if (Row.Supplement.Capacity <= 0.0)
                                {
                                    Row.Supplement.Capacity = SafeNumber(UFGItemDescriptor::GetStackSizeConverted(SuppStack.Item.GetItemClass()));
                                }
                            }
                        }
                    }

                    if (const AFGBuildableGeneratorNuclear* NucGen = Cast<AFGBuildableGeneratorNuclear>(FuelGen))
                    {
                        CollectInventorySummary(NucGen->GetWasteInventory(), Row.WasteInventory);
                        Row.NuclearWarning = ReadNuclearWarning(NucGen);
                    }
                }

                Rows.Add(MoveTemp(Row));
            }

            virtual FString FinishCopy() override
            {
                FString Out;
                TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
                Writer->WriteArrayStart();

                for (const FGeneratorRow& Row : Rows)
                {
                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("ID"), Row.ID);
                    Writer->WriteValue(TEXT("Name"), Row.Name);
                    Writer->WriteValue(TEXT("ClassName"), Row.ClassName);
                    WriteLocationFull(*Writer, TEXT("location"), Row.Location, Row.Rotation);
                    Writer->WriteValue(TEXT("IsPaused"), Row.bIsPaused);
                    Writer->WriteValue(TEXT("LoadPercentage"), Row.LoadPercentage);
                    Writer->WriteValue(TEXT("CurrentPotential"), Row.CurrentPotential);
                    Writer->WriteValue(TEXT("ProductionCapacity"), Row.ProductionCapacity);
                    Writer->WriteValue(TEXT("DefaultProductionCapacity"), Row.DefaultProductionCapacity);
                    Writer->WriteValue(TEXT("PowerProductionPotential"), Row.PowerProductionPotential);
                    Writer->WriteValue(TEXT("Somersloops"), Row.Somersloops);
                    Writer->WriteValue(TEXT("PowerShards"), Row.PowerShards);
                    Writer->WriteValue(TEXT("FuelAmount"), Row.FuelAmount);
                    WriteNullableString(*Writer, TEXT("FuelResource"), Row.FuelResource);
                    Writer->WriteValue(TEXT("GeoMinPower"), Row.GeoMinPower);
                    Writer->WriteValue(TEXT("GeoMaxPower"), Row.GeoMaxPower);

                    if (Row.Supplement.bValid)
                    {
                        Writer->WriteObjectStart(TEXT("Supplement"));
                        WriteNullableString(*Writer, TEXT("Name"), Row.Supplement.Name);
                        Writer->WriteValue(TEXT("ClassName"), Row.Supplement.ClassName);
                        Writer->WriteValue(TEXT("CurrentConsumed"), Row.Supplement.CurrentConsumed);
                        Writer->WriteValue(TEXT("MaxConsumed"), Row.Supplement.MaxConsumed);
                        Writer->WriteValue(TEXT("Amount"), Row.Supplement.Amount);
                        Writer->WriteValue(TEXT("Capacity"), Row.Supplement.Capacity);
                        Writer->WriteObjectEnd();
                    }
                    else
                    {
                        Writer->WriteNull(TEXT("Supplement"));
                    }

                    Writer->WriteValue(TEXT("NuclearWarning"), Row.NuclearWarning);

                    Writer->WriteArrayStart(TEXT("AvailableFuel"));
                    for (const FAvailableFuelRow& F : Row.AvailableFuel)
                    {
                        Writer->WriteObjectStart();
                        WriteNullableString(*Writer, TEXT("Name"), F.Name);
                        Writer->WriteValue(TEXT("ClassName"), F.ClassName);
                        Writer->WriteValue(TEXT("Amount"), F.EnergyMJ);
                        Writer->WriteObjectEnd();
                    }
                    Writer->WriteArrayEnd();

                    WriteInventorySummary(*Writer, TEXT("FuelInventory"), Row.FuelInventory);
                    WriteInventorySummary(*Writer, TEXT("WasteInventory"), Row.WasteInventory);
                    WritePowerInfo(*Writer, Row.PowerInfo);
                    Writer->WriteObjectEnd();
                }

                Writer->WriteArrayEnd();
                Writer->Close();
                ResetWorkBuffers();
                return Out;
            }

            TArray<FGeneratorRow> Rows;
        };
    }

    TUniquePtr<ISlicedJob> CreateGeneratorsJob()
    {
        return MakeUnique<FGeneratorsSlicedJob>();
    }

    namespace
    {
        struct FExtractorRow
        {
            FString ID;
            FString Name;
            FString ClassName;
            FVector Location = FVector::ZeroVector;
            FRotator Rotation = FRotator::ZeroRotator;
            FString Recipe;
            FString ResourceClassName;
            double CurrentProd = 0.0;
            double MaxProd = 0.0;
            bool bHasResource = false;
            TArray<FInventorySummaryEntry> OutputInventory;
            double Productivity = 0.0;
            double ManuSpeed = 100.0;
            int32 PowerShards = 0;
            int32 Somersloops = 0;
            bool bIsConfigured = false;
            bool bIsProducing = false;
            bool bIsPaused = false;
            FPowerInfoSnapshot PowerInfo;
        };

        class FExtractorSlicedJob final : public ISlicedJob
        {
        public:
            FExtractorSlicedJob()
                : ISlicedJob(TEXT("getExtractor"), 1.0f)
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
                        UE_LOG(LogSatiscope, Warning, TEXT("getExtractor: AFGBuildableSubsystem not available yet."));
                    }
                    return false;
                }
                bLoggedMissing = false;

                TArray<AFGBuildableResourceExtractor*> Extractors;
                Buildables->GetTypedBuildable<AFGBuildableResourceExtractor>(Extractors);
                Queue.Reserve(Extractors.Num());
                Rows.Reserve(Extractors.Num());
                for (AFGBuildableResourceExtractor* E : Extractors)
                {
                    if (IsValid(E))
                    {
                        Queue.Add(E);
                    }
                }
                return true;
            }

            virtual void ProcessItem(UObject* Item) override
            {
                const AFGBuildableResourceExtractor* Ext = Cast<AFGBuildableResourceExtractor>(Item);
                if (!IsValid(Ext))
                {
                    return;
                }

                FExtractorRow Row;
                Row.ID = Ext->GetName();
                Row.Name = Ext->mDisplayName.ToString();
                if (Row.Name.IsEmpty())
                {
                    Row.Name = ClassNameOf(Ext->GetClass());
                }
                Row.ClassName = ClassNameOf(Ext->GetClass());
                Row.Location = Ext->GetActorLocation();
                Row.Rotation = Ext->GetActorRotation();

                const double ProdFrac = FMath::Clamp(static_cast<double>(Ext->GetProductivity()), 0.0, 1.0);
                Row.Productivity = ProdFrac * 100.0;
                Row.ManuSpeed = SafeNumber(static_cast<double>(Ext->GetCurrentPotential()) * 100.0);
                CountOverclockItems(Ext->GetPotentialInventory(), Row.PowerShards, Row.Somersloops);
                Row.bIsConfigured = Ext->IsConfigured();
                Row.bIsProducing = Ext->IsProducing();
                Row.bIsPaused = Ext->IsProductionPaused();
                Row.PowerInfo = ReadPowerInfo(Ext->GetPowerInfo(), Ext->GetProducingPowerConsumption());
                CollectInventorySummary(Ext->GetOutputInventory(), Row.OutputInventory);

                const TScriptInterface<IFGExtractableResourceInterface> Resource = Ext->GetExtractableResource();
                if (const IFGExtractableResourceInterface* ResIface = Resource.GetInterface())
                {
                    if (const TSubclassOf<UFGResourceDescriptor> ResClass = ResIface->GetResourceClass())
                    {
                        Row.bHasResource = true;
                        Row.ResourceClassName = ClassNameOf(ResClass);
                        Row.Recipe = ItemNameOf(ResClass);
                        // GetExtractionPerMinute() already converts per resource form (items/min or m3/min).
                        Row.MaxProd = SafeNumber(Ext->GetExtractionPerMinute());
                        Row.CurrentProd = SafeNumber(Row.MaxProd * ProdFrac);
                    }
                }

                Rows.Add(MoveTemp(Row));
            }

            virtual FString FinishCopy() override
            {
                FString Out;
                TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
                Writer->WriteArrayStart();

                for (const FExtractorRow& Row : Rows)
                {
                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("ID"), Row.ID);
                    Writer->WriteValue(TEXT("Name"), Row.Name);
                    Writer->WriteValue(TEXT("ClassName"), Row.ClassName);
                    WriteLocationFull(*Writer, TEXT("location"), Row.Location, Row.Rotation);
                    WriteNullableString(*Writer, TEXT("Recipe"), Row.Recipe);

                    Writer->WriteArrayStart(TEXT("production"));
                    if (Row.bHasResource)
                    {
                        Writer->WriteObjectStart();
                        WriteNullableString(*Writer, TEXT("Name"), Row.Recipe);
                        Writer->WriteValue(TEXT("ClassName"), Row.ResourceClassName);
                        Writer->WriteValue(TEXT("CurrentProd"), Row.CurrentProd);
                        Writer->WriteValue(TEXT("MaxProd"), Row.MaxProd);
                        Writer->WriteObjectEnd();
                    }
                    Writer->WriteArrayEnd();

                    WriteInventorySummary(*Writer, TEXT("OutputInventory"), Row.OutputInventory);
                    Writer->WriteValue(TEXT("Productivity"), Row.Productivity);
                    Writer->WriteValue(TEXT("ManuSpeed"), Row.ManuSpeed);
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

            TArray<FExtractorRow> Rows;
        };
    }

    TUniquePtr<ISlicedJob> CreateExtractorJob()
    {
        return MakeUnique<FExtractorSlicedJob>();
    }

    namespace
    {
        struct FProdStatTotals
        {
            double CurrentProd = 0.0;
            double MaxProd = 0.0;
            double CurrentConsumed = 0.0;
            double MaxConsumed = 0.0;
        };

        class FProdStatsSlicedJob final : public ISlicedJob
        {
        public:
            FProdStatsSlicedJob()
                : ISlicedJob(TEXT("getProdStats"), 1.0f)
            {
            }

        protected:
            virtual void ResetWorkBuffers() override
            {
                TotalsByItem.Reset();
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
                        UE_LOG(LogSatiscope, Warning, TEXT("getProdStats: AFGBuildableSubsystem not available yet."));
                    }
                    return false;
                }
                bLoggedMissing = false;
                CachedWorld = World;

                TArray<AFGBuildableManufacturer*> Manufacturers;
                Buildables->GetTypedBuildable<AFGBuildableManufacturer>(Manufacturers);
                TArray<AFGBuildableResourceExtractor*> Extractors;
                Buildables->GetTypedBuildable<AFGBuildableResourceExtractor>(Extractors);
                TArray<AFGBuildableGeneratorFuel*> FuelGenerators;
                Buildables->GetTypedBuildable<AFGBuildableGeneratorFuel>(FuelGenerators);

                Queue.Reserve(Manufacturers.Num() + Extractors.Num() + FuelGenerators.Num());
                for (AFGBuildableManufacturer* M : Manufacturers)
                {
                    if (IsValid(M)) Queue.Add(M);
                }
                for (AFGBuildableResourceExtractor* E : Extractors)
                {
                    if (IsValid(E)) Queue.Add(E);
                }
                for (AFGBuildableGeneratorFuel* G : FuelGenerators)
                {
                    if (IsValid(G)) Queue.Add(G);
                }
                return true;
            }

            virtual void ProcessItem(UObject* Item) override
            {
                if (const AFGBuildableManufacturer* M = Cast<AFGBuildableManufacturer>(Item))
                {
                    const TSubclassOf<UFGRecipe> Recipe = M->GetCurrentRecipe();
                    if (!Recipe)
                    {
                        return;
                    }
                    double CycleTime = M->GetProductionCycleTime();
                    if (!FMath::IsFinite(CycleTime) || CycleTime <= 0.0)
                    {
                        CycleTime = UFGRecipe::GetManufacturingDuration(Recipe);
                    }
                    if (!FMath::IsFinite(CycleTime) || CycleTime <= 0.0)
                    {
                        return;
                    }
                    const double CyclesPerMin = 60.0 / CycleTime;
                    const double ProdFrac = FMath::Clamp(static_cast<double>(M->GetProductivity()), 0.0, 1.0);
                    const double BoostRaw = M->GetCurrentProductionBoost();
                    const double Boost = (FMath::IsFinite(BoostRaw) && BoostRaw > 1.0) ? BoostRaw : 1.0;

                    for (const FItemAmount& Prod : UFGRecipe::GetProducts(Recipe))
                    {
                        if (!Prod.ItemClass) continue;
                        const double MaxRate = ConvertInventoryAmount(Prod.ItemClass, Prod.Amount) * CyclesPerMin * Boost;
                        if (FMath::IsFinite(MaxRate) && MaxRate > 0.0)
                        {
                            FProdStatTotals& T = TotalsByItem.FindOrAdd(Prod.ItemClass);
                            T.MaxProd += MaxRate;
                            T.CurrentProd += MaxRate * ProdFrac;
                        }
                    }

                    UWorld* World = CachedWorld.Get();
                    for (const FItemAmount& Ing : UFGRecipe::GetIngredients(World, Recipe))
                    {
                        if (!Ing.ItemClass) continue;
                        const double MaxRate = ConvertInventoryAmount(Ing.ItemClass, Ing.Amount) * CyclesPerMin;
                        if (FMath::IsFinite(MaxRate) && MaxRate > 0.0)
                        {
                            FProdStatTotals& T = TotalsByItem.FindOrAdd(Ing.ItemClass);
                            T.MaxConsumed += MaxRate;
                            T.CurrentConsumed += MaxRate * ProdFrac;
                        }
                    }
                    return;
                }

                if (const AFGBuildableResourceExtractor* Ext = Cast<AFGBuildableResourceExtractor>(Item))
                {
                    const TScriptInterface<IFGExtractableResourceInterface> Resource = Ext->GetExtractableResource();
                    const IFGExtractableResourceInterface* ResIface = Resource.GetInterface();
                    if (!ResIface)
                    {
                        return;
                    }
                    const TSubclassOf<UFGItemDescriptor> ResClass = ResIface->GetResourceClass();
                    if (!ResClass)
                    {
                        return;
                    }
                    const double MaxRate = Ext->GetExtractionPerMinute();
                    if (FMath::IsFinite(MaxRate) && MaxRate > 0.0)
                    {
                        const double ProdFrac = FMath::Clamp(static_cast<double>(Ext->GetProductivity()), 0.0, 1.0);
                        FProdStatTotals& T = TotalsByItem.FindOrAdd(ResClass);
                        T.MaxProd += MaxRate;
                        T.CurrentProd += MaxRate * ProdFrac;
                    }
                    return;
                }

                if (const AFGBuildableGeneratorFuel* FuelGen = Cast<AFGBuildableGeneratorFuel>(Item))
                {
                    const double LoadFrac = FuelGen->IsProductionPaused()
                        ? 0.0
                        : FMath::Clamp(static_cast<double>(FuelGen->GetLoadPercentage()), 0.0, 1.0);

                    if (const TSubclassOf<UFGItemDescriptor> FuelClass = FuelGen->GetCurrentFuelClass())
                    {
                        const double PowerCapMW = FuelGen->GetPowerProductionCapacity();
                        const double EnergyRaw = UFGItemDescriptor::GetEnergyValue(FuelClass);
                        const bool bFluid = IsFluidForm(UFGItemDescriptor::GetForm(FuelClass));
                        const double EnergyPerUnit = bFluid ? (EnergyRaw * 1000.0) : EnergyRaw;
                        if (FMath::IsFinite(PowerCapMW) && PowerCapMW > 0.0 && FMath::IsFinite(EnergyPerUnit) && EnergyPerUnit > 0.0)
                        {
                            const double MaxFuelPerMin = (PowerCapMW * 60.0) / EnergyPerUnit;
                            FProdStatTotals& T = TotalsByItem.FindOrAdd(FuelClass);
                            T.MaxConsumed += MaxFuelPerMin;
                            T.CurrentConsumed += MaxFuelPerMin * LoadFrac;
                        }
                    }

                    if (FuelGen->GetRequiresSupplementalResource())
                    {
                        if (const TSubclassOf<UFGItemDescriptor> SuppClass = FuelGen->GetSupplementalResourceClass())
                        {
                            const double MaxSupp = FuelGen->GetSupplementalConsumptionRateMaximum() * 60.0;
                            const double CurSupp = FuelGen->IsProductionPaused()
                                ? 0.0
                                : (FuelGen->GetSupplementalConsumptionRateCurrent() * 60.0);
                            if (FMath::IsFinite(MaxSupp) && MaxSupp > 0.0)
                            {
                                FProdStatTotals& T = TotalsByItem.FindOrAdd(SuppClass);
                                T.MaxConsumed += MaxSupp;
                                if (FMath::IsFinite(CurSupp) && CurSupp > 0.0)
                                {
                                    T.CurrentConsumed += CurSupp;
                                }
                            }
                        }
                    }
                }
            }

            virtual FString FinishCopy() override
            {
                TArray<TSubclassOf<UFGItemDescriptor>> ItemClasses;
                TotalsByItem.GetKeys(ItemClasses);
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

                FString Out;
                TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
                Writer->WriteArrayStart();

                for (const TSubclassOf<UFGItemDescriptor>& ItemClass : ItemClasses)
                {
                    const FProdStatTotals& T = TotalsByItem[ItemClass];
                    const FString Name = ItemNameOf(ItemClass);
                    const FString ClassName = ClassNameOf(ItemClass);
                    const double ProdPct = T.MaxProd > 0.0 ? (T.CurrentProd / T.MaxProd) * 100.0 : 0.0;
                    const double ConsPct = T.MaxConsumed > 0.0 ? (T.CurrentConsumed / T.MaxConsumed) * 100.0 : 0.0;

                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("Name"), Name.IsEmpty() ? ClassName : Name);
                    Writer->WriteValue(TEXT("ClassName"), ClassName);
                    Writer->WriteValue(TEXT("CurrentProd"), SafeNumber(T.CurrentProd));
                    Writer->WriteValue(TEXT("MaxProd"), SafeNumber(T.MaxProd));
                    Writer->WriteValue(TEXT("CurrentConsumed"), SafeNumber(T.CurrentConsumed));
                    Writer->WriteValue(TEXT("MaxConsumed"), SafeNumber(T.MaxConsumed));
                    Writer->WriteValue(TEXT("ProdPercent"), SafeNumber(ProdPct));
                    Writer->WriteValue(TEXT("ConsPercent"), SafeNumber(ConsPct));
                    Writer->WriteValue(TEXT("Type"), ResourceFormToString(UFGItemDescriptor::GetForm(ItemClass)));
                    Writer->WriteObjectEnd();
                }

                Writer->WriteArrayEnd();
                Writer->Close();
                ResetWorkBuffers();
                return Out;
            }

            TWeakObjectPtr<UWorld> CachedWorld;
            TMap<TSubclassOf<UFGItemDescriptor>, FProdStatTotals> TotalsByItem;
        };
    }

    TUniquePtr<ISlicedJob> CreateProdStatsJob()
    {
        return MakeUnique<FProdStatsSlicedJob>();
    }
}
