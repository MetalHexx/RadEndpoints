using Microsoft.AspNetCore.Http.HttpResults;
using RadEndpoints.Validation;

namespace MinimalApi.Features.Validation.MissingValidator
{
    /// <summary>
    /// Opts into validation for a request type that has no IValidator registered.
    /// The request must be rejected with a generic server error and the handler must not run.
    /// </summary>
    public class MissingValidatorEndpoint : RadEndpoint
    {
        public override void Configure()
        {
            var route = SetRoute("/validation/missing-validator");

            RouteBuilder
                .MapPost(route, (MissingValidatorRequest r) => Handle(r))
                .WithRadValidation<MissingValidatorRequest>()
                .WithDocument
                (
                    tag: "Validation",
                    desc: "Example of a request that opts into validation without a registered validator. The endpoint fails closed with a generic server error."
                );
        }

        public Ok<MissingValidatorResponse> Handle(MissingValidatorRequest r) =>
            TypedResults.Ok(new MissingValidatorResponse { Message = "Handler executed." });
    }
}
