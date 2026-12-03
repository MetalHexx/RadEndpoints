using System.Text.RegularExpressions;

namespace RadEndpoints.Cli.Generation;

/// <summary>
/// Resolves output paths under a root and rejects anything that could escape it. The checks are string-based so
/// they give the same answer on Windows and Linux.
/// </summary>
internal static partial class OutputPathGuard
{
    private static readonly char[] ForbiddenChars = ['\0', '<', '>', ':', '"', '|', '?', '*'];

    [GeneratedRegex("^[A-Za-z]:")]
    private static partial Regex DrivePrefix();

    /// <summary>
    /// Combines <paramref name="segments"/> under <paramref name="root"/>.
    /// </summary>
    /// <exception cref="ArgumentException">A segment is rooted, traverses upward, holds a forbidden character, or the result leaves the root.</exception>
    public static string Resolve(string root, params string[] segments)
    {
        foreach (var segment in segments)
        {
            var problem = FindProblem(segment);
            if (problem is not null) throw new ArgumentException($"Invalid path segment '{segment}': {problem}.");
        }

        var fullRoot = Path.GetFullPath(root);
        var rootWithSeparator = Path.EndsInDirectorySeparator(fullRoot) ? fullRoot : fullRoot + Path.DirectorySeparatorChar;
        var fullPath = Path.GetFullPath(Path.Combine([fullRoot, .. segments]));

        var comparison = OperatingSystem.IsWindows() ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal;
        if (!fullPath.StartsWith(rootWithSeparator, comparison))
        {
            throw new ArgumentException($"Path '{string.Join('/', segments)}' resolves outside the output folder.");
        }
        return fullPath;
    }

    private static string? FindProblem(string? segment)
    {
        if (string.IsNullOrWhiteSpace(segment)) return "it is empty";
        if (segment[0] is '/' or '\\') return "it is rooted";
        if (DrivePrefix().IsMatch(segment)) return "it has a drive prefix";
        if (segment.Split('/', '\\').Contains("..")) return "it contains '..'";
        if (segment.IndexOfAny(ForbiddenChars) >= 0) return "it contains a forbidden character";
        return null;
    }
}
