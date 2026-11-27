using System.ComponentModel.DataAnnotations;

namespace api.net.example.com.Models;

public sealed class SavePurchaseDocumentRequest
{
    [Required, StringLength(50, MinimumLength = 1)]
    public string DocumentNumber { get; set; } = string.Empty;

    [Required, StringLength(200, MinimumLength = 1)]
    public string Title { get; set; } = string.Empty;

    [Required, StringLength(200, MinimumLength = 1)]
    public string SupplierName { get; set; } = string.Empty;

    [Required, StringLength(150, MinimumLength = 1)]
    public string RequestedBy { get; set; } = string.Empty;

    public DateOnly RequestDate { get; set; }

    [Range(typeof(decimal), "0.01", "9999999999999999")]
    public decimal Amount { get; set; }

    [Required, RegularExpression("^[A-Za-z]{3}$")]
    public string Currency { get; set; } = "THB";

    [StringLength(4000)]
    public string? Details { get; set; }
}

public sealed class CreatePurchaseDocumentRequest
{
    [Required, StringLength(200, MinimumLength = 1)]
    public string Title { get; set; } = string.Empty;

    [Required, StringLength(200, MinimumLength = 1)]
    public string SupplierName { get; set; } = string.Empty;

    [Required, StringLength(150, MinimumLength = 1)]
    public string RequestedBy { get; set; } = string.Empty;

    public DateOnly RequestDate { get; set; }

    [Range(typeof(decimal), "0.01", "9999999999999999")]
    public decimal Amount { get; set; }

    [Required, RegularExpression("^[A-Za-z]{3}$")]
    public string Currency { get; set; } = "THB";

    [StringLength(4000)]
    public string? Details { get; set; }
}

public sealed class DecisionRequest
{
    [Required, StringLength(2000, MinimumLength = 1)]
    public string Reason { get; set; } = string.Empty;
}

public sealed record PurchaseDocumentResponse(
    Guid Id,
    string DocumentNumber,
    string Title,
    string SupplierName,
    string RequestedBy,
    DateOnly RequestDate,
    decimal Amount,
    string Currency,
    string? Details,
    PurchaseDocumentStatus Status,
    string? DecisionReason,
    DateTimeOffset? DecidedAt,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt,
    IReadOnlyList<PurchaseAttachmentResponse> Attachments);

public sealed record PurchaseAttachmentResponse(
    Guid Id,
    string FileName,
    string ContentType,
    long SizeBytes,
    DateTimeOffset UploadedAt);
