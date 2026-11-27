export type DocumentStatus = 'pending' | 'approved' | 'rejected'
export type Decision = 'approve' | 'reject'

export interface ApprovalDocument {
  id: string
  documentNo: string
  title: string
  supplier: string
  requester: string
  submittedAt: string
  requestDate: string
  status: DocumentStatus
  reason: string
  details: string | null
  decisionReason: string | null
  amount: number
  currency: string
}

export interface CreatePurchaseDocumentRequest {
  title: string
  supplierName: string
  requestedBy: string
  requestDate: string
  amount: number
  currency: string
  details: string | null
}

interface PurchaseDocumentResponse {
  id: string
  documentNumber: string
  title: string
  supplierName: string
  requestedBy: string
  requestDate: string
  amount: number
  currency: string
  details: string | null
  status: 'PendingApproval' | 'Approved' | 'Rejected'
  decisionReason: string | null
}

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? ''
const documentsEndpoint = `${apiBaseUrl}/api/purchase-documents`

function isPurchaseDocument(value: unknown): value is PurchaseDocumentResponse {
  if (!value || typeof value !== 'object') return false
  const document = value as Partial<PurchaseDocumentResponse>
  return (
    typeof document.id === 'string' &&
    typeof document.documentNumber === 'string' &&
    typeof document.title === 'string' &&
    typeof document.supplierName === 'string' &&
    typeof document.requestedBy === 'string' &&
    typeof document.requestDate === 'string' &&
    typeof document.amount === 'number' &&
    typeof document.currency === 'string' &&
    (typeof document.details === 'string' || document.details === null) &&
    (document.status === 'PendingApproval' || document.status === 'Approved' || document.status === 'Rejected') &&
    (typeof document.decisionReason === 'string' || document.decisionReason === null)
  )
}

async function getErrorMessage(response: Response): Promise<string> {
  const body = await response.text()
  if (!body) return `${response.status} ${response.statusText}`

  try {
    const parsed: unknown = JSON.parse(body)
    if (parsed && typeof parsed === 'object') {
      const problem = parsed as { detail?: unknown; title?: unknown }
      if (typeof problem.detail === 'string') return problem.detail
      if (typeof problem.title === 'string') return problem.title
    }
  } catch {
    return body
  }
  return body
}

async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  let response: Response
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        Accept: 'application/json',
        ...init?.headers,
      },
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'ไม่ทราบสาเหตุ'
    throw new Error(`เชื่อมต่อ API ไม่สำเร็จ (${detail})`)
  }

  if (!response.ok) {
    throw new Error(await getErrorMessage(response))
  }
  return response.json()
}

function mapDocument(document: PurchaseDocumentResponse): ApprovalDocument {
  const status: Record<PurchaseDocumentResponse['status'], DocumentStatus> = {
    PendingApproval: 'pending',
    Approved: 'approved',
    Rejected: 'rejected',
  }
  const requestDate = new Date(`${document.requestDate}T00:00:00`)

  return {
    id: document.id,
    documentNo: document.documentNumber,
    title: document.title,
    supplier: document.supplierName,
    requester: document.requestedBy,
    submittedAt: new Intl.DateTimeFormat('th-TH', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(requestDate),
    requestDate: document.requestDate,
    status: status[document.status],
    reason: document.decisionReason ?? document.details ?? '',
    details: document.details,
    decisionReason: document.decisionReason,
    amount: document.amount,
    currency: document.currency,
  }
}

export async function getPurchaseDocuments(): Promise<ApprovalDocument[]> {
  const payload = await fetchJson(documentsEndpoint)
  if (!Array.isArray(payload) || !payload.every(isPurchaseDocument)) {
    throw new Error('รูปแบบข้อมูลเอกสารที่ได้รับจาก API ไม่ถูกต้อง')
  }
  return payload.map(mapDocument)
}

export async function createPurchaseDocument(
  request: CreatePurchaseDocumentRequest,
): Promise<ApprovalDocument> {
  const payload = await fetchJson(documentsEndpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(request),
  })
  if (!isPurchaseDocument(payload)) {
    throw new Error('รูปแบบข้อมูลคำขอที่ได้รับจาก API ไม่ถูกต้อง')
  }
  return mapDocument(payload)
}

export async function decidePurchaseDocument(
  id: string,
  decision: Decision,
  reason: string,
): Promise<void> {
  await fetchJson(`${documentsEndpoint}/${encodeURIComponent(id)}/${decision === 'approve' ? 'approve' : 'reject'}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ reason }),
  })
}
