// The game's files are Oodle compressed. Satiscope ships no Oodle code: the first run downloads Epic's library, as
// built from the Unreal Engine source by github.com/WorkingRobot/OodleUE, and keeps it in your Satiscope folder.
// The build is pinned and only the file with this hash is ever loaded.
using System.IO.Compression;
using System.Security.Cryptography;
using CUE4Parse.Compression;

public static class OodleNative
{
    private const string Url = "https://github.com/WorkingRobot/OodleUE/releases/download/2026-06-04-1357/clang-cl-x64-release.zip";
    private const string Entry = "bin/oodle-data-shared.dll";
    private const string Sha256 = "cba19529d0a3b5ec9c630e95652af01e123ae29a34a8a5f7507f5bcf23d9e82b";

    public static readonly string DefaultFile = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Satiscope", "oodle", "oodle-data-shared.dll");

    /// <summary>Gets the library if needed and makes CUE4Parse use it. False, with the reason on stderr, if it can't.</summary>
    public static bool TryLoad()
    {
        try
        {
            Fetch(DefaultFile);
            OodleHelper.Initialize(DefaultFile);
            return true;
        }
        catch (Exception e)
        {
            Console.Error.WriteLine($"Could not get the Oodle library: {e.Message}");
            return false;
        }
    }

    public static void Fetch(string file)
    {
        if (File.Exists(file) && Matches(File.ReadAllBytes(file))) return;
        using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(2) };
        using var zip = new ZipArchive(new MemoryStream(http.GetByteArrayAsync(Url).GetAwaiter().GetResult()));
        var bytes = new MemoryStream();
        using (var entry = (zip.GetEntry(Entry) ?? throw new InvalidDataException($"{Entry} is not in the download")).Open())
            entry.CopyTo(bytes);
        if (!Matches(bytes.ToArray())) throw new InvalidDataException("the download is not the expected file");
        Directory.CreateDirectory(Path.GetDirectoryName(file)!);
        var temp = $"{file}.{Environment.ProcessId}.tmp";
        File.WriteAllBytes(temp, bytes.ToArray());
        File.Move(temp, file, overwrite: true);
    }

    private static bool Matches(byte[] data) => Convert.ToHexString(SHA256.HashData(data)).Equals(Sha256, StringComparison.OrdinalIgnoreCase);
}
