using FluentAssertions;
using RadEndpoints.Cli.Commands.GenerateEndpoint;
using RadEndpoints.Cli.Generation;

namespace RadEndpoints.Cli.Tests;

public sealed class EndpointGeneratorTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "rad-cli-tests-" + Guid.NewGuid().ToString("N"));
    private readonly EndpointGenerator _generator;

    public EndpointGeneratorTests()
    {
        Directory.CreateDirectory(_root);
        _generator = new EndpointGenerator(_root, Path.Combine(AppContext.BaseDirectory, "Templates"));
    }

    public void Dispose() => Directory.Delete(_root, recursive: true);

    private static GenerateEndpointSettings Definition(Action<GenerateEndpointSettings>? tweak = null)
    {
        var s = new GenerateEndpointSettings
        {
            BaseNamepace = "Scaffold.Features",
            ResourceName = "Widget",
            Verb = "Post",
            EndpointName = "CreateWidget",
            Path = "/widgets",
            Entity = "Widget",
            Tag = "Widget",
            Description = "Create a new Widget",
            WithMapper = true
        };
        tweak?.Invoke(s);
        return s;
    }

    private string[] AllFiles() => Directory.GetFiles(_root, "*", SearchOption.AllDirectories);

    [Fact]
    public void Generate_WithMapper_WritesThreeFilesAndUsesMapperBaseClass()
    {
        var result = _generator.Generate(Definition());

        result.Success.Should().BeTrue();
        result.WrittenFiles.Select(Path.GetFileName).Should().BeEquivalentTo(
            "CreateWidgetEndpoint.cs", "CreateWidgetModels.cs", "CreateWidgetMapper.cs");
        var endpoint = File.ReadAllText(Path.Combine(_root, "CreateWidget", "CreateWidgetEndpoint.cs"));
        endpoint.Should().Contain("RadEndpoint<CreateWidgetRequest, CreateWidgetResponse, CreateWidgetMapper>");
        endpoint.Should().Contain("namespace Scaffold.Features.CreateWidget");
        endpoint.Should().Contain("Post(\"/widgets\")");
        File.ReadAllText(Path.Combine(_root, "CreateWidget", "CreateWidgetModels.cs")).Should().Contain("using FluentValidation;");
    }

    [Fact]
    public void Generate_WithoutMapper_WritesTwoFilesAndOmitsMapperTypeArgument()
    {
        var result = _generator.Generate(Definition(s => s.WithMapper = false));

        result.Success.Should().BeTrue();
        AllFiles().Select(Path.GetFileName).Should().BeEquivalentTo("CreateWidgetEndpoint.cs", "CreateWidgetModels.cs");
        var endpoint = File.ReadAllText(Path.Combine(_root, "CreateWidget", "CreateWidgetEndpoint.cs"));
        endpoint.Should().Contain("RadEndpoint<CreateWidgetRequest, CreateWidgetResponse>");
        endpoint.Should().NotContain("Mapper");
    }

    [Fact]
    public void Generate_HostileDescription_IsWrittenAsEscapedLiteralText()
    {
        var result = _generator.Generate(Definition(s => s.Description = "\"); System.IO.File.Delete(\"x"));

        result.Success.Should().BeTrue();
        var endpoint = File.ReadAllText(Path.Combine(_root, "CreateWidget", "CreateWidgetEndpoint.cs"));
        endpoint.Should().Contain("desc: \"\\\"); System.IO.File.Delete(\\\"x\"");
    }

    [Fact]
    public void Generate_PathAndTagWithBackslashAndNewline_AreEscaped()
    {
        var result = _generator.Generate(Definition(s =>
        {
            s.Path = "/a\\b\"c";
            s.Tag = "line1\nline2";
        }));

        result.Success.Should().BeTrue();
        var endpoint = File.ReadAllText(Path.Combine(_root, "CreateWidget", "CreateWidgetEndpoint.cs"));
        endpoint.Should().Contain("Post(\"/a\\\\b\\\"c\")");
        endpoint.Should().Contain("tag: \"line1\\nline2\"");
    }

    [Fact]
    public void Generate_ExistingTargetFile_IsLeftUnchangedAndReportedAndNothingElseIsWritten()
    {
        var dir = Path.Combine(_root, "CreateWidget");
        Directory.CreateDirectory(dir);
        var existing = Path.Combine(dir, "CreateWidgetModels.cs");
        var original = new byte[] { 1, 2, 3, 4 };
        File.WriteAllBytes(existing, original);

        var result = _generator.Generate(Definition());

        result.Success.Should().BeFalse();
        result.Errors.Should().ContainSingle().Which.Should().Contain("CreateWidgetModels.cs");
        File.ReadAllBytes(existing).Should().Equal(original);
        AllFiles().Should().ContainSingle();
    }

    [Theory]
    [InlineData(@"C:\evil")]
    [InlineData("/etc/evil")]
    [InlineData(@"..\..\evil")]
    [InlineData("../evil")]
    [InlineData("Evil\"Name")]
    [InlineData("class")]
    public void Generate_ImportedDefinitionWithBadEndpointName_WritesNothing(string endpointName)
    {
        var result = _generator.Generate(Definition(s => s.EndpointName = endpointName));

        result.Success.Should().BeFalse();
        result.Errors.Should().NotBeEmpty();
        Directory.GetFileSystemEntries(_root).Should().BeEmpty();
    }

    [Theory]
    [InlineData("BaseNamepace", "My..Namespace")]
    [InlineData("ResourceName", "Wid get")]
    [InlineData("Entity", "Bad-Entity")]
    [InlineData("Path", "widgets")]
    [InlineData("Verb", "Trace")]
    [InlineData("Verb", "3")]
    [InlineData("Verb", " Get")]
    public void Generate_InvalidValue_IsRejectedBeforeWriting(string property, string value)
    {
        var result = _generator.Generate(Definition(s =>
            typeof(GenerateEndpointSettings).GetProperty(property)!.SetValue(s, value)));

        result.Success.Should().BeFalse();
        Directory.GetFileSystemEntries(_root).Should().BeEmpty();
    }

    [Fact]
    public void Generate_LowercaseVerbFromImport_IsNormalized()
    {
        var result = _generator.Generate(Definition(s => s.Verb = "post"));

        result.Success.Should().BeTrue();
        File.ReadAllText(Path.Combine(_root, "CreateWidget", "CreateWidgetEndpoint.cs")).Should().Contain("Post(\"/widgets\")");
    }

    [Fact]
    public void SaveDefinitions_WritesDefinitionsThatImportBack()
    {
        var result = _generator.SaveDefinitions([Definition()]);

        result.Success.Should().BeTrue();
        var json = File.ReadAllText(Path.Combine(_root, "WidgetEndpoints.json"));
        var imported = System.Text.Json.JsonSerializer.Deserialize<List<GenerateEndpointSettings>>(json);
        imported.Should().ContainSingle().Which.EndpointName.Should().Be("CreateWidget");
        json.Should().NotContain("$type");
    }

    [Fact]
    public void SaveDefinitions_ExistingFile_IsLeftUnchangedAndReported()
    {
        var existing = Path.Combine(_root, "WidgetEndpoints.json");
        File.WriteAllText(existing, "keep me");

        var result = _generator.SaveDefinitions([Definition()]);

        result.Success.Should().BeFalse();
        result.Errors.Should().ContainSingle().Which.Should().Contain("WidgetEndpoints.json");
        File.ReadAllText(existing).Should().Be("keep me");
    }

    [Theory]
    [InlineData(@"..\..\x")]
    [InlineData("C:\\x")]
    [InlineData("Wid get")]
    public void SaveDefinitions_ResourceNameThatIsNotAnIdentifier_IsRejectedBeforeWriting(string resourceName)
    {
        var result = _generator.SaveDefinitions([Definition(s => s.ResourceName = resourceName)]);

        result.Success.Should().BeFalse();
        Directory.GetFileSystemEntries(_root).Should().BeEmpty();
    }
}
