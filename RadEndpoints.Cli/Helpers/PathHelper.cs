namespace RadEndpoints.Cli.Helpers
{
    internal static class PathHelper
    {
        public static string GetAssemblyRootedPath(this string path) => Path.Combine(AppContext.BaseDirectory, path);
    }
}
