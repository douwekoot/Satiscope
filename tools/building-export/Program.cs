// Exports the machine models of the installed game (smelters, constructors, miners, generators, storage ...) as glTF
// binaries, one per building class, plus index.json. Local use only: the models are game art (Coffee Stain Studios),
// stay in your own Satiscope folder and are never committed or shipped. The app ships this program as an exe
// (scripts/build-extractor.js) and runs it in the background (src/gamemodels.js).
// Usage: dotnet run --project tools/building-export -- <Paks folder> <output folder> [--list] [--dump <Build_Name>] [--only <regex>]
using System.Text.Json;
using System.Text.RegularExpressions;
using CUE4Parse.Encryption.Aes;
using CUE4Parse.FileProvider;
using CUE4Parse.UE4.Assets.Exports;
using CUE4Parse.UE4.Objects.Engine;
using CUE4Parse.UE4.Objects.UObject;
using CUE4Parse.UE4.Objects.Core.Math;
using CUE4Parse.UE4.Assets.Exports.StaticMesh;
using CUE4Parse_Conversion.Meshes;
using CUE4Parse.UE4.Versions;
using CUE4Parse_Conversion;
using CUE4Parse_Conversion.Exporters;
using CUE4Parse_Conversion.Options;

if (args.Length < 2) { Console.Error.WriteLine("Usage: building-export <Paks folder> <output folder> [--list] [--dump <Build_Name>] [--only <regex>]"); return 2; }
bool list = args.Contains("--list");
string dump = ArgOf("--dump");
// The same buildings src/flowgraph.js treats as machines, extractors, generators and storage.
var wanted = new Regex(ArgOf("--only") ?? "^Build_(Smelter|Foundry|Constructor|Assembler|Manufacturer|OilRefinery|Packager|Blender|HadronCollider|QuantumEncoder|Converter|Miner|OilPump|WaterPump|FrackingExtractor|Generator(?!GeoThermal)|Storage(Container|Integrated|Player)|CentralStorage|IndustrialTank|PipeStorageTank|ResourceSink)", RegexOptions.IgnoreCase);

if (!OodleNative.TryLoad()) return 3; // src/gamemodels.js tries again later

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
    foreach (var e in pkg.GetExports())
    {
        Console.WriteLine($"{e.ExportType,-34} {e.Name}");
        if (args.Contains("--props") && (e.ExportType.Contains("Mesh") || e.ExportType == "SceneComponent" || e.ExportType == "FGFactoryLegsComponent"))
            Console.WriteLine(Newtonsoft.Json.JsonConvert.SerializeObject(e, Newtonsoft.Json.Formatting.Indented));
    }
    return 0;
}

var outDir = Path.GetFullPath(args[1]);
Directory.CreateDirectory(outDir);
var models = new SortedDictionary<string, object>();
var failed = new List<string>();
foreach (var (path, name) in found)
{
    try
    {
        var pkg = provider.LoadPackage(path + ".uasset");
        var parts = new List<(float[] pos, float[] nor, uint[] idx)>();
        foreach (var e in pkg.GetExports())
        {
            if (e.Name.Contains("Cable", StringComparison.OrdinalIgnoreCase) || e.Name.Contains("Wire", StringComparison.OrdinalIgnoreCase)) continue;
            var smRef = e.GetOrDefault<FPackageIndex>("StaticMesh");
            var sm = smRef?.Load<UStaticMesh>();
            // Smoke, steam and light planes are effects, not building: the fuel generator's smoke plane is 95 m high.
            if (sm != null && System.Text.RegularExpressions.Regex.IsMatch(sm.Name, "Smoke|Steam|Fog|Plane|Beam|Glow|Cone", RegexOptions.IgnoreCase)) continue;
            if (sm == null || !sm.TryConvert(out var cm) || cm.LODs.Count == 0) continue;
            // The map shows hundreds of machines at once: take the cheapest level of detail that still has a real shape
            // (at least 1500 triangles; the lowest levels are boxes), else the richest one.
            var lod = cm.LODs.Where(l => l.Indices != null && l.Indices.Length / 3 >= 1500).OrderBy(l => l.Indices.Length).FirstOrDefault()
                      ?? cm.LODs.OrderByDescending(l => l.Indices?.Length ?? 0).First();
            var idx = new List<uint>();
            var ib = lod.Indices;
            if (ib == null) continue;
            for (int i = 0; i < ib.Length; i++) idx.Add((uint)ib[i]);
            var loc = e.GetOrDefault<FVector>("RelativeLocation");
            var rot = e.GetOrDefault<FRotator>("RelativeRotation");
            var scl = e.GetOrDefault<FVector>("RelativeScale3D", new FVector(1, 1, 1));
            var q = rot.Quaternion();
            var pos = new float[lod.Vertices.Length * 3];
            var nor = new float[lod.Vertices.Length * 3];
            for (int i = 0; i < lod.Vertices.Length; i++)
            {
                var v = lod.Vertices[i];
                var p = q.RotateVector(new FVector(v.Position.X * scl.X, v.Position.Y * scl.Y, v.Position.Z * scl.Z)) + loc;
                var n = q.RotateVector(new FVector(v.Normal.X, v.Normal.Y, v.Normal.Z));
                // Unreal: X forward, Y right, Z up, left handed, centimetres. glTF: right handed, Y up, metres. (x, z, y), winding flipped below.
                pos[i * 3] = (float)p.X * 0.01f; pos[i * 3 + 1] = (float)p.Z * 0.01f; pos[i * 3 + 2] = (float)p.Y * 0.01f;
                nor[i * 3] = (float)n.X; nor[i * 3 + 1] = (float)n.Z; nor[i * 3 + 2] = (float)n.Y;
            }
            if (args.Contains("--verbose"))
            {
                float mnx = 1e9f, mxx = -1e9f, mny = 1e9f, mxy = -1e9f, mnz = 1e9f, mxz = -1e9f;
                for (int i = 0; i < pos.Length; i += 3) { mnx = Math.Min(mnx, pos[i]); mxx = Math.Max(mxx, pos[i]); mny = Math.Min(mny, pos[i + 1]); mxy = Math.Max(mxy, pos[i + 1]); mnz = Math.Min(mnz, pos[i + 2]); mxz = Math.Max(mxz, pos[i + 2]); }
                Console.WriteLine($"    {e.Name} [{e.ExportType}] mesh {sm.Name} size {mxx - mnx:F1} x {mxy - mny:F1} x {mxz - mnz:F1} m, {lod.Vertices.Length} verts, {lod.Indices.Length / 3} tris of {cm.LODs.Count} LODs ({string.Join("/", cm.LODs.Select(l => l.Indices.Length / 3))}), at {loc.X:F0},{loc.Y:F0},{loc.Z:F0} scale {scl.X:F2},{scl.Y:F2},{scl.Z:F2}");
            }
            var ia = idx.ToArray();
            for (int i = 0; i + 2 < ia.Length; i += 3) (ia[i + 1], ia[i + 2]) = (ia[i + 2], ia[i + 1]);
            parts.Add((pos, nor, ia));
        }
        if (parts.Count == 0) { failed.Add($"{name}: no static meshes"); continue; }
        var glb = Path.Combine(outDir, name + ".glb");
        WriteGlb(glb, parts);
        models[name + "_C"] = new { file = name + ".glb", bytes = new FileInfo(glb).Length };
        Console.WriteLine($"  {name}  {parts.Count} meshes  {new FileInfo(glb).Length / 1024} KB");
    }
    catch (Exception e) { failed.Add($"{name}: {e.Message}"); }
}
if (Directory.Exists(Path.Combine(outDir, "_stage"))) Directory.Delete(Path.Combine(outDir, "_stage"), true);
File.WriteAllText(Path.Combine(outDir, "index.json"), JsonSerializer.Serialize(new { version = 1, models }, new JsonSerializerOptions { WriteIndented = true }));
Console.WriteLine($"Exported {models.Count} of {found.Count} to {outDir}.");
foreach (var f in failed) Console.Error.WriteLine("  failed: " + f);
return models.Count > 0 ? 0 : 1;

string ArgOf(string flag) { var i = Array.IndexOf(args, flag); return i >= 0 && i + 1 < args.Length ? args[i + 1] : null; }

static void WriteGlb(string file, List<(float[] pos, float[] nor, uint[] idx)> parts)
{
    // One binary buffer; per part: positions, normals, indices. One mesh with one primitive per part.
    var bin = new MemoryStream();
    var views = new List<object>(); var accs = new List<object>(); var prims = new List<object>();
    void Pad() { while (bin.Length % 4 != 0) bin.WriteByte(0); }
    foreach (var (pos, nor, idx) in parts)
    {
        Pad(); long o = bin.Length; foreach (var f in pos) bin.Write(BitConverter.GetBytes(f));
        views.Add(new { buffer = 0, byteOffset = o, byteLength = pos.Length * 4, target = 34962 });
        float[] mn = { float.MaxValue, float.MaxValue, float.MaxValue }, mx = { float.MinValue, float.MinValue, float.MinValue };
        for (int i = 0; i < pos.Length; i++) { mn[i % 3] = Math.Min(mn[i % 3], pos[i]); mx[i % 3] = Math.Max(mx[i % 3], pos[i]); }
        accs.Add(new { bufferView = views.Count - 1, componentType = 5126, count = pos.Length / 3, type = "VEC3", min = mn, max = mx });
        int pa = accs.Count - 1;
        Pad(); o = bin.Length; foreach (var f in nor) bin.Write(BitConverter.GetBytes(f));
        views.Add(new { buffer = 0, byteOffset = o, byteLength = nor.Length * 4, target = 34962 });
        accs.Add(new { bufferView = views.Count - 1, componentType = 5126, count = nor.Length / 3, type = "VEC3" });
        int na = accs.Count - 1;
        Pad(); o = bin.Length; foreach (var i in idx) bin.Write(BitConverter.GetBytes(i));
        views.Add(new { buffer = 0, byteOffset = o, byteLength = idx.Length * 4, target = 34963 });
        accs.Add(new { bufferView = views.Count - 1, componentType = 5125, count = idx.Length, type = "SCALAR" });
        prims.Add(new { attributes = new { POSITION = pa, NORMAL = na }, indices = accs.Count - 1, mode = 4 });
    }
    Pad();
    var json = JsonSerializer.Serialize(new
    {
        asset = new { version = "2.0", generator = "satiscope building-export" },
        scene = 0, scenes = new[] { new { nodes = new[] { 0 } } }, nodes = new[] { new { mesh = 0 } },
        meshes = new[] { new { primitives = prims } }, accessors = accs, bufferViews = views, buffers = new[] { new { byteLength = bin.Length } }
    });
    var jb = System.Text.Encoding.UTF8.GetBytes(json); var pad = (4 - jb.Length % 4) % 4;
    using var w = new BinaryWriter(File.Create(file));
    w.Write(0x46546C67u); w.Write(2u); w.Write((uint)(12 + 8 + jb.Length + pad + 8 + bin.Length));
    w.Write((uint)(jb.Length + pad)); w.Write(0x4E4F534Au); w.Write(jb); for (int i = 0; i < pad; i++) w.Write((byte)0x20);
    w.Write((uint)bin.Length); w.Write(0x004E4942u); w.Write(bin.ToArray());
}
