dotnet tool uninstall -g RadEndpoints.Cli
dotnet pack -c Release -o nupkg
dotnet tool install --global --configfile local-tool.nuget.config --prerelease RadEndpoints.Cli
