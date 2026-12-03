using FluentValidation;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace RadEndpoints.Validation
{
    internal static class RadValidationRunner
    {
        private const string ValidationLoggerCategory = "RadEndpoints.Validation";

        /// <summary>
        /// Validates the request argument of an endpoint invocation. Fails closed: when no validator is
        /// registered, the handler is never invoked and the response carries only a generic error.
        /// </summary>
        internal static async ValueTask<object?> ValidateAsync<TRequest>(EndpointFilterInvocationContext context, EndpointFilterDelegate next) where TRequest : class
        {
            var request = context.Arguments.OfType<TRequest>().FirstOrDefault();

            if (request is null)
            {
                return TypedResults.Problem(
                    title: "Request body cannot be null",
                    statusCode: StatusCodes.Status400BadRequest
                );
            }

            var validator = context.HttpContext.RequestServices.GetService<IValidator<TRequest>>();

            if (validator is null)
            {
                context.HttpContext.RequestServices
                    .GetRequiredService<ILoggerFactory>()
                    .CreateLogger(ValidationLoggerCategory)
                    .LogError("No validator registered for {RequestType} on {Route}", typeof(TRequest).FullName, context.HttpContext.GetEndpoint()?.DisplayName);

                return TypedResults.Problem(
                    title: "An unexpected error occurred.",
                    statusCode: StatusCodes.Status500InternalServerError
                );
            }

            var result = await validator.ValidateAsync(request);

            if (!result.IsValid)
            {
                return TypedResults.ValidationProblem(
                    errors: result.ToDictionary(),
                    title: "Validation Error"
                );
            }

            return await next(context);
        }
    }
}
