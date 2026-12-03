using MinimalApi.Domain.Examples;
using MinimalApi.Features.WithTypedResults.TypedResultsPut;
using MinimalApi.Features.Pure.UpdateExample;
using MinimalApi.Startup;

var builder = WebApplication.CreateBuilder(args);
builder.Services.AddRadEndpoints(typeof(Program));
builder.Services.AddApiDocs();

builder.Services.AddSingleton<IExampleService, ExampleService>();
builder.Services.AddSingleton<ICustomPutMapper, TypedResultsPutMapper>();
                
var app = builder.Build();

if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
    app.UseHttpsRedirection();
}

app.MapRadEndpoints();
app.MapPureEndpoints();
//app.UseHttpLogging();

if (app.Environment.IsDevelopment())
{
    app.MapApiDocs();
}
app.Run();

public partial class Program { }