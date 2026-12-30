#include "SatiscopeWorld.h"

#include "Buildables/FGBuildableConveyorBelt.h"
#include "Buildables/FGBuildablePipeHyper.h"
#include "Buildables/FGBuildablePipeline.h"
#include "Buildables/FGBuildablePowerPole.h"
#include "Buildables/FGBuildableRailroadTrack.h"
#include "Buildables/FGBuildableWire.h"
#include "Buildables/FGPipeHyperStart.h"
#include "Components/SplineComponent.h"
#include "EngineUtils.h"
#include "FGBuildableSubsystem.h"
#include "FGCircuitConnectionComponent.h"
#include "FGConnectionComponent.h"
#include "FGDropPod.h"
#include "FGLightweightBuildableSubsystem.h"
#include "FGScannableSubsystem.h"
#include "FGSplineBuildableInterface.h"
#include "Resources/FGResourceNode.h"
#include "Resources/FGResourceNodeBase.h"
#include "SatiscopeHelpers.h"

namespace Satiscope
{
    namespace
    {
        constexpr float StaticLayerRefreshSeconds = 15.0f;

        void WarnIfUnexpectedLightweight(UWorld* World, const UClass* TargetClass, const TCHAR* EndpointName, bool& bLoggedFlag)
        {
            if (bLoggedFlag || !World || !TargetClass)
            {
                return;
            }
            const AFGLightweightBuildableSubsystem* Lightweight = AFGLightweightBuildableSubsystem::Get(World);
            if (!Lightweight)
            {
                return;
            }
            int32 Total = 0;
            for (const TPair<TSubclassOf<AFGBuildable>, TArray<FRuntimeBuildableInstanceData>>& Pair :
                 Lightweight->GetAllLightweightBuildableInstances())
            {
                if (Pair.Key && Pair.Key->IsChildOf(TargetClass))
                {
                    for (const FRuntimeBuildableInstanceData& Data : Pair.Value)
                    {
                        if (Data.IsValid())
                        {
                            ++Total;
                        }
                    }
                }
            }
            if (Total > 0)
            {
                bLoggedFlag = true;
                UE_LOG(LogSatiscope, Warning,
                    TEXT("%s: found %d lightweight instance(s) of %s in AFGLightweightBuildableSubsystem."),
                    EndpointName, Total, *TargetClass->GetName());
            }
        }

        void CollectSplinePoints(const AActor* Actor, const IFGSplineBuildableInterface* SplineIface, TArray<FVector>& OutPoints)
        {
            OutPoints.Reset();
            if (!Actor || !SplineIface)
            {
                return;
            }

            if (const USplineComponent* Spline = SplineIface->GetSplineComponent())
            {
                const float Length = Spline->GetSplineLength();
                if (FMath::IsFinite(Length) && Length > 1.0f)
                {
                    const int32 Steps = FMath::Clamp(FMath::CeilToInt(Length / 200.0f), 1, 64);
                    OutPoints.Reserve(Steps + 1);
                    for (int32 i = 0; i <= Steps; ++i)
                    {
                        const float Dist = (Length * static_cast<float>(i)) / static_cast<float>(Steps);
                        OutPoints.Add(Spline->GetLocationAtDistanceAlongSpline(Dist, ESplineCoordinateSpace::World));
                    }
                    return;
                }
            }

            const TArray<FSplinePointData>& RawPoints = SplineIface->GetSplinePointData();
            if (RawPoints.Num() >= 2)
            {
                const FTransform Xform = Actor->GetActorTransform();
                OutPoints.Reserve(RawPoints.Num());
                for (const FSplinePointData& Pt : RawPoints)
                {
                    OutPoints.Add(Xform.TransformPosition(Pt.Location));
                }
                return;
            }

            const UFGConnectionComponent* C0 = SplineIface->GetSplineConnection0();
            const UFGConnectionComponent* C1 = SplineIface->GetSplineConnection1();
            if (C0 && C1)
            {
                OutPoints.Add(C0->GetComponentLocation());
                OutPoints.Add(C1->GetComponentLocation());
            }
        }

        void WriteSplineGeometry(FCompactJsonWriter& Writer, const TArray<FVector>& Points)
        {
            Writer.WriteArrayStart(TEXT("SplineData"));
            for (const FVector& P : Points)
            {
                Writer.WriteObjectStart();
                Writer.WriteValue(TEXT("x"), SafeNumber(P.X));
                Writer.WriteValue(TEXT("y"), SafeNumber(P.Y));
                Writer.WriteValue(TEXT("z"), SafeNumber(P.Z));
                Writer.WriteObjectEnd();
            }
            Writer.WriteArrayEnd();

            if (Points.Num() >= 2)
            {
                WriteLocationXYZ(Writer, TEXT("location0"), Points[0]);
                WriteLocationXYZ(Writer, TEXT("location1"), Points.Last());
            }
        }

        struct FSplineRow
        {
            FString ID;
            FString Name;
            FString ClassName;
            TArray<FVector> Points;
            double ItemsPerMinute = -1.0;
        };

        class FBeltsSlicedJob final : public ISlicedJob
        {
        public:
            FBeltsSlicedJob()
                : ISlicedJob(TEXT("getBelts"), StaticLayerRefreshSeconds)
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
                static bool bLoggedLightweight = false;
                ResetWorkBuffers();
                Queue.Reset();

                AFGBuildableSubsystem* Buildables = World ? AFGBuildableSubsystem::Get(World) : nullptr;
                if (!Buildables)
                {
                    if (!bLoggedMissing)
                    {
                        bLoggedMissing = true;
                        UE_LOG(LogSatiscope, Warning, TEXT("getBelts: AFGBuildableSubsystem not found."));
                    }
                    return false;
                }

                WarnIfUnexpectedLightweight(World, AFGBuildableConveyorBelt::StaticClass(), TEXT("getBelts"), bLoggedLightweight);

                TArray<AFGBuildableConveyorBelt*> Belts;
                Buildables->GetTypedBuildable<AFGBuildableConveyorBelt>(Belts);
                Queue.Reserve(Belts.Num());
                for (AFGBuildableConveyorBelt* Belt : Belts)
                {
                    if (IsValid(Belt))
                    {
                        Queue.Add(Belt);
                    }
                }
                Rows.Reserve(Queue.Num());
                return true;
            }

            virtual void ProcessItem(UObject* Obj) override
            {
                AFGBuildableConveyorBelt* Belt = Cast<AFGBuildableConveyorBelt>(Obj);
                if (!Belt)
                {
                    return;
                }

                FSplineRow Row;
                CollectSplinePoints(Belt, Belt, Row.Points);
                if (Row.Points.Num() < 2)
                {
                    return;
                }
                Row.ID = Belt->GetName();
                Row.ClassName = ClassNameOf(Belt->GetClass());
                Row.Name = Belt->mDisplayName.ToString();
                if (Row.Name.IsEmpty())
                {
                    Row.Name = Row.ClassName;
                }
                const double SpeedCmS = static_cast<double>(Belt->GetSpeed());
                if (FMath::IsFinite(SpeedCmS) && SpeedCmS > 0.0)
                {
                    Row.ItemsPerMinute = (SpeedCmS / static_cast<double>(AFGBuildableConveyorBase::ITEM_SPACING)) * 60.0;
                }
                Rows.Add(MoveTemp(Row));
            }

            virtual FString FinishCopy() override
            {
                FString Out;
                TSharedRef<FCompactJsonWriter> Writer =
                    TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
                Writer->WriteArrayStart();
                for (const FSplineRow& R : Rows)
                {
                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("ID"), R.ID);
                    Writer->WriteValue(TEXT("Name"), R.Name);
                    Writer->WriteValue(TEXT("ClassName"), R.ClassName);
                    WriteSplineGeometry(*Writer, R.Points);
                    if (R.ItemsPerMinute > 0.0)
                    {
                        WriteOptionalNumber(*Writer, TEXT("ItemsPerMinute"), R.ItemsPerMinute);
                    }
                    Writer->WriteObjectEnd();
                }
                Writer->WriteArrayEnd();
                Writer->Close();
                ResetWorkBuffers();
                return Out;
            }

        private:
            TArray<FSplineRow> Rows;
        };
        template <typename TBuildable>
        class TSplineLayerSlicedJob final : public ISlicedJob
        {
        public:
            explicit TSplineLayerSlicedJob(FString InEndpointName)
                : ISlicedJob(MoveTemp(InEndpointName), StaticLayerRefreshSeconds)
            {
            }

        protected:
            virtual void ResetWorkBuffers() override
            {
                Rows.Reset();
            }

            virtual bool BeginCopy(UWorld* World) override
            {
                ResetWorkBuffers();
                Queue.Reset();

                AFGBuildableSubsystem* Buildables = World ? AFGBuildableSubsystem::Get(World) : nullptr;
                if (!Buildables)
                {
                    if (!bLoggedMissing)
                    {
                        bLoggedMissing = true;
                        UE_LOG(LogSatiscope, Warning, TEXT("%s: AFGBuildableSubsystem not found."), *GetEndpointName());
                    }
                    return false;
                }

                WarnIfUnexpectedLightweight(World, TBuildable::StaticClass(), *GetEndpointName(), bLoggedLightweight);

                TArray<TBuildable*> Actors;
                Buildables->GetTypedBuildable<TBuildable>(Actors);
                Queue.Reserve(Actors.Num());
                for (TBuildable* Actor : Actors)
                {
                    if (IsValid(Actor))
                    {
                        Queue.Add(Actor);
                    }
                }
                Rows.Reserve(Queue.Num());
                return true;
            }

            virtual void ProcessItem(UObject* Obj) override
            {
                TBuildable* Actor = Cast<TBuildable>(Obj);
                if (!Actor)
                {
                    return;
                }

                FSplineRow Row;
                CollectSplinePoints(Actor, Actor, Row.Points);
                if (Row.Points.Num() < 2)
                {
                    return;
                }
                Row.ID = Actor->GetName();
                Row.ClassName = ClassNameOf(Actor->GetClass());
                Row.Name = Actor->mDisplayName.ToString();
                if (Row.Name.IsEmpty())
                {
                    Row.Name = Row.ClassName;
                }
                Rows.Add(MoveTemp(Row));
            }

            virtual FString FinishCopy() override
            {
                FString Out;
                TSharedRef<FCompactJsonWriter> Writer =
                    TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
                Writer->WriteArrayStart();
                for (const FSplineRow& R : Rows)
                {
                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("ID"), R.ID);
                    Writer->WriteValue(TEXT("Name"), R.Name);
                    Writer->WriteValue(TEXT("ClassName"), R.ClassName);
                    WriteSplineGeometry(*Writer, R.Points);
                    Writer->WriteObjectEnd();
                }
                Writer->WriteArrayEnd();
                Writer->Close();
                ResetWorkBuffers();
                return Out;
            }

        private:
            TArray<FSplineRow> Rows;
            bool bLoggedMissing = false;
            bool bLoggedLightweight = false;
        };
        struct FCableRow
        {
            FString ID;
            FString Name;
            FString ClassName;
            FVector Loc0 = FVector::ZeroVector;
            FVector Loc1 = FVector::ZeroVector;
        };

        class FCablesSlicedJob final : public ISlicedJob
        {
        public:
            FCablesSlicedJob()
                : ISlicedJob(TEXT("getCables"), StaticLayerRefreshSeconds)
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
                static bool bLoggedLightweight = false;
                ResetWorkBuffers();
                Queue.Reset();

                AFGBuildableSubsystem* Buildables = World ? AFGBuildableSubsystem::Get(World) : nullptr;
                if (!Buildables)
                {
                    if (!bLoggedMissing)
                    {
                        bLoggedMissing = true;
                        UE_LOG(LogSatiscope, Warning, TEXT("getCables: AFGBuildableSubsystem not found."));
                    }
                    return false;
                }

                WarnIfUnexpectedLightweight(World, AFGBuildableWire::StaticClass(), TEXT("getCables"), bLoggedLightweight);

                TArray<AFGBuildableWire*> Wires;
                Buildables->GetTypedBuildable<AFGBuildableWire>(Wires);
                Queue.Reserve(Wires.Num());
                for (AFGBuildableWire* Wire : Wires)
                {
                    if (IsValid(Wire))
                    {
                        Queue.Add(Wire);
                    }
                }
                Rows.Reserve(Queue.Num());
                return true;
            }

            virtual void ProcessItem(UObject* Obj) override
            {
                AFGBuildableWire* Wire = Cast<AFGBuildableWire>(Obj);
                if (!Wire)
                {
                    return;
                }

                FVector L0 = Wire->GetConnectionLocation(0);
                FVector L1 = Wire->GetConnectionLocation(1);
                if (const UFGCircuitConnectionComponent* C0 = Wire->GetConnection(0))
                {
                    L0 = C0->GetComponentLocation();
                }
                if (const UFGCircuitConnectionComponent* C1 = Wire->GetConnection(1))
                {
                    L1 = C1->GetComponentLocation();
                }

                FCableRow Row;
                Row.ID = Wire->GetName();
                Row.ClassName = ClassNameOf(Wire->GetClass());
                Row.Name = Wire->mDisplayName.ToString();
                if (Row.Name.IsEmpty())
                {
                    Row.Name = Row.ClassName;
                }
                Row.Loc0 = L0;
                Row.Loc1 = L1;
                Rows.Add(MoveTemp(Row));
            }

            virtual FString FinishCopy() override
            {
                FString Out;
                TSharedRef<FCompactJsonWriter> Writer =
                    TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
                Writer->WriteArrayStart();
                for (const FCableRow& R : Rows)
                {
                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("ID"), R.ID);
                    Writer->WriteValue(TEXT("Name"), R.Name);
                    Writer->WriteValue(TEXT("ClassName"), R.ClassName);
                    WriteLocationXYZ(*Writer, TEXT("location0"), R.Loc0);
                    WriteLocationXYZ(*Writer, TEXT("location1"), R.Loc1);
                    Writer->WriteObjectEnd();
                }
                Writer->WriteArrayEnd();
                Writer->Close();
                ResetWorkBuffers();
                return Out;
            }

        private:
            TArray<FCableRow> Rows;
        };
        struct FPointRow
        {
            FString ID;
            FString Name;
            FString ClassName;
            FVector Location = FVector::ZeroVector;
            FRotator Rotation = FRotator::ZeroRotator;
        };

        template <typename TBuildable>
        class TPointLayerSlicedJob final : public ISlicedJob
        {
        public:
            explicit TPointLayerSlicedJob(FString InEndpointName)
                : ISlicedJob(MoveTemp(InEndpointName), StaticLayerRefreshSeconds)
            {
            }

        protected:
            virtual void ResetWorkBuffers() override
            {
                Rows.Reset();
            }

            virtual bool BeginCopy(UWorld* World) override
            {
                ResetWorkBuffers();
                Queue.Reset();

                AFGBuildableSubsystem* Buildables = World ? AFGBuildableSubsystem::Get(World) : nullptr;
                if (!Buildables)
                {
                    if (!bLoggedMissing)
                    {
                        bLoggedMissing = true;
                        UE_LOG(LogSatiscope, Warning, TEXT("%s: AFGBuildableSubsystem not found."), *GetEndpointName());
                    }
                    return false;
                }

                TArray<TBuildable*> Actors;
                Buildables->GetTypedBuildable<TBuildable>(Actors);
                Queue.Reserve(Actors.Num());
                for (TBuildable* Actor : Actors)
                {
                    if (IsValid(Actor))
                    {
                        Queue.Add(Actor);
                    }
                }
                Rows.Reserve(Queue.Num());

                // Include any actor-less lightweight instances of this buildable class directly from runtime data.
                if (const AFGLightweightBuildableSubsystem* Lightweight = AFGLightweightBuildableSubsystem::Get(World))
                {
                    for (const TPair<TSubclassOf<AFGBuildable>, TArray<FRuntimeBuildableInstanceData>>& Pair :
                         Lightweight->GetAllLightweightBuildableInstances())
                    {
                        if (!Pair.Key || !Pair.Key->IsChildOf(TBuildable::StaticClass()))
                        {
                            continue;
                        }
                        const FString ClassName = ClassNameOf(Pair.Key);
                        FString DisplayName;
                        if (const AFGBuildable* Cdo = Pair.Key->GetDefaultObject<AFGBuildable>())
                        {
                            DisplayName = Cdo->mDisplayName.ToString();
                        }
                        if (DisplayName.IsEmpty())
                        {
                            DisplayName = ClassName;
                        }
                        const TArray<FRuntimeBuildableInstanceData>& Instances = Pair.Value;
                        for (int32 Idx = 0; Idx < Instances.Num(); ++Idx)
                        {
                            const FRuntimeBuildableInstanceData& Data = Instances[Idx];
                            if (!Data.IsValid())
                            {
                                continue;
                            }
                            FPointRow Row;
                            Row.ID = FString::Printf(TEXT("%s_LW_%d"), *ClassName, Idx);
                            Row.Name = DisplayName;
                            Row.ClassName = ClassName;
                            Row.Location = Data.Transform.GetLocation();
                            Row.Rotation = Data.Transform.GetRotation().Rotator();
                            Rows.Add(MoveTemp(Row));
                        }
                    }
                }

                return true;
            }

            virtual void ProcessItem(UObject* Obj) override
            {
                TBuildable* Actor = Cast<TBuildable>(Obj);
                if (!Actor)
                {
                    return;
                }

                FPointRow Row;
                Row.ID = Actor->GetName();
                Row.ClassName = ClassNameOf(Actor->GetClass());
                Row.Name = Actor->mDisplayName.ToString();
                if (Row.Name.IsEmpty())
                {
                    Row.Name = Row.ClassName;
                }
                Row.Location = Actor->GetActorLocation();
                Row.Rotation = Actor->GetActorRotation();
                Rows.Add(MoveTemp(Row));
            }

            virtual FString FinishCopy() override
            {
                FString Out;
                TSharedRef<FCompactJsonWriter> Writer =
                    TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
                Writer->WriteArrayStart();
                for (const FPointRow& R : Rows)
                {
                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("ID"), R.ID);
                    Writer->WriteValue(TEXT("Name"), R.Name);
                    Writer->WriteValue(TEXT("ClassName"), R.ClassName);
                    WriteLocationFull(*Writer, TEXT("location"), R.Location, R.Rotation);
                    Writer->WriteObjectEnd();
                }
                Writer->WriteArrayEnd();
                Writer->Close();
                ResetWorkBuffers();
                return Out;
            }

        private:
            TArray<FPointRow> Rows;
            bool bLoggedMissing = false;
        };
        FString ResourcePurityToString(EResourcePurity Purity)
        {
            switch (Purity)
            {
            case EResourcePurity::RP_Inpure: return TEXT("Impure");
            case EResourcePurity::RP_Normal: return TEXT("Normal");
            case EResourcePurity::RP_Pure: return TEXT("Pure");
            default: return FString();
            }
        }

        FString ResourceNodeTypeToString(EResourceNodeType NodeType)
        {
            switch (NodeType)
            {
            case EResourceNodeType::Node: return TEXT("Node");
            case EResourceNodeType::FrackingCore: return TEXT("Fracking Core");
            case EResourceNodeType::FrackingSatellite: return TEXT("Fracking Satellite");
            case EResourceNodeType::Geyser: return TEXT("Geyser");
            default: return FString();
            }
        }

        struct FResourceNodeRow
        {
            FString ID;
            FString Name;
            FString ClassName;
            FVector Location = FVector::ZeroVector;
            FRotator Rotation = FRotator::ZeroRotator;
            FString Purity;
            FString ResourceForm;
            FString NodeType;
            bool bExploited = false;
        };

        class FResourceNodeSlicedJob final : public ISlicedJob
        {
        public:
            FResourceNodeSlicedJob()
                : ISlicedJob(TEXT("getResourceNode"), StaticLayerRefreshSeconds)
            {
            }

        protected:
            virtual void ResetWorkBuffers() override
            {
                Rows.Reset();
            }

            virtual bool BeginCopy(UWorld* World) override
            {
                ResetWorkBuffers();
                Queue.Reset();
                if (!World)
                {
                    return false;
                }

                for (TActorIterator<AFGResourceNodeBase> It(World); It; ++It)
                {
                    AFGResourceNodeBase* Node = *It;
                    if (!IsValid(Node))
                    {
                        continue;
                    }
                    const EResourceNodeType NodeType = Node->GetResourceNodeType();
                    if (NodeType == EResourceNodeType::Deposit || NodeType == EResourceNodeType::Invalid)
                    {
                        continue;
                    }
                    Queue.Add(Node);
                }
                Rows.Reserve(Queue.Num());
                return true;
            }

            virtual void ProcessItem(UObject* Obj) override
            {
                AFGResourceNodeBase* Node = Cast<AFGResourceNodeBase>(Obj);
                if (!Node)
                {
                    return;
                }

                const TSubclassOf<UFGResourceDescriptor> ResClass = Node->GetResourceClass();
                FString Name = Node->GetResourceName().ToString();
                if (Name.IsEmpty() && ResClass)
                {
                    Name = ItemNameOf(ResClass);
                }
                const FString ClassName = ResClass ? ClassNameOf(ResClass) : ClassNameOf(Node->GetClass());
                if (Name.IsEmpty())
                {
                    Name = ClassName;
                }

                FResourceNodeRow Row;
                Row.ID = Node->GetName();
                Row.Name = Name;
                Row.ClassName = ClassName;
                Row.Location = Node->GetActorLocation();
                Row.Rotation = Node->GetActorRotation();
                if (const AFGResourceNode* ResNode = Cast<AFGResourceNode>(Node))
                {
                    Row.Purity = ResourcePurityToString(ResNode->GetResourcePurity());
                }
                Row.ResourceForm = ResourceFormToString(Node->GetResourceForm());
                Row.NodeType = ResourceNodeTypeToString(Node->GetResourceNodeType());
                Row.bExploited = Node->IsOccupied();
                Rows.Add(MoveTemp(Row));
            }

            virtual FString FinishCopy() override
            {
                FString Out;
                TSharedRef<FCompactJsonWriter> Writer =
                    TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
                Writer->WriteArrayStart();
                for (const FResourceNodeRow& R : Rows)
                {
                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("ID"), R.ID);
                    Writer->WriteValue(TEXT("Name"), R.Name);
                    WriteNullableString(*Writer, TEXT("ClassName"), R.ClassName);
                    WriteLocationFull(*Writer, TEXT("location"), R.Location, R.Rotation);
                    WriteNullableString(*Writer, TEXT("Purity"), R.Purity);
                    WriteNullableString(*Writer, TEXT("ResourceForm"), R.ResourceForm);
                    WriteNullableString(*Writer, TEXT("NodeType"), R.NodeType);
                    Writer->WriteValue(TEXT("Exploited"), R.bExploited);
                    Writer->WriteObjectEnd();
                }
                Writer->WriteArrayEnd();
                Writer->Close();
                ResetWorkBuffers();
                return Out;
            }

        private:
            TArray<FResourceNodeRow> Rows;
        };
        FString ScannableActorIdOf(const FWorldScannableData& Entry)
        {
            const FString SubPath = Entry.Actor.ToSoftObjectPath().GetSubPathString();
            if (!SubPath.IsEmpty())
            {
                int32 DotIdx = INDEX_NONE;
                if (SubPath.FindLastChar(TEXT('.'), DotIdx) && DotIdx + 1 < SubPath.Len())
                {
                    return SubPath.Mid(DotIdx + 1);
                }
                return SubPath;
            }
            return Entry.ActorGuid.ToString(EGuidFormats::DigitsWithHyphens);
        }

        FString PowerSlugNameOf(const FString& ClassName)
        {
            if (ClassName.Contains(TEXT("mk3"), ESearchCase::IgnoreCase) || ClassName.Contains(TEXT("Purple"), ESearchCase::IgnoreCase))
            {
                return TEXT("Purple Power Slug");
            }
            if (ClassName.Contains(TEXT("mk2"), ESearchCase::IgnoreCase) || ClassName.Contains(TEXT("Yellow"), ESearchCase::IgnoreCase))
            {
                return TEXT("Yellow Power Slug");
            }
            return TEXT("Blue Power Slug");
        }
    }

    TUniquePtr<ISlicedJob> CreateBeltsJob()
    {
        return MakeUnique<FBeltsSlicedJob>();
    }

    TUniquePtr<ISlicedJob> CreatePipesJob()
    {
        return MakeUnique<TSplineLayerSlicedJob<AFGBuildablePipeline>>(TEXT("getPipes"));
    }

    TUniquePtr<ISlicedJob> CreateTrainRailsJob()
    {
        return MakeUnique<TSplineLayerSlicedJob<AFGBuildableRailroadTrack>>(TEXT("getTrainRails"));
    }

    TUniquePtr<ISlicedJob> CreateHypertubeJob()
    {
        return MakeUnique<TSplineLayerSlicedJob<AFGBuildablePipeHyper>>(TEXT("getHypertube"));
    }

    TUniquePtr<ISlicedJob> CreateCablesJob()
    {
        return MakeUnique<FCablesSlicedJob>();
    }

    TUniquePtr<ISlicedJob> CreatePowerPolesJob()
    {
        return MakeUnique<TPointLayerSlicedJob<AFGBuildablePowerPole>>(TEXT("getPowerPoles"));
    }

    TUniquePtr<ISlicedJob> CreateHyperEntranceJob()
    {
        return MakeUnique<TPointLayerSlicedJob<AFGPipeHyperStart>>(TEXT("getHyperEntrance"));
    }

    TUniquePtr<ISlicedJob> CreateResourceNodeJob()
    {
        return MakeUnique<FResourceNodeSlicedJob>();
    }

    bool BuildPowerSlugSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissing = false;
        AFGScannableSubsystem* Scannables = World ? AFGScannableSubsystem::Get(World) : nullptr;
        if (!Scannables)
        {
            if (!bLoggedMissing)
            {
                bLoggedMissing = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getPowerSlug: AFGScannableSubsystem not found."));
            }
            return false;
        }

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer =
            TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();

        for (const FWorldScannableData& Pickup : Scannables->GetAvailableItemPickups())
        {
            if (!Scannables->DoesPickupExist(Pickup.ActorGuid))
            {
                continue;
            }
            const FString ClassName = ClassNameOf(Pickup.ActorClass);
            if (!ClassName.Contains(TEXT("Crystal"), ESearchCase::IgnoreCase) &&
                !ClassName.Contains(TEXT("Slug"), ESearchCase::IgnoreCase))
            {
                continue;
            }

            Writer->WriteObjectStart();
            Writer->WriteValue(TEXT("ID"), ScannableActorIdOf(Pickup));
            Writer->WriteValue(TEXT("Name"), PowerSlugNameOf(ClassName));
            Writer->WriteValue(TEXT("ClassName"), ClassName);
            WriteLocationXYZ(*Writer, TEXT("location"), Pickup.ActorLocation);
            Writer->WriteObjectEnd();
        }

        Writer->WriteArrayEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }

    bool BuildArtifactsSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissing = false;
        AFGScannableSubsystem* Scannables = World ? AFGScannableSubsystem::Get(World) : nullptr;
        if (!Scannables)
        {
            if (!bLoggedMissing)
            {
                bLoggedMissing = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getArtifacts: AFGScannableSubsystem not found."));
            }
            return false;
        }

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer =
            TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();

        for (const FWorldScannableData& Pickup : Scannables->GetAvailableItemPickups())
        {
            if (!Scannables->DoesPickupExist(Pickup.ActorGuid))
            {
                continue;
            }
            const FString ClassName = ClassNameOf(Pickup.ActorClass);
            FString Name;
            if (ClassName.Contains(TEXT("WAT1"), ESearchCase::IgnoreCase) ||
                ClassName.Contains(TEXT("Somersloop"), ESearchCase::IgnoreCase))
            {
                Name = TEXT("Somersloop");
            }
            else if (ClassName.Contains(TEXT("WAT2"), ESearchCase::IgnoreCase) ||
                     ClassName.Contains(TEXT("Mercer"), ESearchCase::IgnoreCase))
            {
                Name = TEXT("Mercer Sphere");
            }
            else
            {
                continue;
            }

            Writer->WriteObjectStart();
            Writer->WriteValue(TEXT("ID"), ScannableActorIdOf(Pickup));
            Writer->WriteValue(TEXT("Name"), Name);
            Writer->WriteValue(TEXT("ClassName"), ClassName);
            WriteLocationXYZ(*Writer, TEXT("location"), Pickup.ActorLocation);
            Writer->WriteObjectEnd();
        }

        Writer->WriteArrayEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }

    bool BuildDropPodSnapshot(UWorld* World, FString& OutJson)
    {
        static bool bLoggedMissing = false;
        AFGScannableSubsystem* Scannables = World ? AFGScannableSubsystem::Get(World) : nullptr;
        if (!Scannables)
        {
            if (!bLoggedMissing)
            {
                bLoggedMissing = true;
                UE_LOG(LogSatiscope, Warning, TEXT("getDropPod: AFGScannableSubsystem not found."));
            }
            return false;
        }

        // Collect already-loaded drop pod actors by GUID (never sync-loading unloaded cells).
        TMap<FGuid, AFGDropPod*> LoadedByGuid;
        for (TActorIterator<AFGDropPod> It(World); It; ++It)
        {
            AFGDropPod* Pod = *It;
            if (IsValid(Pod) && Pod->GetDropPodGuid().IsValid())
            {
                LoadedByGuid.Add(Pod->GetDropPodGuid(), Pod);
            }
        }

        FString Out;
        TSharedRef<FCompactJsonWriter> Writer =
            TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
        Writer->WriteArrayStart();

        for (const FWorldScannableData& Entry : Scannables->GetAvailableDropPods())
        {
            const bool bLooted = Scannables->HasDropPodBeenLooted(Entry.ActorGuid);
            AFGDropPod* LoadedPod = LoadedByGuid.FindRef(Entry.ActorGuid);
            const bool bOpened = IsValid(LoadedPod) ? (LoadedPod->HasBeenOpened() || bLooted) : bLooted;

            Writer->WriteObjectStart();
            Writer->WriteValue(TEXT("ID"), IsValid(LoadedPod) ? LoadedPod->GetName() : ScannableActorIdOf(Entry));
            WriteLocationXYZ(*Writer, TEXT("location"), IsValid(LoadedPod) ? LoadedPod->GetActorLocation() : Entry.ActorLocation);
            Writer->WriteValue(TEXT("Opened"), bOpened);
            Writer->WriteValue(TEXT("Looted"), bLooted);

            bool bWroteRequiredItem = false;
            if (IsValid(LoadedPod))
            {
                const FFGDropPodUnlockCost Cost = LoadedPod->GetUnlockCost();
                if (Cost.CostType == EFGDropPodUnlockCostType::Item && Cost.ItemCost.ItemClass && Cost.ItemCost.Amount > 0)
                {
                    Writer->WriteObjectStart(TEXT("RequiredItem"));
                    WriteNullableString(*Writer, TEXT("Name"), ItemNameOf(Cost.ItemCost.ItemClass));
                    Writer->WriteValue(TEXT("ClassName"), ClassNameOf(Cost.ItemCost.ItemClass));
                    Writer->WriteValue(TEXT("Amount"), Cost.ItemCost.Amount);
                    Writer->WriteObjectEnd();
                    bWroteRequiredItem = true;
                }
                else if (Cost.CostType == EFGDropPodUnlockCostType::Power)
                {
                    WriteOptionalNumber(*Writer, TEXT("RequiredPower"), static_cast<double>(Cost.PowerConsumption));
                }
            }
            if (!bWroteRequiredItem)
            {
                Writer->WriteNull(TEXT("RequiredItem"));
            }

            Writer->WriteObjectEnd();
        }

        Writer->WriteArrayEnd();
        Writer->Close();
        OutJson = MoveTemp(Out);
        return true;
    }
}
