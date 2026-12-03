using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;

namespace RadEndpoints.Validation
{
    public static class RadValidationExtensions
    {
        /// <summary>
        /// Adds a validation filter using FluentValidation for the specified request type.
        /// </summary>
        public static RouteHandlerBuilder WithRadValidation<TRequest>(this RouteHandlerBuilder builder) where TRequest : class
        {
            return builder.AddEndpointFilterFactory((context, next) =>
                invocationContext => RadValidationRunner.ValidateAsync<TRequest>(invocationContext, next));
        }
    }
}
