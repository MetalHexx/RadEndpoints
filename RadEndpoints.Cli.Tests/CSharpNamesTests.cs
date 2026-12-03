using FluentAssertions;
using RadEndpoints.Cli.Generation;

namespace RadEndpoints.Cli.Tests;

public class CSharpNamesTests
{
    [Theory]
    [InlineData("Widget", true)]
    [InlineData("_widget1", true)]
    [InlineData("1Widget", false)]
    [InlineData("Wid get", false)]
    [InlineData("Wid-get", false)]
    [InlineData("Wid.get", false)]
    [InlineData("class", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void IsIdentifier(string? value, bool expected) =>
        CSharpNames.IsIdentifier(value).Should().Be(expected);

    [Theory]
    [InlineData("My.Project.Features", true)]
    [InlineData("Widget", true)]
    [InlineData("My..Project", false)]
    [InlineData(".My.Project", false)]
    [InlineData("My.Project.", false)]
    [InlineData("My.class.Project", false)]
    [InlineData("", false)]
    public void IsNamespace(string value, bool expected) =>
        CSharpNames.IsNamespace(value).Should().Be(expected);

    [Theory]
    [InlineData("plain text", "plain text")]
    [InlineData("say \"hi\"", "say \\\"hi\\\"")]
    [InlineData(@"C:\temp", @"C:\\temp")]
    [InlineData("a\nb\r\tc", "a\\nb\\r\\tc")]
    [InlineData("a\u0001b", "a\\u0001b")]
    public void ToStringLiteralContent_EscapesLiteralBreakingCharacters(string value, string expected) =>
        CSharpNames.ToStringLiteralContent(value).Should().Be(expected);
}
