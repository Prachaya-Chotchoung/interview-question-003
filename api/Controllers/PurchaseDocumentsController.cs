using System.Data;
using System.Globalization;
using api.net.example.com.Data;
using api.net.example.com.Models;
using api.net.example.com.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace api.net.example.com.Controllers;

[ApiController]
[Route("api/purchase-documents")]
public sealed class PurchaseDocumentsController(
    PurchaseDbContext database,
    PurchaseAttachmentStorage attachmentStorage) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<PurchaseDocumentResponse>>> GetAll(
        [FromQuery] PurchaseDocumentStatus? status,
        CancellationToken cancellationToken)
    {
        var query = database.PurchaseDocuments.AsNoTracking().Include(item => item.Attachments).AsQueryable();
        if (status.HasValue)
        {
            query = query.Where(item => item.Status == status.Value);
        }

        var documents = await query.OrderByDescending(item => item.RequestDate)
            .ThenBy(item => item.DocumentNumber)
            .ToListAsync(cancellationToken);
        return Ok(documents.Select(ToResponse).ToList());
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<PurchaseDocumentResponse>> GetById(Guid id, CancellationToken cancellationToken)
    {
        var document = await database.PurchaseDocuments.AsNoTracking()
            .Include(item => item.Attachments)
            .SingleOrDefaultAsync(item => item.Id == id, cancellationToken);
        return document is null ? NotFound() : Ok(ToResponse(document));
    }

    [HttpPost]
    public async Task<ActionResult<PurchaseDocumentResponse>> Create(
        CreatePurchaseDocumentRequest request,
        CancellationToken cancellationToken)
    {
        var documentId = Guid.NewGuid();
        var document = await database.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            database.ChangeTracker.Clear();
            await using var transaction = await database.Database.BeginTransactionAsync(
                IsolationLevel.Serializable,
                cancellationToken);
            var committedDocument = await database.PurchaseDocuments.AsNoTracking()
                .SingleOrDefaultAsync(item => item.Id == documentId, cancellationToken);
            if (committedDocument is not null)
            {
                await transaction.CommitAsync(cancellationToken);
                return committedDocument;
            }

            var prefix = $"IT03-{request.RequestDate.ToString("yyyyMM", CultureInfo.InvariantCulture)}-";
            var existingNumbers = await database.PurchaseDocuments
                .FromSqlInterpolated($"SELECT * FROM [PurchaseDocuments] WITH (UPDLOCK, HOLDLOCK) WHERE [DocumentNumber] LIKE {prefix + "%"}")
                .AsNoTracking()
                .Select(item => item.DocumentNumber)
                .ToListAsync(cancellationToken);
            var nextSequence = existingNumbers
                .Select(number => GetDocumentNumberSequence(number, prefix))
                .DefaultIfEmpty(0)
                .Max() + 1;
            var documentNumber = $"{prefix}{nextSequence.ToString("D3", CultureInfo.InvariantCulture)}";

            var now = DateTimeOffset.UtcNow;
            var createdDocument = new PurchaseDocument
            {
                Id = documentId,
                DocumentNumber = documentNumber,
                Title = request.Title.Trim(),
                SupplierName = request.SupplierName.Trim(),
                RequestedBy = request.RequestedBy.Trim(),
                RequestDate = request.RequestDate,
                Amount = request.Amount,
                Currency = request.Currency.ToUpperInvariant(),
                Details = NormalizeOptionalText(request.Details),
                Status = PurchaseDocumentStatus.PendingApproval,
                CreatedAt = now,
                UpdatedAt = now
            };

            database.PurchaseDocuments.Add(createdDocument);
            await database.SaveChangesAsync(cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return createdDocument;
        });
        return CreatedAtAction(nameof(GetById), new { id = document.Id }, ToResponse(document));
    }

    [HttpPut("{id:guid}")]
    public async Task<ActionResult<PurchaseDocumentResponse>> Update(
        Guid id,
        SavePurchaseDocumentRequest request,
        CancellationToken cancellationToken)
    {
        var document = await database.PurchaseDocuments.Include(item => item.Attachments)
            .SingleOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (document is null)
        {
            return NotFound();
        }

        if (document.Status != PurchaseDocumentStatus.PendingApproval)
        {
            return Conflict("Only documents waiting for approval can be edited.");
        }

        var documentNumber = request.DocumentNumber.Trim();
        if (await database.PurchaseDocuments.AnyAsync(
                item => item.Id != id && item.DocumentNumber == documentNumber, cancellationToken))
        {
            return Conflict($"Document number '{documentNumber}' already exists.");
        }

        document.DocumentNumber = documentNumber;
        document.Title = request.Title.Trim();
        document.SupplierName = request.SupplierName.Trim();
        document.RequestedBy = request.RequestedBy.Trim();
        document.RequestDate = request.RequestDate;
        document.Amount = request.Amount;
        document.Currency = request.Currency.ToUpperInvariant();
        document.Details = NormalizeOptionalText(request.Details);
        document.UpdatedAt = DateTimeOffset.UtcNow;

        await database.SaveChangesAsync(cancellationToken);
        return Ok(ToResponse(document));
    }

    [HttpDelete("{id:guid}")]
    public async Task<IActionResult> Delete(Guid id, CancellationToken cancellationToken)
    {
        var document = await database.PurchaseDocuments.Include(item => item.Attachments)
            .SingleOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (document is null)
        {
            return NotFound();
        }

        if (document.Status != PurchaseDocumentStatus.PendingApproval)
        {
            return Conflict("Only documents waiting for approval can be deleted.");
        }

        var storedFileNames = document.Attachments.Select(item => item.StoredFileName).ToList();
        database.PurchaseDocuments.Remove(document);
        await database.SaveChangesAsync(cancellationToken);
        foreach (var fileName in storedFileNames)
        {
            attachmentStorage.Delete(fileName);
        }

        return NoContent();
    }

    [HttpPost("{id:guid}/approve")]
    public Task<IActionResult> Approve(Guid id, DecisionRequest request, CancellationToken cancellationToken) =>
        Decide(id, request, PurchaseDocumentStatus.Approved, cancellationToken);

    [HttpPost("{id:guid}/reject")]
    public Task<IActionResult> Reject(Guid id, DecisionRequest request, CancellationToken cancellationToken) =>
        Decide(id, request, PurchaseDocumentStatus.Rejected, cancellationToken);

    [HttpPost("{id:guid}/attachments")]
    [RequestSizeLimit(105 * 1024 * 1024)]
    public async Task<ActionResult<IReadOnlyList<PurchaseAttachmentResponse>>> UploadAttachments(
        Guid id,
        [FromForm] List<IFormFile> files,
        CancellationToken cancellationToken)
    {
        var document = await database.PurchaseDocuments.Include(item => item.Attachments)
            .SingleOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (document is null)
        {
            return NotFound();
        }

        if (document.Status != PurchaseDocumentStatus.PendingApproval)
        {
            return Conflict("Attachments can only be added to documents waiting for approval.");
        }

        if (files.Count == 0 || files.Count > 10)
        {
            return BadRequest("Upload between 1 and 10 files per request.");
        }

        var storedFiles = new List<StoredAttachment>();
        try
        {
            foreach (var file in files)
            {
                storedFiles.Add(await attachmentStorage.SaveAsync(file, cancellationToken));
            }

            var uploadedAt = DateTimeOffset.UtcNow;
            var attachments = storedFiles.Select(file => new PurchaseAttachment
            {
                Id = file.Id,
                PurchaseDocumentId = document.Id,
                OriginalFileName = file.OriginalFileName,
                StoredFileName = file.StoredFileName,
                ContentType = file.ContentType,
                SizeBytes = file.SizeBytes,
                UploadedAt = uploadedAt
            }).ToList();

            database.PurchaseAttachments.AddRange(attachments);
            document.UpdatedAt = uploadedAt;
            await database.SaveChangesAsync(cancellationToken);
            return Ok(attachments.Select(ToResponse).ToList());
        }
        catch
        {
            foreach (var file in storedFiles)
            {
                attachmentStorage.Delete(file.StoredFileName);
            }

            throw;
        }
    }

    [HttpGet("{id:guid}/attachments/{attachmentId:guid}")]
    public async Task<IActionResult> DownloadAttachment(
        Guid id,
        Guid attachmentId,
        CancellationToken cancellationToken)
    {
        var attachment = await database.PurchaseAttachments.AsNoTracking()
            .SingleOrDefaultAsync(item => item.PurchaseDocumentId == id && item.Id == attachmentId, cancellationToken);
        if (attachment is null)
        {
            return NotFound();
        }

        var path = attachmentStorage.GetPath(attachment.StoredFileName);
        if (!System.IO.File.Exists(path))
        {
            return Problem("The attachment is recorded but its file is missing from storage.", statusCode: 500);
        }

        var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read, 81920, useAsync: true);
        return File(stream, attachment.ContentType, attachment.OriginalFileName, enableRangeProcessing: true);
    }

    [HttpDelete("{id:guid}/attachments/{attachmentId:guid}")]
    public async Task<IActionResult> DeleteAttachment(Guid id, Guid attachmentId, CancellationToken cancellationToken)
    {
        var document = await database.PurchaseDocuments
            .SingleOrDefaultAsync(item => item.Id == id, cancellationToken);
        if (document is null)
        {
            return NotFound();
        }

        if (document.Status != PurchaseDocumentStatus.PendingApproval)
        {
            return Conflict("Attachments can only be deleted from documents waiting for approval.");
        }

        var attachment = await database.PurchaseAttachments
            .SingleOrDefaultAsync(item => item.PurchaseDocumentId == id && item.Id == attachmentId, cancellationToken);
        if (attachment is null)
        {
            return NotFound();
        }

        database.PurchaseAttachments.Remove(attachment);
        document.UpdatedAt = DateTimeOffset.UtcNow;
        await database.SaveChangesAsync(cancellationToken);
        attachmentStorage.Delete(attachment.StoredFileName);
        return NoContent();
    }

    private async Task<IActionResult> Decide(
        Guid id,
        DecisionRequest request,
        PurchaseDocumentStatus decision,
        CancellationToken cancellationToken)
    {
        var reason = request.Reason.Trim();
        if (reason.Length == 0)
        {
            return BadRequest("A decision reason is required.");
        }

        var decidedAt = DateTimeOffset.UtcNow;
        var updatedCount = await database.PurchaseDocuments
            .Where(item => item.Id == id && item.Status == PurchaseDocumentStatus.PendingApproval)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(item => item.Status, decision)
                .SetProperty(item => item.DecisionReason, reason)
                .SetProperty(item => item.DecidedAt, decidedAt)
                .SetProperty(item => item.UpdatedAt, decidedAt), cancellationToken);

        if (updatedCount == 0)
        {
            var exists = await database.PurchaseDocuments.AnyAsync(item => item.Id == id, cancellationToken);
            return exists
                ? Conflict("This document has already been decided and cannot be approved or rejected again.")
                : NotFound();
        }

        var document = await database.PurchaseDocuments.AsNoTracking()
            .Include(item => item.Attachments)
            .SingleAsync(item => item.Id == id, cancellationToken);
        return Ok(ToResponse(document));
    }

    private static PurchaseDocumentResponse ToResponse(PurchaseDocument document) => new(
        document.Id,
        document.DocumentNumber,
        document.Title,
        document.SupplierName,
        document.RequestedBy,
        document.RequestDate,
        document.Amount,
        document.Currency,
        document.Details,
        document.Status,
        document.DecisionReason,
        document.DecidedAt,
        document.CreatedAt,
        document.UpdatedAt,
        document.Attachments.Select(ToResponse).ToList());

    private static PurchaseAttachmentResponse ToResponse(PurchaseAttachment attachment) => new(
        attachment.Id,
        attachment.OriginalFileName,
        attachment.ContentType,
        attachment.SizeBytes,
        attachment.UploadedAt);

    private static string? NormalizeOptionalText(string? value) =>
        string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static int GetDocumentNumberSequence(string documentNumber, string prefix) =>
        documentNumber.StartsWith(prefix, StringComparison.Ordinal) &&
        int.TryParse(
            documentNumber.AsSpan(prefix.Length),
            NumberStyles.None,
            CultureInfo.InvariantCulture,
            out var sequence)
            ? sequence
            : 0;
}
