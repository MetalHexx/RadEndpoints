namespace MinimalApi.Features.Validation.MissingValidator
{
    public class MissingValidatorRequest
    {
        public string Name { get; set; } = string.Empty;
    }

    public class MissingValidatorResponse
    {
        public string Message { get; set; } = string.Empty;
    }
}
