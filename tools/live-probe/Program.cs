// Read-only probe: can live factory data be read from the running game without a mod?
// The process is opened with read and query rights only. Nothing is written or injected. It runs once and exits.
// Every offset comes from the game's own PDB files.
// Usage: dotnet run -c Release > probe.txt                counts and one reading of sample objects
//        dotnet run -c Release -- live 30 > live.txt       reads again every second for 30 s and says what changed
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

var proc = Process.GetProcesses().FirstOrDefault(p => p.ProcessName.StartsWith("FactoryGame") && p.ProcessName.EndsWith("Shipping"));
if (proc == null) { Console.WriteLine("Game is not running."); return; }
var h = Native.OpenProcess(0x0400 | 0x0010, false, proc.Id); // QUERY_INFORMATION | VM_READ
if (h == 0) { Console.WriteLine($"OpenProcess failed: {Marshal.GetLastWin32Error()}"); return; }
var clock = Stopwatch.StartNew();
var mods = proc.Modules.Cast<ProcessModule>().ToList();
var core = Pdb.Load(mods, "-Core-");
var uobj = Pdb.Load(mods, "-CoreUObject-");
if (core == null || uobj == null) return;

long Ptr(long a) { var b = Read(a, 8); return b == null ? 0 : BitConverter.ToInt64(b); }
int I32(long a) { var b = Read(a, 4); return b == null ? 0 : BitConverter.ToInt32(b); }
byte[] Read(long a, int n)
{
    var b = new byte[n];
    return a > 0x10000 && Native.ReadProcessMemory(h, (nint)a, b, n, out var got) && got == n ? b : null;
}

long array = uobj.Address("GUObjectArray"), names = core.Address("NamePoolData");
if (array == 0 || names == 0) { Console.WriteLine($"Symbols missing: GUObjectArray={array:X} NamePoolData={names:X}"); return; }
int objObjects = uobj.Offset("FUObjectArray", "ObjObjects");
int chunks = uobj.Offset("FChunkedFixedUObjectArray", "Objects"), num = uobj.Offset("FChunkedFixedUObjectArray", "NumElements");
int itemSize = uobj.Size("FUObjectItem"), itemObj = uobj.Offset("FUObjectItem", "Object");
if (itemObj < 0) itemObj = 0; // newer engines pack the pointer in the first field
int oClass = uobj.Offset("UObjectBase", "ClassPrivate"), oName = uobj.Offset("UObjectBase", "NamePrivate");
int oSuper = uobj.Offset("UStruct", "SuperStruct"), oProps = uobj.Offset("UStruct", "ChildProperties");
int oNext = uobj.Offset("FField", "Next"), oFName = uobj.Offset("FField", "NamePrivate"), oFClass = uobj.Offset("FField", "ClassPrivate");
int oAt = uobj.Offset("FProperty", "Offset_Internal");
int blocks = core.Offset("FNamePool", "Entries") + core.Offset("FNameEntryAllocator", "Blocks");
Console.WriteLine($"offsets: items={objObjects}+{chunks}/{num} item={itemSize}/{itemObj} class={oClass} name={oName} super={oSuper} props={oProps} field={oNext}/{oFName}/{oFClass} at={oAt} blocks={blocks}");

var nameCache = new Dictionary<int, string>();
string Name(long fnameAddr)
{
    int id = I32(fnameAddr);
    if (nameCache.TryGetValue(id, out var s)) return s;
    long entry = Ptr(names + blocks + 8L * (id >>> 16)) + 2L * (id & 0xFFFF);
    var head = Read(entry, 2);
    if (head == null) return "?";
    int v = BitConverter.ToUInt16(head), len = v >> 6; bool wide = (v & 1) != 0;
    var chars = Read(entry + 2, wide ? len * 2 : len);
    return nameCache[id] = chars == null ? "?" : (wide ? Encoding.Unicode : Encoding.Latin1).GetString(chars);
}
string ObjName(long o) => o == 0 ? "-" : Name(o + oName);

// reflected properties of a class and its parents: name -> (type, offset)
var classes = new Dictionary<long, (HashSet<string> chain, Dictionary<string, (string type, int at)> props)>();
(HashSet<string> chain, Dictionary<string, (string type, int at)> props) Info(long cls)
{
    if (classes.TryGetValue(cls, out var c)) return c;
    var chain = new HashSet<string>(); var props = new Dictionary<string, (string, int)>();
    for (long s = cls, depth = 0; s != 0 && depth < 32; s = Ptr(s + oSuper), depth++)
    {
        chain.Add(ObjName(s));
        for (long f = Ptr(s + oProps), n = 0; f != 0 && n < 2000; f = Ptr(f + oNext), n++)
            props.TryAdd(Name(f + oFName), (Name(Ptr(f + oFClass)), I32(f + oAt)));
    }
    return classes[cls] = (chain, props);
}

long items = array + objObjects;
int count = I32(items + num);
long table = Ptr(items + chunks);
Console.WriteLine($"objects: {count}");
var wanted = new[] { "FGBuildableManufacturer", "FGBuildableResourceExtractor", "FGBuildableGenerator", "FGPowerCircuit", "FGPowerInfoComponent", "FGTrain", "FGCharacterPlayer", "FGRailroadVehicle", "FGWheeledVehicle", "FGDroneVehicle" };
var found = wanted.ToDictionary(w => w, _ => new List<long>());
for (int chunk = 0; chunk * 65536 < count; chunk++)
{
    int n = Math.Min(65536, count - chunk * 65536);
    var data = Read(Ptr(table + 8L * chunk), n * itemSize);
    if (data == null) continue;
    for (int i = 0; i < n; i++)
    {
        long o = BitConverter.ToInt64(data, i * itemSize + itemObj);
        if (o == 0) continue;
        long cls = Ptr(o + oClass);
        if (cls == 0 || ObjName(o).StartsWith("Default__")) continue;
        var chain = Info(cls).chain;
        foreach (var w in wanted) if (chain.Contains(w)) found[w].Add(o);
    }
}

if (args.Length > 0 && args[0] == "live") { Live(args.Length > 1 ? int.Parse(args[1]) : 30); return; }

foreach (var (kind, list) in found)
{
    Console.WriteLine($"\n## {kind}: {list.Count}");
    foreach (var o in list.Take(5))
    {
        long cls = Ptr(o + oClass);
        Console.WriteLine($"{ObjName(o)} ({ObjName(cls)})");
        foreach (var (name, p) in Info(cls).props)
        {
            object value = p.type switch
            {
                "FloatProperty" => Read(o + p.at, 4) is { } f ? BitConverter.ToSingle(f) : null,
                "IntProperty" => I32(o + p.at),
                "ClassProperty" when name.Contains("Recipe") => ObjName(Ptr(o + p.at)),
                _ => null,
            };
            if (value != null) Console.WriteLine($"  {name} = {value}");
        }
    }
}
Console.WriteLine($"\ntook {clock.ElapsedMilliseconds} ms");

// Reads the same objects once a second. Nothing is scanned again, so the time of one pass is the cost of live updates.
void Live(int seconds)
{
    var engine = Pdb.Load(mods, "-Engine-");
    var game = Pdb.Load(mods, "-FactoryGame-");
    if (engine == null || game == null) return;
    int root = engine.Offset("AActor", "RootComponent"), place = engine.Offset("USceneComponent", "RelativeLocation");
    int stackSize = game.Size("FInventoryStack"), stackCount = game.Offset("FInventoryStack", "NumItems");

    string Value(long o, string name)
    {
        if (!Info(Ptr(o + oClass)).props.TryGetValue(name, out var p)) return null;
        if (p.type == "ByteProperty") return Read(o + p.at, 1) is { } b ? (b[0] / 255.0).ToString("0.###") : null;
        if (p.type == "FloatProperty") return Read(o + p.at, 4) is { } f ? BitConverter.ToSingle(f).ToString("0.###") : null;
        // an inventory component: add up its stacks
        long inv = Ptr(o + p.at);
        if (inv == 0 || stackSize <= 0 || !Info(Ptr(inv + oClass)).props.TryGetValue("mInventoryStacks", out var stacks)) return null;
        long data = Ptr(inv + stacks.at); int n = I32(inv + stacks.at + 8), total = 0;
        for (int i = 0; i < n && i < 200; i++) total += I32(data + i * (long)stackSize + stackCount);
        return total.ToString();
    }
    string Position(long o)
    {
        var b = Read(Ptr(o + root) + place, 24);
        return b == null ? null : $"{BitConverter.ToDouble(b, 0):0}/{BitConverter.ToDouble(b, 8):0}/{BitConverter.ToDouble(b, 16):0}";
    }

    var watch = new (string kind, string[] values)[]
    {
        ("FGBuildableManufacturer", new[] { "mCurrentManufacturingProgress", "mCurrentProductivity", "mInputInventory", "mOutputInventory" }),
        ("FGBuildableResourceExtractor", new[] { "mCurrentExtractProgress", "mCurrentProductivity", "mOutputInventory" }),
        ("FGBuildableGenerator", new[] { "mLoadPercentage", "mCurrentProductivity" }),
        ("FGPowerCircuit", new[] { "mPowerProduced", "mPowerConsumed" }),
        ("FGCharacterPlayer", new[] { "position" }),
        ("FGRailroadVehicle", new[] { "position" }),
        ("FGWheeledVehicle", new[] { "position" }),
        ("FGDroneVehicle", new[] { "position" }),
    };
    var targets = watch.SelectMany(w => found[w.kind].SelectMany(o => w.values.Select(v => (w.kind, o, name: v)))).ToList();
    var series = targets.Select(_ => new List<string>()).ToList();
    var passes = new List<double>();
    for (int second = 0; second <= seconds; second++)
    {
        var pass = Stopwatch.StartNew();
        for (int i = 0; i < targets.Count; i++)
            series[i].Add((targets[i].name == "position" ? Position(targets[i].o) : Value(targets[i].o, targets[i].name)) ?? "?");
        passes.Add(pass.Elapsed.TotalMilliseconds);
        if (second < seconds) Thread.Sleep(Math.Max(0, 1000 - (int)pass.ElapsedMilliseconds));
    }
    Console.WriteLine($"\n{targets.Count} values, {seconds} s, one pass {passes.Average():0} ms (slowest {passes.Max():0} ms)");
    foreach (var group in targets.Select((t, i) => (t, s: series[i])).GroupBy(x => (x.t.kind, x.t.name)))
    {
        var moved = group.Where(x => x.s.Distinct().Count() > 1).ToList();
        Console.WriteLine($"{group.Key.kind}.{group.Key.name}: {moved.Count} of {group.Count()} changed, {group.Count(x => x.s.Contains("?"))} unread");
        foreach (var x in moved.Take(3)) Console.WriteLine($"  {ObjName(x.t.o)}: {string.Join(" ", x.s.Take(12))}");
    }
    Console.WriteLine("If nothing changed at all, check that the game is not paused.");
}

class Pdb
{
    static nint next = 1;
    nint id; ulong baseAddr;

    public static Pdb Load(List<ProcessModule> mods, string part)
    {
        var m = mods.FirstOrDefault(x => x.ModuleName.Contains(part) && x.ModuleName.EndsWith(".dll"));
        if (m == null) { Console.WriteLine($"Module {part} not found. Loaded: {string.Join(", ", mods.Take(20).Select(x => x.ModuleName))}"); return null; }
        var p = new Pdb { id = next++ };
        Native.SymSetOptions(0x2 | 0x200); // UNDNAME | FAIL_CRITICAL_ERRORS
        Native.SymInitialize(p.id, Path.GetDirectoryName(m.FileName), false);
        p.baseAddr = Native.SymLoadModuleEx(p.id, 0, m.FileName, null, (ulong)m.BaseAddress, (uint)m.ModuleMemorySize, 0, 0);
        if (p.baseAddr == 0) { Console.WriteLine($"No symbols for {m.ModuleName}: {Marshal.GetLastWin32Error()}"); return null; }
        return p;
    }

    // SYMBOL_INFO is 88 bytes before its name; TypeIndex at 4, Size at 28, Address at 56, MaxNameLen at 80.
    byte[] Symbol(string name, bool type)
    {
        var buf = new byte[88 + 2048];
        BitConverter.GetBytes(88).CopyTo(buf, 0);
        BitConverter.GetBytes(2000).CopyTo(buf, 80);
        bool ok = type ? Native.SymGetTypeFromName(id, baseAddr, name, buf) : Native.SymFromName(id, name, buf);
        return ok ? buf : null;
    }

    public long Address(string name) => Symbol(name, false) is { } s ? BitConverter.ToInt64(s, 56) : 0;
    public int Size(string type) => Symbol(type, true) is { } s ? BitConverter.ToInt32(s, 28) : 0;

    public int Offset(string type, string member)
    {
        if (Symbol(type, true) is { } s)
        {
            uint t = BitConverter.ToUInt32(s, 4);
            Native.SymGetTypeInfo(id, baseAddr, t, 13, out uint n); // CHILDRENCOUNT
            var ids = new uint[n + 2]; ids[0] = n;
            Native.SymGetTypeInfo(id, baseAddr, t, 7, ids); // FINDCHILDREN
            foreach (var child in ids.Skip(2))
            {
                if (!Native.SymGetTypeInfo(id, baseAddr, child, 1, out nint text)) continue; // SYMNAME
                var found = Marshal.PtrToStringUni(text);
                Native.LocalFree(text);
                if (found == member && Native.SymGetTypeInfo(id, baseAddr, child, 10, out uint at)) return (int)at; // OFFSET
            }
        }
        Console.WriteLine($"missing: {type}.{member}");
        return -1;
    }
}

static class Native
{
    [DllImport("kernel32", SetLastError = true)] public static extern nint OpenProcess(uint access, bool inherit, int pid);
    [DllImport("kernel32", SetLastError = true)] public static extern bool ReadProcessMemory(nint h, nint at, byte[] buf, nint size, out nint got);
    [DllImport("kernel32")] public static extern nint LocalFree(nint p);
    [DllImport("dbghelp")] public static extern uint SymSetOptions(uint o);
    [DllImport("dbghelp", CharSet = CharSet.Ansi)] public static extern bool SymInitialize(nint h, string path, bool invade);
    [DllImport("dbghelp", CharSet = CharSet.Ansi, SetLastError = true)] public static extern ulong SymLoadModuleEx(nint h, nint file, string image, string module, ulong baseAddr, uint size, nint data, uint flags);
    [DllImport("dbghelp", CharSet = CharSet.Ansi)] public static extern bool SymFromName(nint h, string name, byte[] info);
    [DllImport("dbghelp", CharSet = CharSet.Ansi)] public static extern bool SymGetTypeFromName(nint h, ulong baseAddr, string name, byte[] info);
    [DllImport("dbghelp")] public static extern bool SymGetTypeInfo(nint h, ulong mod, uint type, int what, out uint value);
    [DllImport("dbghelp")] public static extern bool SymGetTypeInfo(nint h, ulong mod, uint type, int what, out nint value);
    [DllImport("dbghelp")] public static extern bool SymGetTypeInfo(nint h, ulong mod, uint type, int what, [In, Out] uint[] value);
}
