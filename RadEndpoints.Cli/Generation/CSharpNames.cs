using System.Text;
using System.Text.RegularExpressions;

namespace RadEndpoints.Cli.Generation;

/// <summary>
/// Identifier, namespace and type-name checks, plus string-literal escaping, for values that end up in generated C#.
/// </summary>
internal static partial class CSharpNames
{
    private static readonly HashSet<string> Keywords = new(StringComparer.Ordinal)
    {
        "abstract", "as", "base", "bool", "break", "byte", "case", "catch", "char", "checked", "class", "const",
        "continue", "decimal", "default", "delegate", "do", "double", "else", "enum", "event", "explicit", "extern",
        "false", "finally", "fixed", "float", "for", "foreach", "goto", "if", "implicit", "in", "int", "interface",
        "internal", "is", "lock", "long", "namespace", "new", "null", "object", "operator", "out", "override",
        "params", "private", "protected", "public", "readonly", "ref", "return", "sbyte", "sealed", "short",
        "sizeof", "stackalloc", "static", "string", "struct", "switch", "this", "throw", "true", "try", "typeof",
        "uint", "ulong", "unchecked", "unsafe", "ushort", "using", "virtual", "void", "volatile", "while"
    };

    [GeneratedRegex("^[A-Za-z_][A-Za-z0-9_]*$")]
    private static partial Regex IdentifierPattern();

    /// <summary>True for an ASCII C# identifier that is not a reserved keyword.</summary>
    public static bool IsIdentifier(string? value) =>
        value is not null && IdentifierPattern().IsMatch(value) && !Keywords.Contains(value);

    /// <summary>True for one or more identifiers separated by single dots, with no empty segments.</summary>
    public static bool IsDottedName(string? value) =>
        !string.IsNullOrEmpty(value) && value.Split('.').All(IsIdentifier);

    /// <summary>Namespaces and dotted type names follow the same rule.</summary>
    public static bool IsNamespace(string? value) => IsDottedName(value);

    /// <summary>Escapes a value so it can sit between the quotes of a regular C# string literal.</summary>
    public static string ToStringLiteralContent(string? value)
    {
        if (string.IsNullOrEmpty(value)) return string.Empty;

        var sb = new StringBuilder(value.Length);
        foreach (var c in value)
        {
            switch (c)
            {
                case '\\': sb.Append("\\\\"); break;
                case '"': sb.Append("\\\""); break;
                case '\r': sb.Append("\\r"); break;
                case '\n': sb.Append("\\n"); break;
                case '\t': sb.Append("\\t"); break;
                case '\0': sb.Append("\\0"); break;
                default:
                    if (char.IsControl(c) || c == '\u2028' || c == '\u2029') sb.Append("\\u").Append(((int)c).ToString("x4"));
                    else sb.Append(c);
                    break;
            }
        }
        return sb.ToString();
    }
}
