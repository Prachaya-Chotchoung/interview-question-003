namespace api.net.example.com.Models;

public enum PurchaseDocumentStatus
{
    PendingApproval,
    Approved,
    Rejected
}

public sealed class PurchaseDocument
{
    public Guid Id { get; set; }
    public string DocumentNumber { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string SupplierName { get; set; } = string.Empty;
    public string RequestedBy { get; set; } = string.Empty;
    public DateOnly RequestDate { get; set; }
    public decimal Amount { get; set; }
    public string Currency { get; set; } = "THB";
    public string? Details { get; set; }
    public PurchaseDocumentStatus Status { get; set; } = PurchaseDocumentStatus.PendingApproval;
    public string? DecisionReason { get; set; }
    public DateTimeOffset? DecidedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public List<PurchaseAttachment> Attachments { get; set; } = [];
}

public sealed class PurchaseAttachment
{
    public Guid Id { get; set; }
    public Guid PurchaseDocumentId { get; set; }
    public PurchaseDocument PurchaseDocument { get; set; } = null!;
    public string OriginalFileName { get; set; } = string.Empty;
    public string StoredFileName { get; set; } = string.Empty;
    public string ContentType { get; set; } = "application/octet-stream";
    public long SizeBytes { get; set; }
    public DateTimeOffset UploadedAt { get; set; }
}
