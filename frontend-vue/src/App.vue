<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, reactive, ref } from 'vue'
import Swal from 'sweetalert2'
import {
  createPurchaseDocument,
  decidePurchaseDocument,
  getPurchaseDocuments,
  type ApprovalDocument,
  type Decision,
  type DocumentStatus,
} from './api/purchaseDocuments'

type StatusFilter = 'all' | DocumentStatus
type AppPage = 'overview' | 'approvals' | 'history' | 'create'
type OverviewChartMode = 'area' | 'stack'
type ToastIcon = 'success' | 'error' | 'warning' | 'info'

interface PurchaseRequestForm {
  title: string
  supplierName: string
  requestedBy: string
  requestDate: string
  amount: string
  currency: string
  details: string
}

const documents = ref<ApprovalDocument[]>([])
const activePage = ref<AppPage>('overview')
const selectedIds = ref<string[]>([])
const activeFilter = ref<StatusFilter>('all')
const overviewChartMode = ref<OverviewChartMode>('stack')
const searchQuery = ref('')
const searchInput = ref<HTMLInputElement | null>(null)
const decision = ref<Decision | null>(null)
const detailDocument = ref<ApprovalDocument | null>(null)
const overviewReportRef = ref<HTMLElement | null>(null)
const exportingReport = ref(false)
const reasonInput = ref('')
const modalError = ref('')
const createSubmitting = ref(false)
const createError = ref('')
const loading = ref(true)
const decisionSubmitting = ref(false)
const loadError = ref('')
const todayLabel = new Intl.DateTimeFormat('th-TH', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
}).format(new Date())
const currentYear = new Date().getFullYear()
const overviewYear = ref(new Date().getFullYear())
const toast = Swal.mixin({
  toast: true,
  position: 'top-end',
  showConfirmButton: false,
  timer: 3500,
  timerProgressBar: true,
  customClass: { popup: 'app-swal-toast' },
})

function createEmptyPurchaseRequest(): PurchaseRequestForm {
  const date = new Date()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return {
    title: '',
    supplierName: '',
    requestedBy: '',
    requestDate: `${date.getFullYear()}-${month}-${day}`,
    amount: '',
    currency: 'THB',
    details: '',
  }
}

const createForm = reactive<PurchaseRequestForm>(createEmptyPurchaseRequest())
const documentNumberPattern = computed(() => {
  const [year, month] = createForm.requestDate.split('-')
  return year && month ? `IT03-${year}${month}-###` : 'IT03-YYYYMM-###'
})

const counts = computed(() => ({
  all: documents.value.length,
  pending: documents.value.filter((document) => document.status === 'pending').length,
  approved: documents.value.filter((document) => document.status === 'approved').length,
  rejected: documents.value.filter((document) => document.status === 'rejected').length,
}))

const chartTop = 25
const chartHeight = 220
const chartBottom = chartTop + chartHeight
const chartFirstBarX = 77
const chartMonthStep = 68
const chartBarWidth = 38

const monthlyStatusCounts = computed(() => {
  const monthFormatter = new Intl.DateTimeFormat('th-TH', { month: 'short' })
  return Array.from({ length: 12 }, (_, monthIndex) => {
    const monthDocuments = documents.value.filter((document) => {
      const requestDate = new Date(`${document.requestDate}T00:00:00`)
      return requestDate.getFullYear() === overviewYear.value && requestDate.getMonth() === monthIndex
    })
    return {
      label: monthFormatter.format(new Date(overviewYear.value, monthIndex, 1)),
      x: chartFirstBarX + monthIndex * chartMonthStep,
      total: monthDocuments.length,
      counts: {
        pending: monthDocuments.filter((document) => document.status === 'pending').length,
        approved: monthDocuments.filter((document) => document.status === 'approved').length,
        rejected: monthDocuments.filter((document) => document.status === 'rejected').length,
      },
    }
  })
})

const chartMaxCount = computed(() =>
  Math.max(0, ...monthlyStatusCounts.value.map((month) => month.total)),
)
const chartScaleMax = computed(() => Math.max(4, Math.ceil(chartMaxCount.value / 4) * 4))
const stackedChartMonths = computed(() =>
  monthlyStatusCounts.value.map((month) => {
    let accumulated = 0
    const segments = (['pending', 'approved', 'rejected'] as const).map((status) => {
      const count = month.counts[status]
      const height = count / chartScaleMax.value * chartHeight
      const y = chartBottom - (accumulated + count) / chartScaleMax.value * chartHeight
      accumulated += count
      return { status, count, y, height }
    })
    return { ...month, segments }
  }),
)
const areaChartSeries = computed(() =>
  (['pending', 'approved', 'rejected'] as const).map((status) => {
    const points = monthlyStatusCounts.value.map((month) => ({
      x: month.x + chartBarWidth / 2,
      y: chartY(month.counts[status]),
      count: month.counts[status],
      label: month.label,
    }))
    const linePath = points
      .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
      .join(' ')
    const firstPoint = points[0]
    const lastPoint = points[points.length - 1]

    return {
      status,
      points,
      linePath,
      areaPath: `${linePath} L ${lastPoint.x} ${chartBottom} L ${firstPoint.x} ${chartBottom} Z`,
    }
  }),
)
const areaTotalSeries = computed(() => {
  const points = monthlyStatusCounts.value.map((month) => ({
    x: month.x + chartBarWidth / 2,
    y: chartBottom - month.total / chartScaleMax.value * chartHeight,
    count: month.total,
    label: month.label,
  }))
  const linePath = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`)
    .join(' ')
  return { points, linePath }
})
const chartTicks = computed(() =>
  Array.from({ length: 5 }, (_, index) => index * chartScaleMax.value / 4),
)
const hasYearDocuments = computed(() => chartMaxCount.value > 0)

function chartY(value: number) {
  return chartBottom - value / chartScaleMax.value * chartHeight
}

function shiftOverviewYear(amount: number) {
  overviewYear.value += amount
}

function showCurrentOverviewYear() {
  overviewYear.value = new Date().getFullYear()
}

async function exportOverviewPdf() {
  const reportElement = overviewReportRef.value
  if (exportingReport.value) return
  if (!reportElement) {
    showToast('ไม่พบข้อมูลรายงานสำหรับส่งออก', 'error')
    console.error('Unable to export overview PDF: report content is missing')
    return
  }

  exportingReport.value = true
  try {
    await nextTick()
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
    pdf.save(`purchase-approval-overview-${overviewYear.value}.pdf`)
    showToast('ส่งออกรายงาน PDF เรียบร้อยแล้ว')
  } catch (error) {
    const detail = error instanceof Error ? `: ${error.message}` : ''
    showToast(`ส่งออกรายงาน PDF ไม่สำเร็จ${detail}`, 'error')
    console.error('Unable to export overview PDF:', error)
  } finally {
    exportingReport.value = false
  }
}

const searchedDocuments = computed(() => {
  const query = searchQuery.value.trim().toLocaleLowerCase('th')
  return documents.value.filter((document) => {
    const searchableText = [
      document.documentNo,
      document.title,
      document.requester,
      document.supplier,
    ].join(' ').toLocaleLowerCase('th')
    return !query || searchableText.includes(query)
  })
})
const filteredDocuments = computed(() =>
  searchedDocuments.value.filter((document) =>
    activeFilter.value === 'all' || document.status === activeFilter.value,
  ),
)
const historyDocuments = searchedDocuments

const visiblePendingIds = computed(() =>
  filteredDocuments.value
    .filter((document) => document.status === 'pending')
    .map((document) => document.id),
)
const selectedPendingCount = computed(
  () => selectedIds.value.filter((id) => documents.value.some((document) => document.id === id && document.status === 'pending')).length,
)
const allVisibleSelected = computed(
  () => visiblePendingIds.value.length > 0 && visiblePendingIds.value.every((id) => selectedIds.value.includes(id)),
)

function toggleSelection(id: string) {
  const document = documents.value.find((item) => item.id === id)
  if (!document || document.status !== 'pending') return
  selectedIds.value = selectedIds.value.includes(id)
    ? selectedIds.value.filter((selectedId) => selectedId !== id)
    : [...selectedIds.value, id]
}

function toggleVisibleSelection() {
  if (allVisibleSelected.value) {
    selectedIds.value = selectedIds.value.filter((id) => !visiblePendingIds.value.includes(id))
    return
  }
  selectedIds.value = [...new Set([...selectedIds.value, ...visiblePendingIds.value])]
}

function openDecision(nextDecision: Decision) {
  if (selectedPendingCount.value === 0 || loading.value || loadError.value) return
  decision.value = nextDecision
  reasonInput.value = ''
  modalError.value = ''
}

function closeModal(force = false) {
  if (decisionSubmitting.value && !force) return
  decision.value = null
  reasonInput.value = ''
  modalError.value = ''
}

function openDocumentDetails(document: ApprovalDocument) {
  detailDocument.value = document
}

function closeDocumentDetails() {
  detailDocument.value = null
}

function openHistoryPage() {
  searchQuery.value = ''
  activePage.value = 'history'
}

function openCreatePage() {
  createError.value = ''
  activePage.value = 'create'
}

function resetCreateForm() {
  if (createSubmitting.value) return
  createError.value = ''
  Object.assign(createForm, createEmptyPurchaseRequest())
}

async function submitCreateRequest() {
  if (createSubmitting.value) return

  const amount = Number(createForm.amount)
  if (!Number.isFinite(amount) || amount <= 0) {
    createError.value = 'กรุณาระบุมูลค่าที่มากกว่า 0'
    return
  }

  createSubmitting.value = true
  createError.value = ''
  try {
    const created = await createPurchaseDocument({
      title: createForm.title.trim(),
      supplierName: createForm.supplierName.trim(),
      requestedBy: createForm.requestedBy.trim(),
      requestDate: createForm.requestDate,
      amount,
      currency: createForm.currency.trim().toUpperCase(),
      details: createForm.details.trim() || null,
    })

    documents.value = [created, ...documents.value.filter((document) => document.id !== created.id)]
    selectedIds.value = []
    activeFilter.value = 'all'
    searchQuery.value = ''
    Object.assign(createForm, createEmptyPurchaseRequest())
    showToast(`สร้างคำขอ ${created.documentNo} เรียบร้อยแล้ว`)

    await refreshDocuments()
    if (loadError.value) {
      showToast('เพิ่มคำขอสำเร็จ แต่โหลดรายการล่าสุดไม่สำเร็จ', 'warning')
    }
  } catch (error) {
    createError.value = error instanceof Error ? error.message : 'เพิ่มคำขอไม่สำเร็จ'
    showToast(createError.value, 'error')
    console.error('Unable to create purchase document:', error)
  } finally {
    createSubmitting.value = false
  }
}

async function refreshDocuments() {
  loading.value = true
  loadError.value = ''
  try {
    documents.value = await getPurchaseDocuments()
    selectedIds.value = selectedIds.value.filter((id) =>
      documents.value.some((document) => document.id === id && document.status === 'pending'),
    )
  } catch (error) {
    loadError.value = error instanceof Error ? error.message : 'โหลดรายการเอกสารไม่สำเร็จ'
    console.error('Unable to load purchase documents:', error)
  } finally {
    loading.value = false
  }
}

async function confirmDecision() {
  const reason = reasonInput.value.trim()
  if (!reason) {
    modalError.value = 'กรุณาระบุเหตุผลก่อนยืนยัน'
    return
  }
  if (!decision.value || decisionSubmitting.value) return

  const count = selectedPendingCount.value
  const action = decision.value
  decisionSubmitting.value = true
  try {
    const results = await Promise.allSettled(
      selectedIds.value.map((id) => decidePurchaseDocument(id, action, reason)),
    )
    const succeeded = results.filter((result) => result.status === 'fulfilled').length
    const failedResult = results.find((result) => result.status === 'rejected')
    selectedIds.value = []
    closeModal(true)
    await refreshDocuments()

    if (failedResult?.status === 'rejected') {
      const detail = failedResult.reason instanceof Error ? failedResult.reason.message : 'โปรดลองอีกครั้ง'
      showToast(`สำเร็จ ${succeeded}/${count} รายการ; ${count - succeeded} รายการไม่สำเร็จ: ${detail}`, 'warning')
      return
    }
    showToast(`อัปเดตสถานะเอกสาร ${succeeded} รายการเรียบร้อยแล้ว`)
  } finally {
    decisionSubmitting.value = false
  }
}

function showToast(message: string, icon: ToastIcon = 'success') {
  void toast.fire({ icon, title: message })
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    if (decision.value) closeModal()
    else if (detailDocument.value) closeDocumentDetails()
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault()
    searchInput.value?.focus()
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
  void refreshDocuments()
})
onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown)
})

const statusLabels: Record<DocumentStatus, string> = {
  pending: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว',
  rejected: 'ไม่อนุมัติ',
}
</script>

<template>
  <div class="app-shell">
    <aside class="sidebar">
      <a class="brand" href="#" aria-label="example.com หน้าหลัก" @click.prevent="activePage = 'overview'">
        <span class="brand-mark">e</span>
        <span class="brand-name">example<span>.com</span></span>
      </a>

      <div class="sidebar-section-label">เมนูหลัก</div>
      <nav class="side-nav" aria-label="เมนูหลัก">
        <button class="nav-link" type="button" :class="{ active: activePage === 'overview' }" :aria-current="activePage === 'overview' ? 'page' : undefined" @click="activePage = 'overview'">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg>
          <span>ภาพรวม</span>
        </button>
        <div class="sidebar-section-label sidebar-section-role">สำหรับผู้ใช้งานทั่วไป</div>
        <button class="nav-link" type="button" :class="{ active: activePage === 'create' }" :aria-current="activePage === 'create' ? 'page' : undefined" @click="openCreatePage">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.75h7l5 5v11.5H7a2 2 0 0 1-2-2v-12a2.5 2.5 0 0 1 2-2.5Z"/><path d="M14 4v5h5M12 12v5M9.5 14.5h5"/></svg>
          <span>สร้างเอกสาร</span>
        </button>
        <div class="sidebar-section-label sidebar-section-role">สำหรับผู้อนุมัติ</div>
        <button class="nav-link" type="button" :class="{ active: activePage === 'approvals' }" :aria-current="activePage === 'approvals' ? 'page' : undefined" @click="activePage = 'approvals'">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.75h7l5 5v11.5H7a2 2 0 0 1-2-2v-12a2.5 2.5 0 0 1 2-2.5Z"/><path d="M14 4v5h5M9 13h6M9 16.5h6"/></svg>
          <span>อนุมัติเอกสาร</span>
          <span class="nav-count">{{ counts.pending }}</span>
        </button>
        <button class="nav-link" type="button" :class="{ active: activePage === 'history' }" :aria-current="activePage === 'history' ? 'page' : undefined" @click="openHistoryPage">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></svg>
          <span>ประวัติรายการ</span>
        </button>
      </nav>

    </aside>

    <main class="main-content">
      <header class="topbar">
        <div class="breadcrumb"><span>หน้าหลัก</span><span class="breadcrumb-divider">/</span><strong>{{ activePage === 'overview' ? 'ภาพรวม' : activePage === 'history' ? 'ประวัติรายการ' : activePage === 'create' ? 'สร้างเอกสาร' : 'อนุมัติเอกสาร' }}</strong></div>
        <div class="topbar-actions">
          <span class="today-label">{{ todayLabel }}</span>
          <span class="top-avatar">ส</span>
        </div>
      </header>

      <div class="page-content">
        <section v-if="activePage === 'overview'" class="page-heading">
          <div>
            <div class="eyebrow"><span class="eyebrow-dot"></span> IT WORKFLOW <span class="eyebrow-divider">/</span> OVERVIEW</div>
            <h1>ภาพรวม</h1>
            <p>ดูภาพรวมจำนวนคำขอและสถานะการอนุมัติแยกตามเดือน</p>
          </div>
          <button class="overview-export-button" type="button" :disabled="loading || !!loadError || exportingReport" @click="exportOverviewPdf">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v11m0 0 4-4m-4 4-4-4M5 17v4h14v-4"/></svg>
            {{ exportingReport ? 'กำลังสร้าง PDF...' : 'ส่งออกรายงาน PDF' }}
          </button>
        </section>

        <section v-else-if="activePage === 'approvals'" class="page-heading">
          <div>
            <div class="eyebrow"><span class="eyebrow-dot"></span> IT WORKFLOW <span class="eyebrow-divider">/</span> IT 03-1</div>
            <h1>อนุมัติเอกสาร</h1>
            <p>ตรวจสอบและจัดการคำขอจากพนักงานในองค์กร</p>
          </div>
        </section>

        <section v-else-if="activePage === 'history'" class="page-heading">
          <div>
            <div class="eyebrow"><span class="eyebrow-dot"></span> IT WORKFLOW <span class="eyebrow-divider">/</span> HISTORY</div>
            <h1>ประวัติรายการ</h1>
            <p>รายการเอกสารทั้งหมด รวมทั้งรายการที่รออนุมัติ อนุมัติแล้ว และไม่อนุมัติ</p>
          </div>
        </section>

        <section v-else class="page-heading">
          <div>
            <div class="eyebrow"><span class="eyebrow-dot"></span> PROCUREMENT <span class="eyebrow-divider">/</span> NEW REQUEST</div>
            <h1>สร้างเอกสารขออนุมัติ</h1>
            <p>สำหรับผู้ใช้งานทั่วไป กรอกรายละเอียดเพื่อส่งคำขอให้ผู้มีอำนาจพิจารณา</p>
          </div>
        </section>

        <template v-if="activePage === 'overview'">
          <div ref="overviewReportRef" class="overview-report">
          <div v-if="exportingReport" class="overview-report-export-heading">
            <strong>รายงานภาพรวมคำขอจัดซื้อ</strong>
            <span>ปี {{ overviewYear }}</span>
          </div>
          <section class="stats-grid" aria-label="สรุปสถานะเอกสาร">
            <button class="stat-card" type="button" @click="activePage = 'approvals'; activeFilter = 'all'">
              <span class="stat-icon stat-icon-slate"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.75h7l5 5v11.5H7a2 2 0 0 1-2-2v-12a2.5 2.5 0 0 1 2-2.5Z"/><path d="M14 4v5h5M9 13h6M9 16.5h6"/></svg></span>
              <span class="stat-copy"><span>เอกสารทั้งหมด</span><strong>{{ counts.all }}</strong></span>
              <span class="stat-trend">รายการ</span>
            </button>
            <button class="stat-card" type="button" @click="activePage = 'approvals'; activeFilter = 'pending'">
              <span class="stat-icon stat-icon-amber"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></svg></span>
              <span class="stat-copy"><span>รออนุมัติ</span><strong>{{ counts.pending }}</strong></span>
              <span class="stat-trend trend-amber">ต้องดำเนินการ</span>
            </button>
            <button class="stat-card" type="button" @click="activePage = 'approvals'; activeFilter = 'approved'">
              <span class="stat-icon stat-icon-green"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg></span>
              <span class="stat-copy"><span>อนุมัติแล้ว</span><strong>{{ counts.approved }}</strong></span>
              <span class="stat-trend trend-green">เรียบร้อย</span>
            </button>
            <button class="stat-card" type="button" @click="activePage = 'approvals'; activeFilter = 'rejected'">
              <span class="stat-icon stat-icon-red"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg></span>
              <span class="stat-copy"><span>ไม่อนุมัติ</span><strong>{{ counts.rejected }}</strong></span>
              <span class="stat-trend trend-red">ไม่ผ่านการพิจารณา</span>
            </button>
          </section>

          <section class="stacked-chart-panel">
            <header class="stacked-chart-heading">
              <div>
                <h2>สรุปคำขอตามสถานะรายเดือน</h2>
                <p>นับเอกสารตามเดือนที่ขอ และจัดกลุ่มตามสถานะปัจจุบัน</p>
              </div>
              <div class="chart-toolbar">
                <div class="chart-mode-tabs" role="tablist" aria-label="รูปแบบกราฟ">
                  <button class="chart-mode-tab" :class="{ 'chart-mode-tab-active': overviewChartMode === 'area' }" type="button" role="tab" :aria-selected="overviewChartMode === 'area'" @click="overviewChartMode = 'area'">Area</button>
                  <button class="chart-mode-tab" :class="{ 'chart-mode-tab-active': overviewChartMode === 'stack' }" type="button" role="tab" :aria-selected="overviewChartMode === 'stack'" @click="overviewChartMode = 'stack'">Stack</button>
                </div>
                <div class="stacked-chart-year-controls" aria-label="เลือกปีที่แสดง">
                  <button class="stacked-chart-nav-button" type="button" aria-label="ปีก่อนหน้า" @click="shiftOverviewYear(-1)">‹</button>
                  <strong>{{ overviewYear }}</strong>
                  <button class="stacked-chart-nav-button" type="button" aria-label="ปีถัดไป" @click="shiftOverviewYear(1)">›</button>
                  <button class="stacked-chart-current-button" type="button" @click="showCurrentOverviewYear">ปีนี้</button>
                </div>
              </div>
            </header>
            <div class="stacked-chart-legend" aria-label="คำอธิบายสถานะ">
              <span><i class="stacked-legend-pending"></i>รออนุมัติ</span>
              <span><i class="stacked-legend-approved"></i>อนุมัติแล้ว</span>
              <span><i class="stacked-legend-rejected"></i>ไม่อนุมัติ</span>
              <span v-if="overviewChartMode === 'area'"><i class="area-total-legend-line"></i>รวมทั้งหมด</span>
            </div>
            <div v-if="loading && documents.length === 0" class="stacked-chart-message">กำลังโหลดรายการเอกสาร...</div>
            <div v-else-if="loadError" class="stacked-chart-message">
              <strong>ไม่สามารถโหลดข้อมูลจาก API</strong>
              <span>{{ loadError }}</span>
              <button class="cancel-button btn btn-outline-secondary" type="button" :disabled="loading" @click="refreshDocuments">ลองอีกครั้ง</button>
            </div>
            <div v-else-if="!hasYearDocuments" class="stacked-chart-message">
              <strong>ไม่มีรายการในปีนี้</strong>
              <span>เลือกปีอื่นเพื่อดูสรุปจำนวนคำขอ</span>
            </div>
            <div v-else class="stacked-chart-scroll">
              <svg class="stacked-chart" viewBox="0 0 900 300" role="img" :aria-label="`${overviewChartMode === 'area' ? 'Area chart' : 'Stack chart'} แสดงจำนวนเอกสารแต่ละสถานะ ปี ${overviewYear}`">
                <g v-for="tick in chartTicks" :key="tick">
                  <line x1="58" x2="870" :y1="chartY(tick)" :y2="chartY(tick)" class="stacked-chart-gridline" />
                  <text x="46" :y="chartY(tick) + 3" class="stacked-chart-axis-label" text-anchor="end">{{ tick }}</text>
                </g>
                <line x1="58" x2="870" :y1="chartBottom" :y2="chartBottom" class="stacked-chart-baseline" />
                <g v-if="overviewChartMode === 'area'">
                  <g v-for="series in areaChartSeries" :key="series.status">
                    <path :d="series.areaPath" :class="`area-series-fill area-series-fill-${series.status}`" />
                    <path :d="series.linePath" :class="`area-series-line area-series-line-${series.status}`" />
                    <circle v-for="point in series.points" :key="point.label" :cx="point.x" :cy="point.y" r="3" :class="`area-series-point area-series-point-${series.status}`">
                      <title>{{ point.label }}: {{ point.count }} รายการ{{ series.status === 'pending' ? 'รออนุมัติ' : series.status === 'approved' ? 'อนุมัติแล้ว' : 'ไม่อนุมัติ' }}</title>
                    </circle>
                  </g>
                  <path :d="areaTotalSeries.linePath" class="area-total-line" />
                  <circle v-for="point in areaTotalSeries.points" :key="point.label" :cx="point.x" :cy="point.y" r="4" class="area-total-point">
                    <title>{{ point.label }}: {{ point.count }} รายการรวมทั้งหมด</title>
                  </circle>
                </g>
                <g v-else>
                  <g v-for="(month, monthIndex) in stackedChartMonths" :key="monthIndex">
                    <g v-for="segment in month.segments" :key="segment.status">
                      <rect
                        v-if="segment.count > 0"
                        :x="month.x"
                        :y="segment.y"
                        :width="chartBarWidth"
                        :height="segment.height"
                        :class="`stacked-segment stacked-segment-${segment.status}`"
                        rx="3"
                      >
                        <title>{{ month.label }}: {{ segment.count }} รายการ{{ segment.status === 'pending' ? 'รออนุมัติ' : segment.status === 'approved' ? 'อนุมัติแล้ว' : 'ไม่อนุมัติ' }}</title>
                      </rect>
                    <text
                      v-if="segment.count > 0 && segment.height >= 20"
                      :x="month.x + chartBarWidth / 2"
                      :y="segment.y + segment.height / 2 + 3"
                      class="stacked-chart-segment-label"
                      text-anchor="middle"
                    >{{ segment.count }}</text>
                  </g>
                  <text v-if="month.total > 0" :x="month.x + chartBarWidth / 2" :y="chartY(month.total) - 7" class="stacked-chart-total-label" text-anchor="middle">{{ month.total }}</text>
                  </g>
                </g>
                <text v-for="month in monthlyStatusCounts" :key="month.label" :x="month.x + chartBarWidth / 2" y="270" class="stacked-chart-month-label" text-anchor="middle">{{ month.label }}</text>
              </svg>
            </div>
            <footer class="stacked-chart-footer">
              <span>รวม {{ counts.all }} รายการ</span>
              <span>จำนวนรายการ</span>
            </footer>
          </section>
          </div>
        </template>

        <template v-else-if="activePage === 'approvals' || activePage === 'history'">
        <section v-if="activePage === 'approvals'" class="stats-grid" aria-label="สรุปสถานะเอกสาร">
          <button class="stat-card" :class="{ 'stat-card-active': activeFilter === 'all' }" type="button" @click="activeFilter = 'all'">
            <span class="stat-icon stat-icon-slate"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.75h7l5 5v11.5H7a2 2 0 0 1-2-2v-12a2.5 2.5 0 0 1 2-2.5Z"/><path d="M14 4v5h5M9 13h6M9 16.5h6"/></svg></span>
            <span class="stat-copy"><span>เอกสารทั้งหมด</span><strong>{{ counts.all }}</strong></span>
            <span class="stat-trend">รายการ</span>
          </button>
          <button class="stat-card" :class="{ 'stat-card-active': activeFilter === 'pending' }" type="button" @click="activeFilter = 'pending'">
            <span class="stat-icon stat-icon-amber"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></svg></span>
            <span class="stat-copy"><span>รออนุมัติ</span><strong>{{ counts.pending }}</strong></span>
            <span class="stat-trend trend-amber">ต้องดำเนินการ</span>
          </button>
          <button class="stat-card" :class="{ 'stat-card-active': activeFilter === 'approved' }" type="button" @click="activeFilter = 'approved'">
            <span class="stat-icon stat-icon-green"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg></span>
            <span class="stat-copy"><span>อนุมัติแล้ว</span><strong>{{ counts.approved }}</strong></span>
            <span class="stat-trend trend-green">เรียบร้อย</span>
          </button>
          <button class="stat-card" :class="{ 'stat-card-active': activeFilter === 'rejected' }" type="button" @click="activeFilter = 'rejected'">
            <span class="stat-icon stat-icon-red"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg></span>
            <span class="stat-copy"><span>ไม่อนุมัติ</span><strong>{{ counts.rejected }}</strong></span>
            <span class="stat-trend trend-red">ไม่ผ่านการพิจารณา</span>
          </button>
        </section>

        <section class="table-panel">
          <div class="panel-heading">
            <div class="panel-title">
              <h2>{{ activePage === 'history' ? 'รายการเอกสารทั้งหมด' : 'รายการคำขอ' }}</h2>
              <span class="result-count">{{ activePage === 'history' ? historyDocuments.length : filteredDocuments.length }} รายการ</span>
            </div>
            <label class="search-box">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></svg>
              <input ref="searchInput" v-model="searchQuery" class="form-control" type="search" placeholder="ค้นหาเอกสาร..." aria-label="ค้นหาเอกสาร" />
              <kbd>⌘ K</kbd>
            </label>
          </div>

          <div v-if="activePage === 'approvals'" class="filter-row">
            <div class="filter-tabs" role="tablist" aria-label="กรองตามสถานะ">
              <button v-for="tab in [
                { id: 'all', label: 'ทั้งหมด', count: counts.all },
                { id: 'pending', label: 'รออนุมัติ', count: counts.pending },
                { id: 'approved', label: 'อนุมัติแล้ว', count: counts.approved },
                { id: 'rejected', label: 'ไม่อนุมัติ', count: counts.rejected },
              ] as const" :key="tab.id" class="filter-tab" :class="{ 'filter-tab-active': activeFilter === tab.id }" type="button" role="tab" :aria-selected="activeFilter === tab.id" @click="activeFilter = tab.id">
                {{ tab.label }} <span>{{ tab.count }}</span>
              </button>
            </div>
            <div class="table-actions">
              <span v-if="selectedPendingCount" class="selected-label">เลือก {{ selectedPendingCount }} รายการ</span>
              <button class="action-button reject-button btn btn-outline-danger" type="button" :disabled="loading || !!loadError || !selectedPendingCount" @click="openDecision('reject')">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>
                ไม่อนุมัติ
              </button>
              <button class="action-button approve-button btn btn-success" type="button" :disabled="loading || !!loadError || !selectedPendingCount" @click="openDecision('approve')">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg>
                อนุมัติ
              </button>
            </div>
          </div>

          <div class="table-scroll">
            <table class="table table-hover align-middle mb-0">
              <thead>
                <tr>
                  <th v-if="activePage === 'approvals'" class="checkbox-column">
                    <input type="checkbox" :checked="allVisibleSelected" :disabled="visiblePendingIds.length === 0" aria-label="เลือกรายการรออนุมัติทั้งหมด" @change="toggleVisibleSelection" />
                  </th>
                  <th>เอกสาร</th>
                  <th>ผู้ขอ / หน่วยงาน</th>
                  <th>ผู้จำหน่าย</th>
                  <th>มูลค่า</th>
                  <th>วันที่ส่ง</th>
                  <th>สถานะ</th>
                  <th v-if="activePage === 'approvals'" class="row-action-column"><span class="sr-only">รายละเอียด</span></th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="document in activePage === 'history' ? historyDocuments : filteredDocuments"
                  :key="document.id"
                  class="document-row"
                  tabindex="0"
                  :aria-label="`เปิดรายละเอียด ${document.documentNo}`"
                  @click="openDocumentDetails(document)"
                  @keydown.enter="openDocumentDetails(document)"
                  @keydown.space.prevent="openDocumentDetails(document)"
                >
                  <td v-if="activePage === 'approvals'" class="checkbox-column">
                    <input type="checkbox" :checked="selectedIds.includes(document.id)" :disabled="document.status !== 'pending'" :aria-label="`เลือกรายการ ${document.documentNo}`" @click.stop @keydown.stop @change="toggleSelection(document.id)" />
                  </td>
                  <td>
                    <div class="document-cell">
                      <span class="document-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.75h7l5 5v11.5H7a2 2 0 0 1-2-2v-12a2.5 2.5 0 0 1 2-2.5Z"/><path d="M14 4v5h5M9 13h6M9 16.5h4"/></svg></span>
                      <span class="document-copy"><strong>{{ document.title }}</strong><small>{{ document.documentNo }}</small></span>
                    </div>
                  </td>
                  <td><div class="requester-cell"><strong>{{ document.requester }}</strong></div></td>
                  <td><span class="category-label">{{ document.supplier }}</span></td>
                  <td class="date-cell">{{ new Intl.NumberFormat('th-TH', { style: 'currency', currency: document.currency, maximumFractionDigits: 2 }).format(document.amount) }}</td>
                  <td class="date-cell">{{ document.submittedAt }}</td>
                  <td><span class="status-badge" :class="`status-${document.status}`"><i></i>{{ statusLabels[document.status] }}</span></td>
                  <td v-if="activePage === 'approvals'" class="row-action-column">
                    <button class="more-button" type="button" :aria-label="`ดูรายละเอียด ${document.documentNo}`" title="ดูรายละเอียด" @click.stop="openDocumentDetails(document)" @keydown.stop>···</button>
                  </td>
                </tr>
                <tr v-if="loading && documents.length === 0">
                  <td :colspan="activePage === 'approvals' ? 8 : 6" class="empty-state">
                    <strong>กำลังโหลดรายการเอกสาร...</strong>
                  </td>
                </tr>
                <tr v-else-if="loadError">
                  <td :colspan="activePage === 'approvals' ? 8 : 6" class="empty-state">
                    <strong>ไม่สามารถโหลดข้อมูลจาก API</strong>
                    <span>{{ loadError }}</span>
                    <button class="cancel-button btn btn-outline-secondary" type="button" :disabled="loading" @click="refreshDocuments">ลองอีกครั้ง</button>
                  </td>
                </tr>
                <tr v-else-if="(activePage === 'history' ? historyDocuments : filteredDocuments).length === 0">
                  <td :colspan="activePage === 'approvals' ? 8 : 6" class="empty-state">
                    <span class="empty-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5"/></svg></span>
                    <strong>ไม่พบรายการเอกสาร</strong>
                    <span>{{ activePage === 'history' ? 'ลองค้นหาด้วยคำอื่น' : 'ลองค้นหาด้วยคำอื่นหรือเปลี่ยนตัวกรองสถานะ' }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <footer class="table-footer">
            <span>แสดง <strong>{{ activePage === 'history' ? historyDocuments.length : filteredDocuments.length }}</strong> จาก <strong>{{ documents.length }}</strong> รายการ</span>
            <span class="footer-updated"><i></i> ข้อมูลอัปเดตล่าสุด</span>
          </footer>
        </section>
        </template>

        <template v-else>
          <section class="create-page-card">
            <header class="modal-header modal-header-create create-page-card-heading">
              <span class="modal-heading-icon">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
              </span>
              <div>
                <h2>ข้อมูลคำขอซื้อ</h2>
                <p>กรอกข้อมูลที่มีเครื่องหมาย <span>*</span> ให้ครบถ้วน</p>
              </div>
            </header>
            <form class="create-form create-page-form" @submit.prevent="submitCreateRequest">
              <div class="create-form-grid">
                <div class="form-field document-number-field">
                  <span>เลขที่เอกสาร</span>
                  <output class="document-number-preview">{{ documentNumberPattern }}</output>
                  <small>running แยกตามเดือน ระบบกำหนดเลขจริงเมื่อส่งคำขอ</small>
                </div>
                <label class="form-field">
                  <span>วันที่ขอ <i>*</i></span>
                  <input v-model="createForm.requestDate" class="form-control" type="date" required />
                </label>
                <label class="form-field form-field-wide">
                  <span>ชื่อรายการ / รายละเอียดการซื้อ <i>*</i></span>
                  <input v-model="createForm.title" class="form-control" required maxlength="200" placeholder="ระบุรายการที่ต้องการจัดซื้อ" />
                </label>
                <label class="form-field">
                  <span>ผู้จำหน่าย <i>*</i></span>
                  <input v-model="createForm.supplierName" class="form-control" required maxlength="200" placeholder="ชื่อบริษัทหรือร้านค้า" />
                </label>
                <label class="form-field">
                  <span>ผู้ขอ / หน่วยงาน <i>*</i></span>
                  <input v-model="createForm.requestedBy" class="form-control" required maxlength="150" placeholder="ชื่อผู้ขอหรือแผนก" />
                </label>
                <label class="form-field">
                  <span>มูลค่า <i>*</i></span>
                  <input v-model="createForm.amount" class="form-control" type="number" min="0.01" step="0.01" required placeholder="0.00" />
                </label>
                <label class="form-field">
                  <span>สกุลเงิน <i>*</i></span>
                  <input v-model="createForm.currency" class="form-control" required minlength="3" maxlength="3" pattern="[A-Za-z]{3}" title="กรอกสกุลเงิน 3 ตัวอักษร เช่น THB" />
                </label>
                <label class="form-field form-field-wide">
                  <span>รายละเอียดเพิ่มเติม</span>
                  <textarea v-model="createForm.details" class="form-control" maxlength="4000" rows="3" placeholder="ระบุเหตุผลหรือรายละเอียดประกอบคำขอ"></textarea>
                </label>
              </div>
              <p v-if="createError" class="create-error" role="alert">{{ createError }}</p>
              <footer class="modal-footer create-page-footer">
                <button class="cancel-button btn btn-outline-secondary" type="button" :disabled="createSubmitting" @click="resetCreateForm">ล้างข้อมูล</button>
                <button class="confirm-button confirm-create btn btn-primary" type="submit" :disabled="createSubmitting">
                  <svg v-if="!createSubmitting" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                  {{ createSubmitting ? 'กำลังบันทึก...' : 'ส่งคำขออนุมัติ' }}
                </button>
              </footer>
            </form>
          </section>
          <div class="create-page-note">
            <span class="note-icon">i</span>
            <p>เมื่อส่งคำขอแล้ว เอกสารจะอยู่ในสถานะรออนุมัติ และผู้อนุมัติจะพิจารณารายการต่อไป</p>
          </div>
        </template>

        <footer class="page-footer"><span>© {{ currentYear }} example.com</span><span>ระบบจัดการคำขอภายในองค์กร <span class="footer-dot">·</span> IT 03</span></footer>
      </div>
    </main>

    <Transition name="fade">
      <div v-if="decision" class="modal-backdrop" @click.self="closeModal()">
        <section class="decision-modal" role="dialog" aria-modal="true" :aria-labelledby="'modal-title'">
          <header class="modal-header" :class="`modal-header-${decision}`">
            <span class="modal-heading-icon">
              <svg v-if="decision === 'approve'" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg>
              <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>
            </span>
            <div><h2 id="modal-title">{{ decision === 'approve' ? 'ยืนยันการอนุมัติ' : 'ยืนยันการไม่อนุมัติ' }}</h2><p>IT 03-{{ decision === 'approve' ? '2' : '3' }} <span>·</span> {{ selectedPendingCount }} รายการที่เลือก</p></div>
            <button class="modal-close" type="button" aria-label="ปิดหน้าต่าง" @click="closeModal()">×</button>
          </header>
          <div class="modal-body">
            <div class="modal-document-summary">
              <span class="summary-document-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.75h7l5 5v11.5H7a2 2 0 0 1-2-2v-12a2.5 2.5 0 0 1 2-2.5Z"/><path d="M14 4v5h5"/></svg></span>
              <div><strong>เอกสารที่เลือก</strong><span>ระบบจะอัปเดตสถานะให้ {{ selectedPendingCount }} รายการ</span></div>
              <span class="summary-count">{{ selectedPendingCount }}</span>
            </div>
            <label class="reason-label" for="decision-reason">เหตุผล{{ decision === 'approve' ? 'การอนุมัติ' : 'การไม่อนุมัติ' }} <span>*</span></label>
            <textarea id="decision-reason" v-model="reasonInput" class="form-control" :placeholder="decision === 'approve' ? 'ระบุเหตุผลหรือเงื่อนไขการอนุมัติ...' : 'ระบุเหตุผลในการไม่อนุมัติ เพื่อแจ้งให้ผู้ส่งคำขอทราบ...'" rows="4" maxlength="500" autofocus @input="modalError = ''"></textarea>
            <div class="reason-meta"><span :class="{ 'input-error': modalError }">{{ modalError || 'ระบุเหตุผลเพื่อประกอบการพิจารณา' }}</span><span>{{ reasonInput.length }}/500</span></div>
          </div>
          <footer class="modal-footer">
            <button class="cancel-button btn btn-outline-secondary" type="button" @click="closeModal()">ยกเลิก</button>
            <button class="confirm-button btn" :class="[`confirm-${decision}`, decision === 'approve' ? 'btn-success' : 'btn-danger']" type="button" :disabled="decisionSubmitting" @click="confirmDecision">
              <svg v-if="decision === 'approve'" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg>
              <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17"/></svg>
              {{ decisionSubmitting ? 'กำลังบันทึก...' : decision === 'approve' ? 'ยืนยันอนุมัติ' : 'ยืนยันไม่อนุมัติ' }}
            </button>
          </footer>
        </section>
      </div>
    </Transition>

    <Transition name="fade">
      <div v-if="detailDocument" class="modal-backdrop" @click.self="closeDocumentDetails">
        <section class="decision-modal document-details-modal" role="dialog" aria-modal="true" aria-labelledby="document-details-title">
          <header class="modal-header modal-header-create">
            <span class="modal-heading-icon">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.75h7l5 5v11.5H7a2 2 0 0 1-2-2v-12a2.5 2.5 0 0 1 2-2.5Z"/><path d="M14 4v5h5M9 13h6M9 16.5h4"/></svg>
            </span>
            <div class="document-details-heading">
              <h2 id="document-details-title">{{ detailDocument.title }}</h2>
              <p>{{ detailDocument.documentNo }}</p>
            </div>
            <button class="modal-close" type="button" aria-label="ปิดรายละเอียด" @click="closeDocumentDetails">×</button>
          </header>
          <div class="document-details-body">
            <div class="document-details-status">
              <span class="status-badge" :class="`status-${detailDocument.status}`"><i></i>{{ statusLabels[detailDocument.status] }}</span>
            </div>
            <dl class="document-details-grid">
              <div><dt>เลขที่เอกสาร</dt><dd>{{ detailDocument.documentNo }}</dd></div>
              <div><dt>วันที่ขอ</dt><dd>{{ detailDocument.submittedAt }}</dd></div>
              <div><dt>ผู้ขอ / หน่วยงาน</dt><dd>{{ detailDocument.requester }}</dd></div>
              <div><dt>ผู้จำหน่าย</dt><dd>{{ detailDocument.supplier }}</dd></div>
              <div><dt>มูลค่า</dt><dd>{{ new Intl.NumberFormat('th-TH', { style: 'currency', currency: detailDocument.currency, maximumFractionDigits: 2 }).format(detailDocument.amount) }}</dd></div>
            </dl>
            <section class="document-details-section">
              <h3>รายละเอียดเพิ่มเติม</h3>
              <p>{{ detailDocument.details || 'ไม่มีรายละเอียดเพิ่มเติม' }}</p>
            </section>
            <section v-if="detailDocument.decisionReason" class="document-details-section document-decision-reason">
              <h3>{{ detailDocument.status === 'approved' ? 'เหตุผลการอนุมัติ' : detailDocument.status === 'rejected' ? 'เหตุผลการไม่อนุมัติ' : 'หมายเหตุ' }}</h3>
              <p>{{ detailDocument.decisionReason }}</p>
            </section>
          </div>
          <footer class="modal-footer">
            <button class="cancel-button btn btn-outline-secondary" type="button" @click="closeDocumentDetails">ปิด</button>
          </footer>
        </section>
      </div>
    </Transition>

  </div>
</template>
