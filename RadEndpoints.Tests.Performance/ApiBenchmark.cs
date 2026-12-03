using BenchmarkDotNet.Attributes;
using Microsoft.AspNetCore.Mvc.Testing;

namespace RadEndpoints.Tests.Performance;

// BenchmarkDotNet 0.15 does not recognise the net11.0 runtime moniker, so its default out-of-process
// toolchain fails validation; run in-process instead.
[InProcess]
[MemoryDiagnoser]
public class ApiBenchmark
{
    private HttpClient _httpClient = null!; // Field will always be initialized by setup.

    [GlobalSetup]
    public void Setup()
    {
        var appFactory = new WebApplicationFactory<Program>();

        _httpClient = appFactory.CreateClient();
    }
    
    [Benchmark]
    public async Task InvokeMinimalApiEndpoint()
    {
        await _httpClient.GetAsync("getusingminapi");
    }
    
    [Benchmark]
    public async Task InvokeRadEndpoint()
    {
        await _httpClient.GetAsync("getusingradendpoints");
    }
}