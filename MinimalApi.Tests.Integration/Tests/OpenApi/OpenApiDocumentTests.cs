using System.Text.Json;

namespace MinimalApi.Tests.Integration.Tests.OpenApi
{
    [Collection("Endpoint")]
    public class OpenApiDocumentTests(RadEndpointFixture f)
    {
        [Fact]
        public async Task WithDocumentEndpoint_InDevelopment_DocumentCarriesTagAndDescription()
        {
            //Act
            var response = await f.Client.GetAsync("/openapi/v1.json");

            //Assert
            response.StatusCode.Should().Be(HttpStatusCode.OK);

            using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var operation = document.RootElement
                .GetProperty("paths")
                .GetProperty("/typed-results/{id}")
                .GetProperty("put");

            operation.GetProperty("tags").EnumerateArray().Select(t => t.GetString())
                .Should().Contain("Minimal Api Style Typed Results");
            operation.GetProperty("description").GetString()
                .Should().Contain("Minimal API Strongly Typed Union results");
        }

        [Fact]
        public async Task Document_InDevelopment_UsesDocumentTransformerTitle()
        {
            //Act
            var response = await f.Client.GetAsync("/openapi/v1.json");

            //Assert
            using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            document.RootElement.GetProperty("info").GetProperty("title").GetString()
                .Should().StartWith("MinimalApi | v");
        }

        [Fact]
        public async Task Document_InDevelopment_TitleAndVersionOmitBuildMetadata()
        {
            //Act
            var response = await f.Client.GetAsync("/openapi/v1.json");

            //Assert
            using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var info = document.RootElement.GetProperty("info");
            info.GetProperty("title").GetString().Should().NotContain("+");
            info.GetProperty("version").GetString().Should().NotContain("+");
        }

        [Fact]
        public async Task Document_InDevelopment_HasNoGenericTypeNameTags()
        {
            //Act
            var response = await f.Client.GetAsync("/openapi/v1.json");

            //Assert
            using var document = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            var tags = document.RootElement.GetProperty("paths").EnumerateObject()
                .SelectMany(path => path.Value.EnumerateObject())
                .Where(op => op.Value.ValueKind == JsonValueKind.Object && op.Value.TryGetProperty("tags", out _))
                .SelectMany(op => op.Value.GetProperty("tags").EnumerateArray().Select(t => t.GetString() ?? string.Empty))
                .ToList();

            tags.Should().NotBeEmpty();
            tags.Should().NotContain(t => t.Contains('`'));
        }

        [Fact]
        public async Task ScalarUi_InDevelopment_IsServed()
        {
            //Act
            var response = await f.Client.GetAsync("/scalar");

            //Assert
            response.StatusCode.Should().BeOneOf(HttpStatusCode.OK, HttpStatusCode.Redirect, HttpStatusCode.MovedPermanently);
        }

        [Theory]
        [InlineData("/openapi/v1.json")]
        [InlineData("/scalar")]
        public async Task ApiDocs_InProduction_AreNotMapped(string path)
        {
            //Arrange
            using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b => b.UseEnvironment("Production"));
            using var client = factory.CreateClient(new WebApplicationFactoryClientOptions { AllowAutoRedirect = false });

            //Act
            var response = await client.GetAsync(path);

            //Assert
            response.StatusCode.Should().Be(HttpStatusCode.NotFound);
        }
    }
}
