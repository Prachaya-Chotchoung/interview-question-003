import { Injectable } from '@angular/core'
import {
  ApprovalDocument,
  CreatePurchaseDocumentRequest,
  Decision,
  PurchaseDocumentResponse,
} from './purchase-document.model'

const documentsEndpoint = '/api/purchase-documents'

@Injectable({ providedIn: 'root' })
export class PurchaseDocumentsService {
  async getAll(): Promise<ApprovalDocument[]> {
    const response = await this.request(documentsEndpoint)
    const payload: unknown = await response.json()
    if (!Array.isArray(payload) || !payload.every(isPurchaseDocument)) {
      throw new Error('รูปแบบข้อมูลเอกสารที่ได้รับจาก API ไม่ถูกต้อง')
    }
    return payload.map(mapDocument)
  }

  async create(request: CreatePurchaseDocumentRequest): Promise<ApprovalDocument> {
    const response = await this.request(documentsEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    })
    const payload: unknown = await response.json()
    if (!isPurchaseDocument(payload)) {
      throw new Error('รูปแบบข้อมูลคำขอที่ได้รับจาก API ไม่ถูกต้อง')
    }
    return mapDocument(payload)
  }

  async decide(id: string, decision: Decision, reason: string): Promise<void> {
    await this.request(`${documentsEndpoint}/${encodeURIComponent(id)}/${decision === 'approve' ? 'approve' : 'reject'}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    })
  }

  private async request(url: string, init?: RequestInit): Promise<Response> {
    let response: Response
    try {
      response = await fetch(url, {
        ...init,
        headers: { Accept: 'application/json', ...init?.headers },
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'ไม่ทราบสาเหตุ'
      throw new Error(`เชื่อมต่อ API ไม่สำเร็จ (${detail})`)
    }

    if (!response.ok) {
      const body = await response.text()
      if (!body) throw new Error(`${response.status} ${response.statusText}`)
      let payload: unknown
      try {
        payload = JSON.parse(body)
      } catch {
        throw new Error(body)
      }
      if (payload && typeof payload === 'object') {
        const problem = payload as { detail?: unknown; title?: unknown }
        if (typeof problem.detail === 'string') throw new Error(problem.detail)
        if (typeof problem.title === 'string') throw new Error(problem.title)
      }
      throw new Error(body)
    }
    return response
  }
}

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

function mapDocument(document: PurchaseDocumentResponse): ApprovalDocument {
  const status: Record<PurchaseDocumentResponse['status'], ApprovalDocument['status']> = {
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
