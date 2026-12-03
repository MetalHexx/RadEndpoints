using MinimalApi.Features.Validation.MissingValidator;

namespace MinimalApi.Tests.Integration.Tests.Validation
{
    [Collection("Endpoint")]
    public class MissingValidatorEndpointTests(RadEndpointFixture f)
    {
        [Fact]
        public async Task When_NoValidatorRegistered_ReturnsGenericServerErrorWithoutTypeName()
        {
            //Arrange
            var request = new MissingValidatorRequest { Name = "Test" };

            //Act
            var r = await f.Client.PostAsync<MissingValidatorEndpoint, MissingValidatorRequest>(request);
            var rawBody = await r.Content.ReadAsStringAsync();
            var problem = System.Text.Json.JsonSerializer.Deserialize<ProblemDetails>(rawBody);

            //Assert
            r.StatusCode.Should().Be(HttpStatusCode.InternalServerError);
            problem!.Title.Should().Be("An unexpected error occurred.");
            rawBody.Should().NotContain(nameof(MissingValidatorRequest));
        }
    }
}
