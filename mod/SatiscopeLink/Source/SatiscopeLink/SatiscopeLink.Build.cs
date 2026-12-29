using UnrealBuildTool;

public class SatiscopeLink : ModuleRules
{
    public SatiscopeLink(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = ModuleRules.PCHUsageMode.UseExplicitOrSharedPCHs;
        CppStandard = CppStandardVersion.Cpp20;
        DefaultBuildSettings = BuildSettingsVersion.Latest;

        PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "HTTPServer", "FactoryGame" });
    }
}
