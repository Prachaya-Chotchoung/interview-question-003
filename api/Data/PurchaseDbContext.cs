using api.net.example.com.Models;
using Microsoft.EntityFrameworkCore;

namespace api.net.example.com.Data;

public sealed class PurchaseDbContext(DbContextOptions<PurchaseDbContext> options) : DbContext(options)
{
    public DbSet<PurchaseDocument> PurchaseDocuments => Set<PurchaseDocument>();
    public DbSet<PurchaseAttachment> PurchaseAttachments => Set<PurchaseAttachment>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        var document = modelBuilder.Entity<PurchaseDocument>();
        document.HasKey(item => item.Id);
        document.HasIndex(item => item.DocumentNumber).IsUnique();
        document.Property(item => item.DocumentNumber).HasMaxLength(50).IsRequired();
        document.Property(item => item.Title).HasMaxLength(200).IsRequired();
        document.Property(item => item.SupplierName).HasMaxLength(200).IsRequired();
        document.Property(item => item.RequestedBy).HasMaxLength(150).IsRequired();
        document.Property(item => item.Amount).HasPrecision(18, 2);
        document.Property(item => item.Currency).HasMaxLength(3).IsRequired();
        document.Property(item => item.Status).HasConversion<string>().HasMaxLength(30);
        document.Property(item => item.DecisionReason).HasMaxLength(2000);
        document.HasMany(item => item.Attachments)
            .WithOne(item => item.PurchaseDocument)
            .HasForeignKey(item => item.PurchaseDocumentId)
            .OnDelete(DeleteBehavior.Cascade);

        var attachment = modelBuilder.Entity<PurchaseAttachment>();
        attachment.HasKey(item => item.Id);
        attachment.Property(item => item.OriginalFileName).HasMaxLength(255).IsRequired();
        attachment.Property(item => item.StoredFileName).HasMaxLength(100).IsRequired();
        attachment.Property(item => item.ContentType).HasMaxLength(200).IsRequired();
    }
}
