// Reads the in-game world map (four 4096 px tiles, 8192 x 8192 together) from the installed game's own files and
// writes it as one JPEG. Local use only: the image is game art (Coffee Stain Studios) and is never committed.
// Usage: dotnet run --project tools/map-extract -- <Paks folder> <output.jpg>
using CUE4Parse.FileProvider;
using CUE4Parse.UE4.Versions;
using CUE4Parse.Encryption.Aes;
using CUE4Parse.UE4.Assets.Exports.Texture;
using CUE4Parse_Conversion.Textures;
using SkiaSharp;

if (args.Length < 2) { Console.Error.WriteLine("Usage: map-extract <Paks folder> <output.jpg>"); return 2; }
if (!OodleNative.TryLoad()) return 3;
var provider = new DefaultFileProvider(args[0], SearchOption.TopDirectoryOnly, false, new VersionContainer(EGame.GAME_UE5_6));
provider.Initialize();
provider.SubmitKey(new CUE4Parse.UE4.Objects.Core.Misc.FGuid(), new FAesKey(new byte[32])); // the game is not encrypted
const int T = 4096;
using var full = new SKBitmap(T * 2, T * 2);
using var canvas = new SKCanvas(full);
foreach (var (n, x, y) in new[] { ("0-0", 0, 0), ("1-0", 1, 0), ("0-1", 0, 1), ("1-1", 1, 1) })
{
    var path = $"FactoryGame/Content/FactoryGame/Interface/UI/Assets/MapTest/SlicedMap/Map_{n}";
    var tex = provider.LoadPackageObject<UTexture2D>($"{path}.Map_{n}");
    using var tile = tex.Decode(new CUE4Parse_Conversion.Options.ExportOptions())?.ToSkBitmap();
    if (tile == null) { Console.Error.WriteLine($"Could not decode tile {n}"); return 1; }
    canvas.DrawBitmap(tile, x * T, y * T);
}
using var img = SKImage.FromBitmap(full);
using var data = img.Encode(SKEncodedImageFormat.Jpeg, 88);
Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(args[1])));
File.WriteAllBytes(args[1], data.ToArray());
Console.WriteLine($"Saved {data.Size / 1e6:F1} MB to {args[1]}");
return 0;
