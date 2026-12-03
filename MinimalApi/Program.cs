using MinimalApi.Domain.Examples;
using MinimalApi.Features.WithTypedResults.TypedResultsPut;
using MinimalApi.Features.Pure.UpdateExample;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddRadEndpoints(typeof(Program));
builder.Services.AddOpenApi();

builder.Services.AddSingleton<IExampleService, ExampleService>();
builder.Services.AddSingleton<ICustomPutMapper, TypedResultsPutMapper>();
                
var app = builder.Build();
app.MapRadEndpoints();
app.MapPureEndpoints();
//app.UseHttpLogging();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}
app.Run();

public partial class Program { }