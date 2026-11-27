import { Component, computed, ElementRef, HostListener, OnInit, signal, viewChild } from '@angular/core'
import { FormsModule } from '@angular/forms'
import Swal from 'sweetalert2'
import { ApprovalDocument, CreatePurchaseDocumentRequest, Decision, DocumentStatus } from './purchase-document.model'
import { PurchaseDocumentsService } from './purchase-documents.service'

type AppPage = 'overview' | 'approvals' | 'history' | 'create'
type StatusFilter = 'all' | DocumentStatus
type ChartMode = 'area' | 'stack'

interface PurchaseRequestForm {
  title: string
  supplierName: string
  requestedBy: string
  requestDate: string
  amount: string
  currency: string
  details: string
}

@Component({
  selector: 'app-root',
  imports: [FormsModule],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  readonly documents = signal<ApprovalDocument[]>([])
  readonly activePage = signal<AppPage>('overview')
  readonly activeFilter = signal<StatusFilter>('all')
  readonly chartMode = signal<ChartMode>('stack')
  readonly overviewYear = signal(new Date().getFullYear())
  readonly searchQuery = signal('')
  readonly selectedIds = signal<string[]>([])
  readonly selectedDocument = signal<ApprovalDocument | null>(null)
  readonly decision = signal<Decision | null>(null)
  readonly reasonInput = signal('')
  readonly modalError = signal('')
  readonly loading = signal(true)
  readonly loadError = signal('')
  readonly createSubmitting = signal(false)
  readonly createError = signal('')
  readonly decisionSubmitting = signal(false)
  readonly exportingReport = signal(false)
  readonly overviewReport = viewChild<ElementRef<HTMLElement>>('overviewReport')
  readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput')

  readonly currentYear = new Date().getFullYear()
  readonly todayLabel = new Intl.DateTimeFormat('th-TH', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date())

  createForm: PurchaseRequestForm = this.createEmptyPurchaseRequest()

  readonly counts = computed(() => {
    const docs = this.documents()
    return {
      all: docs.length,
      pending: docs.filter((doc) => doc.status === 'pending').length,
      approved: docs.filter((doc) => doc.status === 'approved').length,
      rejected: docs.filter((doc) => doc.status === 'rejected').length,
    }
  })

  readonly searchedDocuments = computed(() => {
    const query = this.searchQuery().trim().toLocaleLowerCase('th')
    return this.documents().filter((doc) => {
      const searchable = [doc.documentNo, doc.title, doc.requester, doc.supplier]
        .join(' ')
        .toLocaleLowerCase('th')
      return !query || searchable.includes(query)
    })
  })

  readonly filteredDocuments = computed(() =>
    this.searchedDocuments().filter((doc) =>
      this.activeFilter() === 'all' || doc.status === this.activeFilter(),
    ),
  )

  readonly historyDocuments = this.searchedDocuments

  readonly visiblePendingIds = computed(() =>
    this.filteredDocuments().filter((doc) => doc.status === 'pending').map((doc) => doc.id),
  )

  readonly selectedPendingCount = computed(() =>
    this.selectedIds().filter((id) =>
      this.documents().some((doc) => doc.id === id && doc.status === 'pending'),
    ).length,
  )

  readonly allVisibleSelected = computed(() => {
    const visible = this.visiblePendingIds()
    return visible.length > 0 && visible.every((id) => this.selectedIds().includes(id))
  })

  readonly monthlyStatusCounts = computed(() => {
    const docs = this.documents()
    const year = this.overviewYear()
    const monthFormatter = new Intl.DateTimeFormat('th-TH', { month: 'short' })
    return Array.from({ length: 12 }, (_, monthIndex) => {
      const monthDocuments = docs.filter((doc) => {
        const requestDate = new Date(`${doc.requestDate}T00:00:00`)
        return requestDate.getFullYear() === year && requestDate.getMonth() === monthIndex
      })
      return {
        label: monthFormatter.format(new Date(year, monthIndex, 1)),
        x: 77 + monthIndex * 68,
        total: monthDocuments.length,
        counts: {
          pending: monthDocuments.filter((doc) => doc.status === 'pending').length,
          approved: monthDocuments.filter((doc) => doc.status === 'approved').length,
          rejected: monthDocuments.filter((doc) => doc.status === 'rejected').length,
        },
      }
    })
  })

  readonly chartMaxCount = computed(() =>
    Math.max(0, ...this.monthlyStatusCounts().map((month) => month.total)),
  )

  readonly chartScaleMax = computed(() => Math.max(4, Math.ceil(this.chartMaxCount() / 4) * 4))

  readonly chartTicks = computed(() =>
    Array.from({ length: 5 }, (_, index) => index * this.chartScaleMax() / 4),
  )

  readonly hasYearDocuments = computed(() => this.chartMaxCount() > 0)

  readonly stackedChartMonths = computed(() =>
    this.monthlyStatusCounts().map((month) => {
      let accumulated = 0
      const segments = (['pending', 'approved', 'rejected'] as const).map((status) => {
        const count = month.counts[status]
        const height = count / this.chartScaleMax() * 220
        const y = 245 - (accumulated + count) / this.chartScaleMax() * 220
        accumulated += count
        return { status, count, y, height }
      })
      return { ...month, segments }
    }),
  )

  readonly areaChartSeries = computed(() =>
    (['pending', 'approved', 'rejected'] as const).map((status) => {
      const points = this.monthlyStatusCounts().map((month) => ({
        x: month.x + 19,
        y: this.chartY(month.counts[status]),
        count: month.counts[status],
        label: month.label,
      }))
      const linePath = points
        .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
        .join(' ')
      return {
        status,
        points,
        linePath,
        areaPath: `${linePath} L ${points[points.length - 1].x} 245 L ${points[0].x} 245 Z`,
      }
    }),
  )

  readonly areaTotalSeries = computed(() => {
    const points = this.monthlyStatusCounts().map((month) => ({
      x: month.x + 19,
      y: 245 - month.total / this.chartScaleMax() * 220,
      count: month.total,
      label: month.label,
    }))
    const linePath = points
      .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
      .join(' ')
    return { points, linePath }
  })

  readonly statusLabels: Record<DocumentStatus, string> = {
    pending: 'รออนุมัติ',
    approved: 'อนุมัติแล้ว',
    rejected: 'ไม่อนุมัติ',
  }

  private readonly toast = Swal.mixin({
    toast: true,
    position: 'top-end',
    showConfirmButton: false,
    timer: 3500,
    timerProgressBar: true,
    customClass: { popup: 'app-swal-toast' },
  })

  constructor(private readonly purchaseDocuments: PurchaseDocumentsService) {}

  ngOnInit(): void {
    void this.refreshDocuments()
  }

  get documentNumberPattern(): string {
    const [year, month] = this.createForm.requestDate.split('-')
    return year && month ? `IT03-${year}${month}-###` : 'IT03-YYYYMM-###'
  }

  get statusTabs(): { id: StatusFilter; label: string; count: number }[] {
    const counts = this.counts()
    return [
      { id: 'all', label: 'ทั้งหมด', count: counts.all },
      { id: 'pending', label: 'รออนุมัติ', count: counts.pending },
      { id: 'approved', label: 'อนุมัติแล้ว', count: counts.approved },
      { id: 'rejected', label: 'ไม่อนุมัติ', count: counts.rejected },
    ]
  }

  async refreshDocuments(): Promise<void> {
    this.loading.set(true)
    this.loadError.set('')
    try {
      this.documents.set(await this.purchaseDocuments.getAll())
      const validPending = new Set(
        this.documents().filter((doc) => doc.status === 'pending').map((doc) => doc.id),
      )
      this.selectedIds.update((ids) => ids.filter((id) => validPending.has(id)))
    } catch (error) {
      this.loadError.set(error instanceof Error ? error.message : 'โหลดรายการเอกสารไม่สำเร็จ')
      console.error('Unable to load purchase documents:', error)
    } finally {
      this.loading.set(false)
    }
  }

  openPage(page: AppPage): void {
    if (page === 'history') this.searchQuery.set('')
    if (page === 'create') this.createError.set('')
    this.activePage.set(page)
  }

  openApprovals(filter: StatusFilter): void {
    this.activeFilter.set(filter)
    this.openPage('approvals')
  }

  displayDocuments(): ApprovalDocument[] {
    return this.activePage() === 'history' ? this.historyDocuments() : this.filteredDocuments()
  }

  pointStatusLabel(status: DocumentStatus): string {
    return this.statusLabels[status]
  }

  shiftOverviewYear(amount: number): void {
    this.overviewYear.update((year) => year + amount)
  }

  showCurrentOverviewYear(): void {
    this.overviewYear.set(new Date().getFullYear())
  }

  chartY(value: number): number {
    return 245 - value / this.chartScaleMax() * 220
  }

  formatCurrency(amount: number, currency: string): string {
    try {
      return new Intl.NumberFormat('th-TH', {
        style: 'currency',
        currency,
        maximumFractionDigits: 2,
      }).format(amount)
    } catch {
      return `${new Intl.NumberFormat('th-TH', { maximumFractionDigits: 2 }).format(amount)} ${currency}`
    }
  }

  toggleSelection(id: string): void {
    const doc = this.documents().find((item) => item.id === id)
    if (!doc || doc.status !== 'pending') return
    this.selectedIds.update((ids) =>
      ids.includes(id) ? ids.filter((selectedId) => selectedId !== id) : [...ids, id],
    )
  }

  toggleVisibleSelection(): void {
    const visible = this.visiblePendingIds()
    if (this.allVisibleSelected()) {
      this.selectedIds.update((ids) => ids.filter((id) => !visible.includes(id)))
      return
    }
    this.selectedIds.update((ids) => [...new Set([...ids, ...visible])])
  }

  openDecision(decision: Decision): void {
    if (this.selectedPendingCount() === 0 || this.loading() || this.loadError()) return
    this.decision.set(decision)
    this.reasonInput.set('')
    this.modalError.set('')
  }

  closeDecision(force = false): void {
    if (this.decisionSubmitting() && !force) return
    this.decision.set(null)
    this.reasonInput.set('')
    this.modalError.set('')
  }

  async confirmDecision(): Promise<void> {
    const reason = this.reasonInput().trim()
    if (!reason) {
      this.modalError.set('กรุณาระบุเหตุผลก่อนยืนยัน')
      return
    }
    const decision = this.decision()
    if (!decision || this.decisionSubmitting()) return

    const ids = this.selectedIds().filter((id) =>
      this.documents().some((doc) => doc.id === id && doc.status === 'pending'),
    )
    this.decisionSubmitting.set(true)
    try {
      const results = await Promise.allSettled(
        ids.map((id) => this.purchaseDocuments.decide(id, decision, reason)),
      )
      const succeeded = results.filter((result) => result.status === 'fulfilled').length
      const failed = results.length - succeeded
      this.selectedIds.set([])
      this.closeDecision(true)
      await this.refreshDocuments()
      if (failed > 0) {
        const firstFailure = results.find((result) => result.status === 'rejected')
        const detail = firstFailure?.status === 'rejected' && firstFailure.reason instanceof Error
          ? `: ${firstFailure.reason.message}`
          : ''
        this.showToast(`สำเร็จ ${succeeded}/${ids.length} รายการ; ${failed} รายการไม่สำเร็จ${detail}`, 'warning')
      } else {
        this.showToast(`อัปเดตสถานะเอกสาร ${succeeded} รายการเรียบร้อยแล้ว`)
      }
    } finally {
      this.decisionSubmitting.set(false)
    }
  }

  openDetails(document: ApprovalDocument): void {
    this.selectedDocument.set(document)
  }

  closeDetails(): void {
    this.selectedDocument.set(null)
  }

  resetCreateForm(): void {
    if (this.createSubmitting()) return
    this.createError.set('')
    this.createForm = this.createEmptyPurchaseRequest()
  }

  async submitCreateRequest(): Promise<void> {
    if (this.createSubmitting()) return
    const amount = Number(this.createForm.amount)
    if (!Number.isFinite(amount) || amount <= 0) {
      this.createError.set('กรุณาระบุมูลค่าที่มากกว่า 0')
      return
    }

    this.createSubmitting.set(true)
    this.createError.set('')
    try {
      const request: CreatePurchaseDocumentRequest = {
        title: this.createForm.title.trim(),
        supplierName: this.createForm.supplierName.trim(),
        requestedBy: this.createForm.requestedBy.trim(),
        requestDate: this.createForm.requestDate,
        amount,
        currency: this.createForm.currency.trim().toUpperCase(),
        details: this.createForm.details.trim() || null,
      }
      const created = await this.purchaseDocuments.create(request)
      this.documents.update((docs) => [created, ...docs.filter((doc) => doc.id !== created.id)])
      this.selectedIds.set([])
      this.activeFilter.set('all')
      this.searchQuery.set('')
      this.createError.set('')
      this.createForm = this.createEmptyPurchaseRequest()
      this.showToast(`สร้างคำขอ ${created.documentNo} เรียบร้อยแล้ว`)
      await this.refreshDocuments()
      if (this.loadError()) this.showToast('เพิ่มคำขอสำเร็จ แต่โหลดรายการล่าสุดไม่สำเร็จ', 'warning')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'เพิ่มคำขอไม่สำเร็จ'
      this.createError.set(message)
      this.showToast(message, 'error')
      console.error('Unable to create purchase document:', error)
    } finally {
      this.createSubmitting.set(false)
    }
  }

  async exportOverviewPdf(): Promise<void> {
    const reportElement = this.overviewReport()?.nativeElement
    if (this.exportingReport()) return
    if (!reportElement) {
      this.showToast('ไม่พบข้อมูลรายงานสำหรับส่งออก', 'error')
      console.error('Unable to export overview PDF: report content is missing')
      return
    }

    this.exportingReport.set(true)
    try {
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      await document.fonts.ready
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas'),
        import('jspdf'),
      ])
      const canvas = await html2canvas(reportElement, {
        backgroundColor: '#0b1120',
        scale: 2,
        useCORS: true,
        logging: false,
      })
      const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
      const margin = 10
      const pageWidth = pdf.internal.pageSize.getWidth() - margin * 2
      const pageHeight = pdf.internal.pageSize.getHeight() - margin * 2
      const scale = Math.min(pageWidth / canvas.width, pageHeight / canvas.height)
      const imageWidth = canvas.width * scale
      const imageHeight = canvas.height * scale
      const x = (pdf.internal.pageSize.getWidth() - imageWidth) / 2
      const y = (pdf.internal.pageSize.getHeight() - imageHeight) / 2
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', x, y, imageWidth, imageHeight)
      pdf.save(`purchase-approval-overview-${this.overviewYear()}.pdf`)
      this.showToast('ส่งออกรายงาน PDF เรียบร้อยแล้ว')
    } catch (error) {
      const detail = error instanceof Error ? `: ${error.message}` : ''
      this.showToast(`ส่งออกรายงาน PDF ไม่สำเร็จ${detail}`, 'error')
      console.error('Unable to export overview PDF:', error)
    } finally {
      this.exportingReport.set(false)
    }
  }

  showToast(message: string, icon: 'success' | 'error' | 'warning' | 'info' = 'success'): void {
    void this.toast.fire({ icon, title: message })
  }

  @HostListener('document:keydown', ['$event'])
  handleKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (this.decision()) this.closeDecision()
      else if (this.selectedDocument()) this.closeDetails()
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault()
      this.searchInput()?.nativeElement.focus()
    }
  }

  private createEmptyPurchaseRequest(): PurchaseRequestForm {
    const date = new Date()
    return {
      title: '',
      supplierName: '',
      requestedBy: '',
      requestDate: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
      amount: '',
      currency: 'THB',
      details: '',
    }
  }
}
