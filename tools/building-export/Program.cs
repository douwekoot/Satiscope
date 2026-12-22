// Exports the machine models of the installed game (smelters, constructors, miners, generators, storage ...) as glTF
// binaries, one per building class, plus index.json. Local use only: the models are game art (Coffee Stain Studios),
// stay in your own Satiscope folder and are never committed or shipped.
// Usage: dotnet run --project tools/building-export -- <Paks folder> <output folder> [--list] [--dump <Build_Name>] [--only <regex>]
using System.Text.Json;
using System.Text.RegularExpressions;
using CUE4Parse.Encryption.Aes;
using CUE4Parse.FileProvider;
using CUE4Parse.UE4.Assets.Exports;
using CUE4Parse.UE4.Objects.Engine;
using CUE4Parse.UE4.Versions;
using CUE4Parse_Conversion;
using CUE4Parse_Conversion.Exporters;
using CUE4Parse_Conversion.Options;

if (args.Length < 2) { Console.Error.WriteLine("Usage: building-export <Paks folder> <output folder> [--list] [--dump <Build_Name>] [--only <regex>]"); return 2; }
bool list = args.Contains("--list");
string dump = ArgOf("--dump");
// The same buildings src/flowgraph.js treats as machines, extractors, generators and storage.
var wanted = new Regex(ArgOf("--only") ?? "^Build_(Smelter|Foundry|Constructor|Assembler|Manufacturer|OilRefinery|Packager|Blender|HadronCollider|QuantumEncoder|Converter|Miner|OilPump|WaterPump|FrackingExtractor|Generator(?!GeoThermal)|Storage(Container|Integrated|Player)|CentralStorage|IndustrialTank|PipeStorageTank|ResourceSink)", RegexOptions.IgnoreCase);

var provider = new DefaultFileProvider(args[0], SearchOption.TopDirectoryOnly, false, new VersionContainer(EGame.GAME_UE5_6));
provider.Initialize();
provider.SubmitKey(new CUE4Parse.UE4.Objects.Core.Misc.FGuid(), new FAesKey(new byte[32])); // the game is not encrypted

const string Root = "FactoryGame/Content/FactoryGame/Buildable/Factory/";
var found = provider.Files.Keys
    .Where(k => k.StartsWith(Root, StringComparison.OrdinalIgnoreCase) && k.EndsWith(".uasset", StringComparison.OrdinalIgnoreCase))
    .Select(k => (path: k[..^".uasset".Length], name: Path.GetFileNameWithoutExtension(k)))
    .Where(x => x.name.StartsWith("Build_", StringComparison.OrdinalIgnoreCase) && wanted.IsMatch(x.name))
    .OrderBy(x => x.name)
    .ToList();
Console.WriteLine($"{found.Count} building classes found.");
if (list) { foreach (var f in found) Console.WriteLine($"  {f.name}  {f.path}"); return 0; }

if (dump != null)
{
    // Every export of one package, to see where a building's meshes are.
    var one = found.FirstOrDefault(f => f.name.Equals(dump, StringComparison.OrdinalIgnoreCase));
    if (one.path == null) { Console.Error.WriteLine($"No class {dump}. Try --list."); return 1; }
    var pkg = provider.LoadPackage(one.path + ".uasset");
    foreach (var e in pkg.GetExports()) Console.WriteLine($"{e.ExportType,-34} {e.Name}");
    return 0;
}

var outDir = Path.GetFullPath(args[1]);
Directory.CreateDirectory(outDir);
var options = new ExportOptions(meshFormat: EMeshFormat.Gltf2, exportMaterials: false, exportMorphTargets: false);
var models = new SortedDictionary<string, object>();
var failed = new List<string>();
foreach (var (path, name) in found)
{
    try
    {
        var cls = provider.LoadPackageObject<UBlueprintGeneratedClass>($"{path}.{name}_C");
        var stage = Path.Combine(outDir, "_stage", name);
        if (Directory.Exists(stage)) Directory.Delete(stage, true);
        var session = new ExportSession(null);
        session.Add(new BlueprintExporter(cls));
        var results = await session.RunAsync(stage, options, null, CancellationToken.None);
        var file = results.SelectMany(r => r.DiskFilePaths ?? Array.Empty<string>()).FirstOrDefault(p => p.EndsWith(".glb", StringComparison.OrdinalIgnoreCase));
        if (file == null) { failed.Add($"{name}: no glb written ({string.Join("; ", results.Select(r => r.Error?.Message ?? "ok"))})"); continue; }
        File.Copy(file, Path.Combine(outDir, name + ".glb"), true);
        models[name + "_C"] = new { file = name + ".glb", bytes = new FileInfo(file).Length };
        Console.WriteLine($"  {name}  {new FileInfo(file).Length / 1024} KB");
    }
    catch (Exception e) { failed.Add($"{name}: {e.Message}"); }
}
if (Directory.Exists(Path.Combine(outDir, "_stage"))) Directory.Delete(Path.Combine(outDir, "_stage"), true);
File.WriteAllText(Path.Combine(outDir, "index.json"), JsonSerializer.Serialize(new { version = 1, models }, new JsonSerializerOptions { WriteIndented = true }));
Console.WriteLine($"Exported {models.Count} of {found.Count} to {outDir}.");
foreach (var f in failed) Console.Error.WriteLine("  failed: " + f);
return models.Count > 0 ? 0 : 1;

string ArgOf(string flag) { var i = Array.IndexOf(args, flag); return i >= 0 && i + 1 < args.Length ? args[i + 1] : null; }
