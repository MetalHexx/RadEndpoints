using RadEndpoints.Cli.Commands.GenerateEndpoint;
using RadEndpoints.Cli.Helpers;
using System.Text;
using System.Text.Json;

namespace RadEndpoints.Cli.Generation;

internal sealed record GenerationResult(bool Success, IReadOnlyList<string> WrittenFiles, IReadOnlyList<string> Errors)
{
    public static GenerationResult Failure(params string[] errors) => new(false, [], errors);
}

/// <summary>
/// Turns endpoint definitions into files under <c>outputRoot</c>. Every input and target path is checked before
/// anything is written, and existing files are never overwritten.
/// </summary>
internal sealed class EndpointGenerator(string outputRoot, string templateRoot)
{
    private static readonly JsonSerializerOptions DefinitionJsonOptions = new() { WriteIndented = true };

    /// <summary>Returns every problem with a definition; empty when it is safe to generate.</summary>
    public IReadOnlyList<string> Validate(GenerateEndpointSettings settings)
    {
        var normalized = settings.Clone();
        normalized.Normalize();
        return normalized.GetValidationErrors();
    }

    /// <summary>
    /// Validates the definition and its target paths, then writes the endpoint, models and (optionally) mapper files.
    /// Writes nothing for this endpoint if any check fails.
    /// </summary>
    public GenerationResult Generate(GenerateEndpointSettings s)
    {
        var settings = s.Clone();
        settings.Normalize();

        var errors = settings.GetValidationErrors();
        if (errors.Count > 0) return new(false, [], errors);

        try
        {
            var name = settings.EndpointName;
            Dictionary<string, string> files = new()
            {
                [OutputPathGuard.Resolve(outputRoot, name, $"{name}Endpoint.cs")] = RenderEndpoint(settings),
                [OutputPathGuard.Resolve(outputRoot, name, $"{name}Models.cs")] = Render("Models.txt", name, settings.BaseNamepace),
            };
            if (settings.WithMapper)
            {
                files[OutputPathGuard.Resolve(outputRoot, name, $"{name}Mapper.cs")] =
                    Render("Mapper.txt", name, settings.BaseNamepace, settings.Entity);
            }

            var existing = files.Keys.Where(File.Exists).ToList();
            if (existing.Count > 0)
            {
                return new(false, [], existing.Select(f => $"File already exists and was left unchanged: {f}").ToList());
            }

            Directory.CreateDirectory(OutputPathGuard.Resolve(outputRoot, name));
            foreach (var (path, content) in files)
            {
                WriteNewFile(path, content);
            }
            return new(true, [.. files.Keys], []);
        }
        catch (Exception ex) when (ex is ArgumentException or IOException or UnauthorizedAccessException)
        {
            return GenerationResult.Failure(ex.Message);
        }
    }

    /// <summary>
    /// Saves definitions as <c>{ResourceName}Endpoints.json</c> (named after the first definition) under the output root.
    /// An existing file is reported and left alone.
    /// </summary>
    public GenerationResult SaveDefinitions(IReadOnlyList<GenerateEndpointSettings> definitions)
    {
        if (definitions.Count == 0) return GenerationResult.Failure("There are no definitions to save.");

        var resourceName = (definitions[0].ResourceName ?? string.Empty).UpperFirstCharOnly();
        if (!CSharpNames.IsIdentifier(resourceName))
        {
            return GenerationResult.Failure($"Resource name '{resourceName}' must be a valid C# identifier.");
        }

        try
        {
            var path = OutputPathGuard.Resolve(outputRoot, $"{resourceName}Endpoints.json");
            if (File.Exists(path))
            {
                return GenerationResult.Failure($"File already exists and was left unchanged: {path}");
            }
            WriteNewFile(path, JsonSerializer.Serialize(definitions, DefinitionJsonOptions));
            return new(true, [path], []);
        }
        catch (Exception ex) when (ex is ArgumentException or IOException or UnauthorizedAccessException)
        {
            return GenerationResult.Failure(ex.Message);
        }
    }

    /// <summary>Creates the file and fails with an <see cref="IOException"/> if it already exists, so the OS enforces no-overwrite.</summary>
    private static void WriteNewFile(string path, string content)
    {
        using var stream = new FileStream(path, FileMode.CreateNew, FileAccess.Write);
        using var writer = new StreamWriter(stream, new UTF8Encoding(encoderShouldEmitUTF8Identifier: false));
        writer.Write(content);
    }

    private string RenderEndpoint(GenerateEndpointSettings s) =>
        Render("Endpoint.txt",
            s.EndpointName,
            s.BaseNamepace,
            CSharpNames.ToStringLiteralContent(s.Path),
            s.Verb,
            CSharpNames.ToStringLiteralContent(s.Tag),
            CSharpNames.ToStringLiteralContent(s.Description),
            s.WithMapper ? $", {s.EndpointName}Mapper" : string.Empty);

    private string Render(string templateName, params string[] values) =>
        File.ReadAllText(Path.Combine(templateRoot, templateName))
            .EscapeNonPlaceholderBraces()
            .FormatTemplate(values);
}
