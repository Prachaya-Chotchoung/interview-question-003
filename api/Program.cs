using System.Text.Json.Serialization;
using api.net.example.com.Data;
using api.net.example.com.Services;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

var connectionString = builder.Configuration.GetConnectionString("PurchaseDatabase");
if (string.IsNullOrWhiteSpace(connectionString))
{
    throw new InvalidOperationException(
        "Configure the SQL Server connection string 'ConnectionStrings:PurchaseDatabase'.");
}

var dataDirectory = Path.Combine(builder.Environment.ContentRootPath, "App_Data");
Directory.CreateDirectory(dataDirectory);

builder.Services.AddDbContext<PurchaseDbContext>(options =>
    options.UseSqlServer(connectionString, sqlServer => sqlServer.EnableRetryOnFailure()));
builder.Services.AddSingleton<PurchaseAttachmentStorage>(services =>
    new PurchaseAttachmentStorage(Path.Combine(dataDirectory, "attachments")));
builder.Services.AddControllers()
    .AddJsonOptions(options => options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.AddOpenApi();

var app = builder.Build();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.UseHttpsRedirection();
app.UseAuthorization();
app.MapControllers();

await PurchaseDatabaseInitializer.InitializeAsync(app.Services);

app.Run();
