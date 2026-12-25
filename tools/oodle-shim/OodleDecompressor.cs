using System;

namespace OodleSharp;

/// <summary>Decompresses nothing. See OodleShim.csproj.</summary>
public static class OodleDecompressor
{
    public static bool TryDecompress(ReadOnlySpan<byte> source, Span<byte> destination, out int written)
    {
        written = 0;
        return false;
    }
}
