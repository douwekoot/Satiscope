using EpicGames.Core;
using UnrealBuildTool;

public class SatiscopeLink : ModuleRules
{
    public SatiscopeLink(ReadOnlyTargetRules Target) : base(Target)
    {
        PCHUsage = ModuleRules.PCHUsageMode.UseExplicitOrSharedPCHs;
        CppStandard = CppStandardVersion.Cpp20;
        DefaultBuildSettings = BuildSettingsVersion.Latest;

        PublicDependencyModuleNames.AddRange(new[] { "Core", "CoreUObject", "Engine", "HTTPServer", "FactoryGame" });
        PrivateDependencyModuleNames.AddRange(new[] { "Json" });

        // Keep the mod version in one place: SatiscopeLink.uplugin.
        var PluginFile = FileReference.Combine(new DirectoryReference(PluginDirectory!), "SatiscopeLink.uplugin");
        var Plugin = PluginDescriptor.FromFile(PluginFile);
        PrivateDefinitions.Add($"SATISCOPE_MOD_VERSION=\"{Plugin.VersionName}\"");
    }
}
