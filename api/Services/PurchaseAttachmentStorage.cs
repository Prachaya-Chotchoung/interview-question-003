using Microsoft.AspNetCore.Http;

namespace api.net.example.com.Services;

public sealed class PurchaseAttachmentStorage(string storageDirectory)
{
    public const long MaxFileSizeBytes = 10 * 1024 * 1024;

    public async Task<StoredAttachment> SaveAsync(IFormFile file, CancellationToken cancellationToken)
    {
        if (file.Length <= 0 || file.Length > MaxFileSizeBytes)
        {
            throw new InvalidOperationException("Each attachment must be between 1 byte and 10 MB.");
        }

        Directory.CreateDirectory(storageDirectory);
        var id = Guid.NewGuid();
        var storedFileName = $"{id:N}.bin";
        var path = GetPath(storedFileName);
        var copyCompleted = false;
        try
        {
            await using var target = new FileStream(path, FileMode.CreateNew, FileAccess.Write, FileShare.None, 81920, useAsync: true);
            await file.CopyToAsync(target, cancellationToken);
            copyCompleted = true;
        }
        finally
        {
            if (!copyCompleted && File.Exists(path))
            {
                File.Delete(path);
            }
        }

        var fileName = Path.GetFileName(file.FileName.Replace('\\', '/'));
        if (string.IsNullOrWhiteSpace(fileName))
        {
            fileName = "attachment";
        }

        if (fileName.Length > 255)
        {
            fileName = fileName[^255..];
        }

        return new StoredAttachment(
            id,
            fileName,
            storedFileName,
            string.IsNullOrWhiteSpace(file.ContentType) ? "application/octet-stream" : file.ContentType,
            file.Length);
    }

    public string GetPath(string storedFileName) => Path.Combine(storageDirectory, storedFileName);

    public void Delete(string storedFileName)
    {
        var path = GetPath(storedFileName);
        if (File.Exists(path))
        {
            File.Delete(path);
        }
    }
}

public sealed record StoredAttachment(
    Guid Id,
    string OriginalFileName,
    string StoredFileName,
    string ContentType,
    long SizeBytes);
