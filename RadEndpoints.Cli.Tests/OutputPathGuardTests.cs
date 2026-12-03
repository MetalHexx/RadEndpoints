using FluentAssertions;
using RadEndpoints.Cli.Generation;

namespace RadEndpoints.Cli.Tests;

public class OutputPathGuardTests
{
    private static readonly string Root = Path.Combine(Path.GetTempPath(), "rad-guard-root");

    [Theory]
    [InlineData(@"C:\x")]
    [InlineData("C:x")]
    [InlineData("/etc/x")]
    [InlineData(@"\x")]
    [InlineData(@"..\..\x")]
    [InlineData("../x")]
    [InlineData("ok/../../x")]
    [InlineData("na\"me")]
    [InlineData("na<me")]
    [InlineData("na|me")]
    [InlineData("na\0me")]
    [InlineData("")]
    public void Resolve_RejectsEscapingOrInvalidSegments(string segment)
    {
        var act = () => OutputPathGuard.Resolve(Root, segment, "File.cs");

        act.Should().Throw<ArgumentException>();
    }

    [Fact]
    public void Resolve_RejectsBadSegmentInAnyPosition()
    {
        var act = () => OutputPathGuard.Resolve(Root, "CreateWidget", @"..\..\x.cs");

        act.Should().Throw<ArgumentException>();
    }

    [Fact]
    public void Resolve_NormalNestedName_ResolvesInsideRoot()
    {
        var path = OutputPathGuard.Resolve(Root, "CreateWidget", "CreateWidgetEndpoint.cs");

        path.Should().Be(Path.GetFullPath(Path.Combine(Root, "CreateWidget", "CreateWidgetEndpoint.cs")));
        path.Should().StartWith(Path.GetFullPath(Root) + Path.DirectorySeparatorChar);
    }
}
