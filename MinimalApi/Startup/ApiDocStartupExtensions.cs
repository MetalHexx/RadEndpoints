using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;
using Scalar.AspNetCore;
using System.Reflection;
using System.Text.Json.Serialization;

namespace MinimalApi.Startup
{
    public static class ApiDocStartupExtensions
    {
        private const string ValidationProblemDescription = "Returned with a 400 status when request validation fails. Errors are keyed by property name.";

        /// <summary>
        /// Adds the built-in OpenAPI generator and the JSON options the generated document depends on.
        /// </summary>
        public static IServiceCollection AddApiDocs(this IServiceCollection services)
        {
            var version = GetVersion();

            //Needed to avoid adding patterns to nullable ints.
            services.ConfigureHttpJsonOptions(options =>
            {
                options.SerializerOptions.NumberHandling = JsonNumberHandling.Strict;
                options.SerializerOptions.Converters.Add(new JsonStringEnumConverter());
            });

            services.AddOpenApi(options =>
            {
                options.AddDocumentTransformer((document, context, cancellationToken) =>
                {
                    document.Info.Title = $"MinimalApi | v{version}";
                    document.Info.Version = version;
                    return Task.CompletedTask;
                });

                options.AddSchemaTransformer(DescribeValidationProblemDetails);
            });

            return services;
        }

        /// <summary>
        /// Adds a description to the shared validation problem schema. Uses only schema members
        /// common to Microsoft.OpenApi 2.x (ASP.NET Core 10) and 3.x (ASP.NET Core 11).
        /// </summary>
        private static Task DescribeValidationProblemDetails(
            OpenApiSchema schema, OpenApiSchemaTransformerContext context, CancellationToken cancellationToken)
        {
            if (context.JsonTypeInfo.Type == typeof(ValidationProblemDetails))
            {
                schema.Description ??= ValidationProblemDescription;
            }

            return Task.CompletedTask;
        }

        /// <summary>
        /// Maps the OpenAPI document endpoint and the Scalar UI.
        /// </summary>
        public static WebApplication MapApiDocs(this WebApplication app)
        {
            app.MapOpenApi();
            app.MapScalarApiReference(options => options.WithTitle($"MinimalApi API v{GetVersion()}"));
            return app;
        }

        /// <summary>
        /// The informational version without its "+commit" build metadata, so the docs show e.g. "1.0.0-alpha.22".
        /// </summary>
        private static string GetVersion()
        {
            var version = Assembly.GetExecutingAssembly()
                .GetCustomAttribute<AssemblyInformationalVersionAttribute>()?
                .InformationalVersion ?? "0.0.0";
            var plus = version.IndexOf('+');
            return plus >= 0 ? version[..plus] : version;
        }
    }
}
