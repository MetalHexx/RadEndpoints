using RadEndpoints.Cli.Generation;
using RadEndpoints.Cli.Helpers;
using Spectre.Console.Cli;
using System.Text.Json;

namespace RadEndpoints.Cli.Commands.GenerateEndpoint
{
    public sealed class GenerateEndpointCommand : Command<GenerateEndpointSettings>
    {
        public override int Execute(CommandContext context, GenerateEndpointSettings settings, CancellationToken cancellationToken)
        {
            var generator = new EndpointGenerator(
                outputRoot: Directory.GetCurrentDirectory(),
                templateRoot: System.IO.Path.Combine(AppContext.BaseDirectory, "Templates"));

            if (!string.IsNullOrEmpty(settings.ImportPath))
            {
                var exitCode = DoBulkImport(generator, settings.ImportPath);
                AnsiConsole.WriteLine();
                return exitCode;
            }
            if (settings.QuickMode) 
            {
                return DoQuickMode(generator, settings);
            }
            RadHelper.WriteTitle("Endpoint Generator");
            AnsiConsole.WriteLine();

            var failed = false;
            List<GenerateEndpointSettings> generatedFileSettings = [];
            do
            {
                RunWizard(settings);
                var result = generator.Generate(settings);
                AnsiConsole.WriteLine();

                if (result.Success)
                {
                    RadHelper.WriteTitle("Code Generated");
                    RenderFileTable(settings);
                    generatedFileSettings.Add(settings.Clone());
                }
                else
                {
                    failed = true;
                    WriteErrors(result.Errors);
                }

            } while (ShouldCreateAnother(settings));

            if (generatedFileSettings.Count > 0 && !MaybeDumpSettings(generator, generatedFileSettings))
            {
                failed = true;
            }
            AnsiConsole.WriteLine();
            return failed ? 1 : 0;
        }

        private static int DoQuickMode(EndpointGenerator generator, GenerateEndpointSettings s) 
        {   
            s.ResourceName = s.ResourceName.UpperFirstCharOnly();

            s.Path = s.Path == GenerateEndpointSettings.Defaults.Path
                ? GetDefaultPath(s)
                : s.Path;

            s.EndpointName = s.EndpointName == GenerateEndpointSettings.Defaults.EndpointName 
                ? GetDefaultEndpointName(s)
                : s.EndpointName;

            s.Tag = s.Tag == GenerateEndpointSettings.Defaults.Tag 
                ? s.ResourceName 
                : s.Tag;

            s.Description =  s.Description == GenerateEndpointSettings.Defaults.Description 
                ? GetDefaultDescription(s)
                : s.Description;

            var result = generator.Generate(s);
            AnsiConsole.WriteLine();

            if (!result.Success)
            {
                WriteErrors(result.Errors);
                return 1;
            }
            RadHelper.WriteTitle("Code Generated");
            RenderFileTable(s);
            return 0;
        }

        private static int DoBulkImport(EndpointGenerator generator, string importPath) 
        {
            List<GenerateEndpointSettings>? importedSettings;
            try
            {
                importedSettings = JsonSerializer.Deserialize<List<GenerateEndpointSettings>>(File.ReadAllText(importPath));
            }
            catch (Exception ex) when (ex is JsonException or IOException or UnauthorizedAccessException)
            {
                WriteErrors([$"Could not read endpoint definitions from {importPath}: {ex.Message}"]);
                return 1;
            }

            if(importedSettings is null || importedSettings.Count == 0)
            {
                RadHelper.WriteTitle($"Import Cancelled - No endpoint definitions found in {importPath}");
                return 0;
            }

            var failed = false;
            List<GenerateEndpointSettings> valid = [];
            foreach (var s in importedSettings)
            {
                var errors = generator.Validate(s);
                if (errors.Count == 0)
                {
                    valid.Add(s);
                    continue;
                }
                failed = true;
                WriteErrors(errors);
            }

            if (valid.Count == 0)
            {
                RadHelper.WriteTitle("Import Cancelled - No valid endpoint definitions");
                return 1;
            }

            RadHelper.WriteTitle($"Definitions Found in {importPath}");
            RenderFileTable([.. valid]);

            var proceed = PromptHelper.Confirm("Proceed with generation?", true);

            if (!proceed)
            {
                RadHelper.WriteTitle("Import Cancelled");
                return failed ? 1 : 0;
            }
            foreach (var s in valid)
            {
                var result = generator.Generate(s);
                if (!result.Success)
                {
                    failed = true;
                    WriteErrors(result.Errors);
                }
            }
            AnsiConsole.WriteLine();
            RadHelper.WriteTitle(failed ? "Code Generation Finished With Errors" : "Code Generation Complete");
            return failed ? 1 : 0;
        }

        private static void WriteErrors(IEnumerable<string> errors)
        {
            foreach (var error in errors)
            {
                AnsiConsole.MarkupLine($"[{RadHelper.Theme.Error}]{Markup.Escape(error)}[/]");
            }
        }

        private static void RunWizard(GenerateEndpointSettings s)
        {
            s.BaseNamepace = PromptHelper.DefaultValueTextPrompt("Base Namespace", 3, s.BaseNamepace);
            s.ResourceName = PromptHelper.DefaultValueTextPrompt("Resource Name", 3, s.ResourceName);
            s.ResourceName = s.ResourceName.UpperFirstCharOnly();
            s.Verb = PromptHelper.ChoicePrompt("HTTP Verb", ["Get", "Post", "Put", "Patch", "Delete"]);
            s.Path = PromptHelper.DefaultValueTextPrompt("Path", 3, GetDefaultPath(s));
            s.EndpointName = PromptHelper.DefaultValueTextPrompt("Endpoint Name", 3, GetDefaultEndpointName(s));
            s.Tag = PromptHelper.DefaultValueTextPrompt("OpenAPI Doc Tag", 3, s.ResourceName);
            s.Description = PromptHelper.DefaultValueTextPrompt("OpenAPI Doc Description", 3, GetDefaultDescription(s));
            s.WithMapper = PromptHelper.Confirm("Generate Mapper?", true);
            if (s.WithMapper) 
            {
                s.Entity = PromptHelper.DefaultValueTextPrompt("Domain/Entity Type To Map", 3, s.Entity);
            }
        }

        private static string GetDefaultDescription(GenerateEndpointSettings s)
        {
            return s.Verb switch
            {
                "Post" => $"Create a new {s.ResourceName}",
                "Put" => $"Update a {s.ResourceName} by ID",
                "Patch" => $"Patch a {s.ResourceName} by ID",
                "Delete" => $"Delete a {s.ResourceName} by ID",
                _ => s.Path.Contains("{id}")
                    ? $"Get {s.ResourceName} by ID"
                    : $"Get all {s.ResourceName}s"
            };
        }

        private static string GetDefaultPath(GenerateEndpointSettings s)
        {
            return s.Verb switch
            {
                "Post" => $"/{s.ResourceName.ToLower()}s",
                _ => $"/{s.ResourceName.ToLower()}s/{{id}}"
            };
        }

        private static string GetDefaultEndpointName(GenerateEndpointSettings s)
        {
            return s.Verb switch
            {
                "Post" => $"Create{s.ResourceName}",
                "Put" => $"Update{s.ResourceName}",
                "Patch" => $"Patch{s.ResourceName}",
                "Delete" => $"Delete{s.ResourceName}",
                _ => s.Path.Contains("{id}")
                    ? $"Get{s.ResourceName}"
                    : $"GetAll{s.ResourceName}s"
            };
        }

        private static void RenderFileTable(params GenerateEndpointSettings[] multipleSettings)
        {
            var table = new Table()
                .AddColumn("File")
                .AddColumn("Classes");

            foreach (var s in multipleSettings)
            {
                table
                .AddRow(
                    RadHelper.AddHighlights($"{s.EndpointName}Endpoint.cs"),
                    RadHelper.AddHighlights($"{s.EndpointName}Endpoint"))
                .AddRow(
                    RadHelper.AddHighlights($"{s.EndpointName}Models.cs"),
                    RadHelper.AddHighlights($"{s.EndpointName}Request -- {s.EndpointName}Response -- {s.EndpointName}Validator"));

                if (s.WithMapper)
                {
                    table.AddRow(
                        RadHelper.AddHighlights($"{s.EndpointName}Mapper.cs"),
                        RadHelper.AddHighlights($"{s.EndpointName}Mapper"));
                }
            }
            
            table
                .BorderColor(RadHelper.Theme.Secondary.Color)
                .Border(TableBorder.Rounded);

            AnsiConsole.Write(table);
        }

        private static bool ShouldCreateAnother(GenerateEndpointSettings settings)
        {
            AnsiConsole.WriteLine();
            bool createAnother = PromptHelper.Confirm("Create another?", true);
            return createAnother;
        }

        private static bool MaybeDumpSettings(EndpointGenerator generator, List<GenerateEndpointSettings> s)
        {            
            AnsiConsole.WriteLine();
            var shouldDump = PromptHelper.Confirm("Save endpoint definitions to disk for later import?", false);

            if (!shouldDump) return true;

            var result = generator.SaveDefinitions(s);
            AnsiConsole.WriteLine(); 

            if (!result.Success)
            {
                WriteErrors(result.Errors);
                return false;
            }
            RadHelper.WriteTitle($"Settings saved to {System.IO.Path.GetFileName(result.WrittenFiles[0])}");
            return true;
        }
    }
}
