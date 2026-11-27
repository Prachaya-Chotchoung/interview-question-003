using api.net.example.com.Models;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace api.net.example.com.Data;

public static class PurchaseDatabaseInitializer
{
    public static async Task InitializeAsync(IServiceProvider services)
    {
        await using var scope = services.CreateAsyncScope();
        var database = scope.ServiceProvider.GetRequiredService<PurchaseDbContext>();
        await database.Database.EnsureCreatedAsync();

        if (await database.PurchaseDocuments.AnyAsync())
        {
            return;
        }

        var now = DateTimeOffset.UtcNow;
        database.PurchaseDocuments.AddRange(
            new PurchaseDocument
            {
                Id = Guid.Parse("c60f3996-f420-4c8a-9ea1-a7b1a1ed6fe1"),
                DocumentNumber = "IT03-2026-001",
                Title = "จัดซื้อคอมพิวเตอร์สำหรับพนักงานใหม่",
                SupplierName = "บริษัท ตัวอย่างไอที จำกัด",
                RequestedBy = "ฝ่ายเทคโนโลยีสารสนเทศ",
                RequestDate = DateOnly.FromDateTime(now.UtcDateTime),
                Amount = 85000m,
                Currency = "THB",
                Details = "คอมพิวเตอร์ตั้งโต๊ะพร้อมจอภาพ จำนวน 2 ชุด",
                Status = PurchaseDocumentStatus.PendingApproval,
                CreatedAt = now,
                UpdatedAt = now
            },
            new PurchaseDocument
            {
                Id = Guid.Parse("d04e20d4-d4d4-4474-a6d9-2cbfe7040d5f"),
                DocumentNumber = "IT03-2026-002",
                Title = "ต่ออายุซอฟต์แวร์ระบบงาน",
                SupplierName = "บริษัท ซอฟต์แวร์ตัวอย่าง จำกัด",
                RequestedBy = "ฝ่ายเทคโนโลยีสารสนเทศ",
                RequestDate = DateOnly.FromDateTime(now.UtcDateTime.AddDays(-3)),
                Amount = 24000m,
                Currency = "THB",
                Details = "ค่าบริการรายปี",
                Status = PurchaseDocumentStatus.Approved,
                DecisionReason = "อนุมัติตามงบประมาณที่ได้รับจัดสรร",
                DecidedAt = now.AddDays(-2),
                CreatedAt = now.AddDays(-3),
                UpdatedAt = now.AddDays(-2)
            },
            new PurchaseDocument
            {
                Id = Guid.Parse("aa68a660-5111-4d58-a84a-4a46fe65ddaf"),
                DocumentNumber = "IT03-2026-003",
                Title = "จัดซื้ออุปกรณ์เครือข่าย",
                SupplierName = "บริษัท เน็ตเวิร์กตัวอย่าง จำกัด",
                RequestedBy = "ฝ่ายเทคโนโลยีสารสนเทศ",
                RequestDate = DateOnly.FromDateTime(now.UtcDateTime.AddDays(-5)),
                Amount = 51000m,
                Currency = "THB",
                Details = "อุปกรณ์เครือข่ายสำหรับห้องประชุม",
                Status = PurchaseDocumentStatus.Rejected,
                DecisionReason = "ขอรายละเอียดคุณสมบัติอุปกรณ์และใบเสนอราคาเพิ่มเติม",
                DecidedAt = now.AddDays(-4),
                CreatedAt = now.AddDays(-5),
                UpdatedAt = now.AddDays(-4)
            });

        await database.SaveChangesAsync();
    }
}
