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

export interface PurchaseDocumentResponse {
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
