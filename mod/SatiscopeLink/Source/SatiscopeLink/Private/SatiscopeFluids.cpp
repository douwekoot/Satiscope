#include "SatiscopeFluids.h"

#include "Buildables/FGBuildableFactory.h"
#include "Buildables/FGBuildablePipeBase.h"
#include "Buildables/FGBuildablePipeReservoir.h"
#include "Buildables/FGBuildablePipeline.h"
#include "Buildables/FGBuildablePipelinePump.h"
#include "FGBuildableSubsystem.h"
#include "FGCircuit.h"
#include "FGFluidIntegrantInterface.h"
#include "FGPipeConnectionComponent.h"
#include "FGPipeNetwork.h"
#include "FGPipeSubsystem.h"
#include "FGPowerCircuit.h"
#include "FGPowerInfoComponent.h"
#include "SatiscopeHelpers.h"
#include "UObject/UnrealType.h"

namespace Satiscope
{
    namespace
    {
        FString PipeConnectionTypeToString(EPipeConnectionType Type)
        {
            switch (Type)
            {
            case EPipeConnectionType::PCT_CONSUMER: return TEXT("In");
            case EPipeConnectionType::PCT_PRODUCER: return TEXT("Out");
            case EPipeConnectionType::PCT_SNAP_ONLY: return TEXT("SnapOnly");
            default: return TEXT("Any");
            }
        }

        FString ConnectionIdOf(const UFGPipeConnectionComponentBase* Conn)
        {
            if (!Conn)
            {
                return FString();
            }
            const AActor* Owner = Conn->GetOwner();
            if (!Owner)
            {
                return FString();
            }
            return FString::Printf(TEXT("%s:%s"), *Owner->GetName(), *Conn->GetName());
        }

        class FFluidsSlicedJob final : public ISlicedJob
        {
        public:
            FFluidsSlicedJob()
                : ISlicedJob(TEXT("getFluids"), 1.0f)
            {
            }

        protected:
            struct FFluidNetworkRow
            {
                int32 NetworkID = INDEX_NONE;
                FString FluidClass;
                FString Form;
            };

            struct FBufferRow
            {
                FString ID;
                FString Name;
                FString ClassName;
                FVector Location = FVector::ZeroVector;
                int32 NetworkID = INDEX_NONE;
                FString FluidClass;
                double Content = 0.0;
                double Capacity = 0.0;
                double FlowFill = 0.0;
                double FlowDrain = 0.0;
            };

            struct FPumpRow
            {
                FString ID;
                FString Name;
                FString ClassName;
                FVector Location = FVector::ZeroVector;
                int32 NetworkID = INDEX_NONE;
                FString FluidClass;
                double DesignHeadLift = 0.0;
                double MaxHeadLift = 0.0;
                double IndicatorHeadLift = 0.0;
                double IndicatorFlow = 0.0;
                bool bPowered = false;
                int32 CircuitID = INDEX_NONE;
            };

            struct FPipeRow
            {
                FString ID;
                FString ClassName;
                int32 NetworkID = INDEX_NONE;
                FString FluidClass;
                double FlowLimit = 0.0;
                double IndicatorFlow = 0.0;
            };

            struct FConnectionRow
            {
                FString Id;
                FString OwnerID;
                FString OwnerClass;
                double Z = 0.0;
                FString Direction;
                int32 NetworkID = INDEX_NONE;
                FString ConnectedTo;
                FString ConnectedOwnerID;
            };

            void RecordFluid(TSubclassOf<UFGItemDescriptor> FluidClass)
            {
                if (FluidClass)
                {
                    SeenFluids.Add(FluidClass);
                }
            }

            virtual void ResetWorkBuffers() override
            {
                SeenFluids.Reset();
                Networks.Reset();
                Buffers.Reset();
                Pumps.Reset();
                Pipes.Reset();
                Connections.Reset();
            }

            virtual bool BeginCopy(UWorld* World) override
            {
                static bool bLoggedMissingSubsystem = false;
                static bool bLoggedMissingProperty = false;

                ResetWorkBuffers();
                Queue.Reset();

                AFGPipeSubsystem* PipeSubsystem = World ? AFGPipeSubsystem::Get(World) : nullptr;
                AFGBuildableSubsystem* Buildables = World ? AFGBuildableSubsystem::Get(World) : nullptr;
                if (!PipeSubsystem || !Buildables)
                {
                    if (!bLoggedMissingSubsystem)
                    {
                        bLoggedMissingSubsystem = true;
                        UE_LOG(LogSatiscope, Warning, TEXT("getFluids: AFGPipeSubsystem or AFGBuildableSubsystem not available yet."));
                    }
                    return false;
                }
                bLoggedMissingSubsystem = false;

                // Read pipe networks via UPROPERTY reflection on AFGPipeSubsystem::mNetworks.
                const FMapProperty* NetworksProp = FindFProperty<FMapProperty>(AFGPipeSubsystem::StaticClass(), TEXT("mNetworks"));
                const FObjectPropertyBase* ValueProp = NetworksProp ? CastField<FObjectPropertyBase>(NetworksProp->ValueProp) : nullptr;
                if (!NetworksProp || !ValueProp)
                {
                    if (!bLoggedMissingProperty)
                    {
                        bLoggedMissingProperty = true;
                        UE_LOG(LogSatiscope, Warning, TEXT("getFluids: AFGPipeSubsystem::mNetworks property not found or unexpected type."));
                    }
                    return false;
                }

                FScriptMapHelper MapHelper(NetworksProp, NetworksProp->ContainerPtrToValuePtr<void>(PipeSubsystem));
                for (int32 Index = 0; Index < MapHelper.GetMaxIndex(); ++Index)
                {
                    if (!MapHelper.IsValidIndex(Index))
                    {
                        continue;
                    }
                    UObject* RawNet = ValueProp->GetObjectPropertyValue(MapHelper.GetValuePtr(Index));
                    const AFGPipeNetwork* Net = Cast<AFGPipeNetwork>(RawNet);
                    if (!Net)
                    {
                        continue;
                    }
                    FFluidNetworkRow Row;
                    Row.NetworkID = Net->GetPipeNetworkID();
                    const TSubclassOf<UFGItemDescriptor> Fluid = Net->GetFluidDescriptor();
                    if (Fluid)
                    {
                        RecordFluid(Fluid);
                        Row.FluidClass = ClassNameOf(Fluid);
                        Row.Form = ResourceFormToString(UFGItemDescriptor::GetForm(Fluid));
                    }
                    Networks.Add(MoveTemp(Row));
                }
                Networks.Sort([](const FFluidNetworkRow& A, const FFluidNetworkRow& B)
                {
                    return A.NetworkID < B.NetworkID;
                });

                // Queue all pipe segments and factory buildables (which include pumps, buffers, junctions, extractors, generators, machines).
                TSet<AActor*> UniqueActors;
                TArray<AFGBuildablePipeBase*> PipeBases;
                Buildables->GetTypedBuildable<AFGBuildablePipeBase>(PipeBases);
                for (AFGBuildablePipeBase* Pipe : PipeBases)
                {
                    if (IsValid(Pipe))
                    {
                        UniqueActors.Add(Pipe);
                    }
                }
                TArray<AFGBuildableFactory*> Factories;
                Buildables->GetTypedBuildable<AFGBuildableFactory>(Factories);
                for (AFGBuildableFactory* Factory : Factories)
                {
                    if (IsValid(Factory))
                    {
                        UniqueActors.Add(Factory);
                    }
                }
                Queue.Reserve(UniqueActors.Num());
                for (AActor* Actor : UniqueActors)
                {
                    Queue.Add(Actor);
                }
                return true;
            }

            virtual void ProcessItem(UObject* Item) override
            {
                AActor* Actor = Cast<AActor>(Item);
                if (!IsValid(Actor))
                {
                    return;
                }

                // Collect every UFGPipeConnectionComponent on this actor once.
                TInlineComponentArray<UFGPipeConnectionComponent*> PipeConns;
                Actor->GetComponents(PipeConns);

                int32 FirstNetworkID = INDEX_NONE;
                TSubclassOf<UFGItemDescriptor> FirstFluid = nullptr;
                for (const UFGPipeConnectionComponent* Conn : PipeConns)
                {
                    if (!IsValid(Conn))
                    {
                        continue;
                    }
                    const int32 NetID = Conn->GetPipeNetworkID();
                    if (FirstNetworkID == INDEX_NONE && NetID != INDEX_NONE)
                    {
                        FirstNetworkID = NetID;
                    }
                    if (!FirstFluid)
                    {
                        FirstFluid = Conn->GetFluidDescriptor();
                    }

                    FConnectionRow Row;
                    Row.Id = ConnectionIdOf(Conn);
                    Row.OwnerID = Actor->GetName();
                    Row.OwnerClass = ClassNameOf(Actor->GetClass());
                    Row.Z = SafeNumber(Conn->GetConnectorLocation().Z);
                    Row.Direction = PipeConnectionTypeToString(Conn->GetPipeConnectionType());
                    Row.NetworkID = NetID;
                    if (const UFGPipeConnectionComponentBase* Other = Conn->GetConnection())
                    {
                        Row.ConnectedTo = ConnectionIdOf(Other);
                        if (const AActor* OtherOwner = Other->GetOwner())
                        {
                            Row.ConnectedOwnerID = OtherOwner->GetName();
                        }
                    }
                    Connections.Add(Row, &WriteConnection);
                }

                if (const AFGBuildablePipeline* Pipe = Cast<AFGBuildablePipeline>(Actor))
                {
                    FPipeRow Row;
                    Row.ID = Pipe->GetName();
                    Row.ClassName = ClassNameOf(Pipe->GetClass());
                    Row.NetworkID = FirstNetworkID;
                    const TSubclassOf<UFGItemDescriptor> Fluid = Pipe->GetFluidDescriptor() ? Pipe->GetFluidDescriptor() : FirstFluid;
                    if (Fluid)
                    {
                        RecordFluid(Fluid);
                        Row.FluidClass = ClassNameOf(Fluid);
                    }
                    // Headers give flow in m3/s; convert to m3/min (* 60).
                    Row.FlowLimit = SafeNumber(Pipe->GetFlowLimit() * 60.0);
                    Row.IndicatorFlow = SafeNumber(Pipe->GetIndicatorFlow() * 60.0);
                    Pipes.Add(Row, &WritePipe);
                }
                else if (const AFGBuildablePipelinePump* Pump = Cast<AFGBuildablePipelinePump>(Actor))
                {
                    FPumpRow Row;
                    Row.ID = Pump->GetName();
                    Row.Name = Pump->mDisplayName.ToString();
                    Row.ClassName = ClassNameOf(Pump->GetClass());
                    Row.Location = Pump->GetActorLocation();
                    Row.NetworkID = FirstNetworkID;
                    if (FirstFluid)
                    {
                        RecordFluid(FirstFluid);
                        Row.FluidClass = ClassNameOf(FirstFluid);
                    }
                    Row.DesignHeadLift = SafeNumber(Pump->GetDesignHeadLift());
                    Row.MaxHeadLift = SafeNumber(Pump->GetMaxHeadLift());
                    Row.IndicatorHeadLift = SafeNumber(Pump->GetIndicatorHeadLift());
                    // Headers give flow in m3/s; convert to m3/min (* 60).
                    Row.IndicatorFlow = SafeNumber(Pump->GetIndicatorFlow() * 60.0);

                    if (const UFGPowerInfoComponent* PowerInfo = Pump->GetPowerInfo())
                    {
                        Row.bPowered = PowerInfo->HasPower();
                        if (const UFGPowerCircuit* Circuit = PowerInfo->GetPowerCircuit())
                        {
                            Row.CircuitID = Circuit->GetCircuitID();
                        }
                    }
                    Pumps.Add(Row, &WritePump);
                }
                else if (const AFGBuildablePipeReservoir* Buffer = Cast<AFGBuildablePipeReservoir>(Actor))
                {
                    FBufferRow Row;
                    Row.ID = Buffer->GetName();
                    Row.Name = Buffer->mDisplayName.ToString();
                    Row.ClassName = ClassNameOf(Buffer->GetClass());
                    Row.Location = Buffer->GetActorLocation();
                    Row.NetworkID = FirstNetworkID;
                    const TSubclassOf<UFGItemDescriptor> Fluid = Buffer->GetFluidDescriptor() ? Buffer->GetFluidDescriptor() : FirstFluid;
                    if (Fluid)
                    {
                        RecordFluid(Fluid);
                        Row.FluidClass = ClassNameOf(Fluid);
                    }
                    Row.Content = SafeNumber(Buffer->GetFluidContent());
                    Row.Capacity = SafeNumber(Buffer->GetFluidContentMax());
                    // Headers give fill/drain in m3/s; convert to m3/min (* 60).
                    Row.FlowFill = SafeNumber(Buffer->GetFlowFill() * 60.0);
                    Row.FlowDrain = SafeNumber(Buffer->GetFlowDrain() * 60.0);
                    Buffers.Add(Row, &WriteBuffer);
                }
            }

            static void WriteBuffer(FCompactJsonWriter* Writer, const FBufferRow& Buf)
            {
                Writer->WriteObjectStart();
                Writer->WriteValue(TEXT("ID"), Buf.ID);
                WriteNullableString(*Writer, TEXT("Name"), Buf.Name);
                Writer->WriteValue(TEXT("ClassName"), Buf.ClassName);
                WriteLocationXYZ(*Writer, TEXT("location"), Buf.Location);
                Writer->WriteValue(TEXT("NetworkID"), Buf.NetworkID);
                WriteNullableString(*Writer, TEXT("FluidClass"), Buf.FluidClass);
                Writer->WriteValue(TEXT("Content"), Buf.Content);
                Writer->WriteValue(TEXT("Capacity"), Buf.Capacity);
                Writer->WriteValue(TEXT("FlowFill"), Buf.FlowFill);
                Writer->WriteValue(TEXT("FlowDrain"), Buf.FlowDrain);
                Writer->WriteObjectEnd();
            }

            static void WritePump(FCompactJsonWriter* Writer, const FPumpRow& Pump)
            {
                Writer->WriteObjectStart();
                Writer->WriteValue(TEXT("ID"), Pump.ID);
                WriteNullableString(*Writer, TEXT("Name"), Pump.Name);
                Writer->WriteValue(TEXT("ClassName"), Pump.ClassName);
                WriteLocationXYZ(*Writer, TEXT("location"), Pump.Location);
                Writer->WriteValue(TEXT("NetworkID"), Pump.NetworkID);
                WriteNullableString(*Writer, TEXT("FluidClass"), Pump.FluidClass);
                Writer->WriteValue(TEXT("DesignHeadLift"), Pump.DesignHeadLift);
                Writer->WriteValue(TEXT("MaxHeadLift"), Pump.MaxHeadLift);
                Writer->WriteValue(TEXT("IndicatorHeadLift"), Pump.IndicatorHeadLift);
                Writer->WriteValue(TEXT("IndicatorFlow"), Pump.IndicatorFlow);
                Writer->WriteValue(TEXT("Powered"), Pump.bPowered);
                Writer->WriteValue(TEXT("CircuitID"), Pump.CircuitID);
                Writer->WriteObjectEnd();
            }

            static void WritePipe(FCompactJsonWriter* Writer, const FPipeRow& Pipe)
            {
                Writer->WriteObjectStart();
                Writer->WriteValue(TEXT("ID"), Pipe.ID);
                Writer->WriteValue(TEXT("ClassName"), Pipe.ClassName);
                Writer->WriteValue(TEXT("NetworkID"), Pipe.NetworkID);
                WriteNullableString(*Writer, TEXT("FluidClass"), Pipe.FluidClass);
                Writer->WriteValue(TEXT("FlowLimit"), Pipe.FlowLimit);
                Writer->WriteValue(TEXT("IndicatorFlow"), Pipe.IndicatorFlow);
                Writer->WriteObjectEnd();
            }

            static void WriteConnection(FCompactJsonWriter* Writer, const FConnectionRow& Conn)
            {
                Writer->WriteObjectStart();
                Writer->WriteValue(TEXT("Id"), Conn.Id);
                Writer->WriteValue(TEXT("OwnerID"), Conn.OwnerID);
                Writer->WriteValue(TEXT("OwnerClass"), Conn.OwnerClass);
                Writer->WriteValue(TEXT("Z"), Conn.Z);
                Writer->WriteValue(TEXT("Direction"), Conn.Direction);
                Writer->WriteValue(TEXT("NetworkID"), Conn.NetworkID);
                WriteNullableString(*Writer, TEXT("ConnectedTo"), Conn.ConnectedTo);
                WriteNullableString(*Writer, TEXT("ConnectedOwnerID"), Conn.ConnectedOwnerID);
                Writer->WriteObjectEnd();
            }

            virtual FUtf8String FinishCopy() override
            {
                FString Out;
                TSharedRef<FCompactJsonWriter> Writer = TJsonWriterFactory<TCHAR, TCondensedJsonPrintPolicy<TCHAR>>::Create(&Out);
                Writer->WriteObjectStart();

                TArray<TSubclassOf<UFGItemDescriptor>> FluidList = SeenFluids.Array();
                FluidList.Sort([](const TSubclassOf<UFGItemDescriptor>& A, const TSubclassOf<UFGItemDescriptor>& B)
                {
                    return ClassNameOf(A) < ClassNameOf(B);
                });

                Writer->WriteArrayStart(TEXT("Fluids"));
                for (const TSubclassOf<UFGItemDescriptor>& Fluid : FluidList)
                {
                    const EResourceForm Form = UFGItemDescriptor::GetForm(Fluid);
                    const FColor Color = (Form == EResourceForm::RF_GAS)
                        ? UFGItemDescriptor::GetGasColor(Fluid)
                        : UFGItemDescriptor::GetFluidColor(Fluid);
                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("ClassName"), ClassNameOf(Fluid));
                    WriteNullableString(*Writer, TEXT("Name"), ItemNameOf(Fluid));
                    Writer->WriteValue(TEXT("Form"), ResourceFormToString(Form));
                    Writer->WriteValue(TEXT("Color"), ColorToHex(Color));
                    Writer->WriteObjectEnd();
                }
                Writer->WriteArrayEnd();

                Writer->WriteArrayStart(TEXT("Networks"));
                for (const FFluidNetworkRow& Net : Networks)
                {
                    Writer->WriteObjectStart();
                    Writer->WriteValue(TEXT("NetworkID"), Net.NetworkID);
                    WriteNullableString(*Writer, TEXT("FluidClass"), Net.FluidClass);
                    WriteNullableString(*Writer, TEXT("Form"), Net.Form);
                    Writer->WriteObjectEnd();
                }
                Writer->WriteArrayEnd();

                Writer->WriteObjectEnd();
                Writer->Close();

                // The four long lists are already text: put them in before the closing brace.
                Out.LeftChopInline(1);
                FUtf8String Json(Out);
                const auto AppendRows = [&Json](const UTF8CHAR* Key, FJsonRows& Rows)
                {
                    const FUtf8String Text = Rows.Take();
                    Json.Append(Key);
                    Json.Append(Text);
                };
                AppendRows(UTF8TEXT(",\"Buffers\":"), Buffers);
                AppendRows(UTF8TEXT(",\"Pumps\":"), Pumps);
                AppendRows(UTF8TEXT(",\"Pipes\":"), Pipes);
                AppendRows(UTF8TEXT(",\"Connections\":"), Connections);
                Json.Append(UTF8TEXT("}"));
                ResetWorkBuffers();
                return Json;
            }

            TSet<TSubclassOf<UFGItemDescriptor>> SeenFluids;
            TArray<FFluidNetworkRow> Networks;
            FJsonRows Buffers;
            FJsonRows Pumps;
            FJsonRows Pipes;
            FJsonRows Connections;
        };
    }

    TUniquePtr<ISlicedJob> CreateFluidsJob()
    {
        return MakeUnique<FFluidsSlicedJob>();
    }
}
