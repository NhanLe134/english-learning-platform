import { createSupabaseClient } from '../../config/supabase.js'
import type {
  AdminEbookOrderDetail,
  EbookInput,
  EbookOrderRow,
  EbookRecord,
  OwnedEbookItem,
} from './ebooks.types.js'

export class EbooksRepository {
  constructor(
    private readonly clientFactory: typeof createSupabaseClient = createSupabaseClient
  ) {}

  private getClient() {
    return this.clientFactory()
  }

  private mapEbook(row: Record<string, unknown>): EbookRecord {
    return {
      id: String(row.id),
      title: String(row.title ?? ''),
      description: typeof row.description === 'string' ? row.description : null,
      cover_url: typeof row.cover_url === 'string' ? row.cover_url : null,
      file_url: typeof row.file_url === 'string' ? row.file_url : null,
      price: Number(row.price ?? 0),
      status: (row.status as EbookRecord['status']) ?? 'draft',
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
    }
  }

  async listPublished(): Promise<EbookRecord[]> {
    const { data, error } = await this.getClient()
      .from('ebooks')
      .select('id, title, description, cover_url, file_url, price, status, created_at, updated_at')
      .eq('status', 'published')
      .order('created_at', { ascending: false })

    if (error) {
      throw new Error(`Không thể tải danh sách Ebook: ${error.message}`, { cause: error })
    }
    return (data ?? []).map((row) => this.mapEbook(row as Record<string, unknown>))
  }

  async listAll(): Promise<EbookRecord[]> {
    const { data, error } = await this.getClient()
      .from('ebooks')
      .select('id, title, description, cover_url, file_url, price, status, created_at, updated_at')
      .order('created_at', { ascending: false })

    if (error) {
      throw new Error(`Không thể tải danh sách Ebook: ${error.message}`, { cause: error })
    }
    return (data ?? []).map((row) => this.mapEbook(row as Record<string, unknown>))
  }

  async findById(id: string): Promise<EbookRecord | null> {
    const { data, error } = await this.getClient()
      .from('ebooks')
      .select('id, title, description, cover_url, file_url, price, status, created_at, updated_at')
      .eq('id', id)
      .maybeSingle()

    if (error) {
      throw new Error(`Không thể tìm Ebook: ${error.message}`, { cause: error })
    }
    return data ? this.mapEbook(data as Record<string, unknown>) : null
  }

  async create(input: EbookInput): Promise<EbookRecord> {
    const { data, error } = await this.getClient()
      .from('ebooks')
      .insert({
        title: input.title,
        description: input.description ?? null,
        cover_url: input.cover_url ?? null,
        file_url: input.file_url ?? null,
        price: input.price,
        status: input.status,
      })
      .select('id, title, description, cover_url, file_url, price, status, created_at, updated_at')
      .single()

    if (error || !data) {
      throw new Error(`Không thể tạo Ebook: ${error?.message || 'no row'}`, { cause: error })
    }
    return this.mapEbook(data as Record<string, unknown>)
  }

  async update(id: string, input: Partial<EbookInput>): Promise<EbookRecord | null> {
    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (input.title !== undefined) payload.title = input.title
    if (input.description !== undefined) payload.description = input.description
    if (input.cover_url !== undefined) payload.cover_url = input.cover_url
    if (input.file_url !== undefined) payload.file_url = input.file_url
    if (input.price !== undefined) payload.price = input.price
    if (input.status !== undefined) payload.status = input.status

    const { data, error } = await this.getClient()
      .from('ebooks')
      .update(payload)
      .eq('id', id)
      .select('id, title, description, cover_url, file_url, price, status, created_at, updated_at')
      .maybeSingle()

    if (error) {
      throw new Error(`Không thể cập nhật Ebook: ${error.message}`, { cause: error })
    }
    return data ? this.mapEbook(data as Record<string, unknown>) : null
  }

  async delete(id: string): Promise<boolean> {
    const client = this.getClient()
    await client.from('ebook_orders').delete().eq('ebook_id', id)
    const { data, error } = await client
      .from('ebooks')
      .delete()
      .eq('id', id)
      .select('id')

    if (error) {
      throw new Error(`Không thể xóa Ebook: ${error.message}`, { cause: error })
    }
    return Array.isArray(data) && data.length > 0
  }

  async findOwnedEbooks(studentId: string, studentEmail?: string): Promise<OwnedEbookItem[]> {
    const client = this.getClient()
    let query = client
      .from('ebook_orders')
      .select('id, ebook_id, created_at')
      .eq('status', 'paid')
      .order('created_at', { ascending: false })

    const cleanEmail = studentEmail?.trim()
    if (cleanEmail) {
      query = query.or(`student_id.eq.${studentId},buyer_email.ilike.${cleanEmail}`)
    } else {
      query = query.eq('student_id', studentId)
    }

    const { data: orders, error } = await query

    if (error) {
      throw new Error(`Không thể tải Ebook đã sở hữu: ${error.message}`, { cause: error })
    }
    const orderRows = (orders ?? []) as Array<{ id: string; ebook_id: string; created_at: string }>
    if (orderRows.length === 0) return []

    const ebookIds = [...new Set(orderRows.map((o) => o.ebook_id))]
    const { data: ebooks } = await client
      .from('ebooks')
      .select('id, title, description, cover_url, file_url, price, status, created_at, updated_at')
      .in('id', ebookIds)

    const ebookMap = new Map<string, EbookRecord>()
    for (const row of ebooks ?? []) {
      const mapped = this.mapEbook(row as Record<string, unknown>)
      ebookMap.set(mapped.id, mapped)
    }

    const seen = new Set<string>()
    const owned: OwnedEbookItem[] = []
    for (const order of orderRows) {
      if (seen.has(order.ebook_id)) continue
      const ebook = ebookMap.get(order.ebook_id)
      if (!ebook) continue
      seen.add(order.ebook_id)
      owned.push({
        ...ebook,
        order_id: order.id,
        purchased_at: order.created_at,
      })
    }
    return owned
  }

  async findPaidOrder(studentId: string, ebookId: string): Promise<EbookOrderRow | null> {
    const { data, error } = await this.getClient()
      .from('ebook_orders')
      .select('id, student_id, ebook_id, amount, status, created_at')
      .eq('student_id', studentId)
      .eq('ebook_id', ebookId)
      .eq('status', 'paid')
      .limit(1)
      .maybeSingle()

    if (error) {
      throw new Error(`Không thể kiểm tra quyền truy cập Ebook: ${error.message}`, { cause: error })
    }
    return data
      ? {
          id: String(data.id),
          student_id: String(data.student_id),
          ebook_id: String(data.ebook_id),
          amount: Number(data.amount ?? 0),
          status: data.status as EbookOrderRow['status'],
          created_at: String(data.created_at),
        }
      : null
  }

  async createOrder(
    studentId: string | null,
    ebookId: string,
    amount: number,
    status: EbookOrderRow['status'],
    buyer?: { email: string; name: string }
  ): Promise<EbookOrderRow> {
    const now = new Date().toISOString()
    const { data, error } = await this.getClient()
      .from('ebook_orders')
      .insert({
        student_id: studentId,
        ebook_id: ebookId,
        amount,
        status,
        buyer_email: buyer?.email ?? '',
        buyer_name: buyer?.name ?? 'Khách hàng',
        paid_at: status === 'paid' ? now : null,
        updated_at: now,
      })
      .select('id, student_id, ebook_id, amount, status, buyer_email, buyer_name, created_at')
      .single()

    if (error || !data) {
      throw new Error(`Không thể tạo đơn Ebook: ${error?.message || 'no row'}`, { cause: error })
    }
    return {
      id: String(data.id),
      student_id: data.student_id ? String(data.student_id) : null,
      ebook_id: String(data.ebook_id),
      amount: Number(data.amount ?? 0),
      status: data.status as EbookOrderRow['status'],
      buyer_email: typeof data.buyer_email === 'string' ? data.buyer_email : null,
      buyer_name: typeof data.buyer_name === 'string' ? data.buyer_name : null,
      created_at: String(data.created_at),
    }
  }

  async updateOrderStatus(
    orderId: string,
    status: EbookOrderRow['status'],
    providerTransactionId?: string
  ): Promise<EbookOrderRow | null> {
    const now = new Date().toISOString()
    const patch: Record<string, unknown> = { status, updated_at: now }
    if (status === 'paid') patch.paid_at = now
    if (providerTransactionId) patch.provider_transaction_id = providerTransactionId
    const { data, error } = await this.getClient()
      .from('ebook_orders')
      .update(patch)
      .eq('id', orderId)
      .select('id, student_id, ebook_id, amount, status, buyer_email, buyer_name, created_at')
      .maybeSingle()

    if (error) {
      throw new Error(`Không thể cập nhật đơn Ebook: ${error.message}`, { cause: error })
    }
    return data
      ? {
          id: String(data.id),
          student_id: data.student_id ? String(data.student_id) : null,
          ebook_id: String(data.ebook_id),
          amount: Number(data.amount ?? 0),
          status: data.status as EbookOrderRow['status'],
          buyer_email: typeof data.buyer_email === 'string' ? data.buyer_email : null,
          buyer_name: typeof data.buyer_name === 'string' ? data.buyer_name : null,
          created_at: String(data.created_at),
        }
      : null
  }

  async findOrderById(orderId: string): Promise<EbookOrderRow | null> {
    const { data, error } = await this.getClient()
      .from('ebook_orders')
      .select('id, student_id, ebook_id, amount, status, buyer_email, buyer_name, created_at')
      .eq('id', orderId)
      .maybeSingle()

    if (error) {
      throw new Error(`Không thể tìm đơn Ebook: ${error.message}`, { cause: error })
    }
    return data
      ? {
          id: String(data.id),
          student_id: data.student_id ? String(data.student_id) : null,
          ebook_id: String(data.ebook_id),
          amount: Number(data.amount ?? 0),
          status: data.status as EbookOrderRow['status'],
          buyer_email: typeof data.buyer_email === 'string' ? data.buyer_email : null,
          buyer_name: typeof data.buyer_name === 'string' ? data.buyer_name : null,
          created_at: String(data.created_at),
        }
      : null
  }

  async findOrderByShortCode(code8: string): Promise<EbookOrderRow | null> {
    const lowerPrefix = code8.trim().toLowerCase()
    if (!/^[0-9a-f]{8}$/.test(lowerPrefix)) return null

    const { data, error } = await this.getClient()
      .from('ebook_orders')
      .select('id, student_id, ebook_id, amount, status, buyer_email, buyer_name, created_at')
      .order('created_at', { ascending: false })
      .limit(200)

    if (error) {
      throw new Error(`Không thể tìm đơn Ebook theo mã chuyển khoản: ${error.message}`, {
        cause: error,
      })
    }

    const found = (data ?? []).find((row) =>
      String((row as { id?: string }).id ?? '').toLowerCase().startsWith(lowerPrefix)
    ) as Record<string, unknown> | undefined

    return found
      ? {
          id: String(found.id),
          student_id: found.student_id ? String(found.student_id) : null,
          ebook_id: String(found.ebook_id),
          amount: Number(found.amount ?? 0),
          status: found.status as EbookOrderRow['status'],
          buyer_email: typeof found.buyer_email === 'string' ? found.buyer_email : null,
          buyer_name: typeof found.buyer_name === 'string' ? found.buyer_name : null,
          created_at: String(found.created_at),
        }
      : null
  }

  async updateStudentContact(studentId: string, fullName: string, phone: string): Promise<void> {
    await this.getClient()
      .from('profiles')
      .update({ full_name: fullName, phone })
      .eq('id', studentId)
  }

  async listAllOrders(): Promise<AdminEbookOrderDetail[]> {
    const client = this.getClient()
    const { data: orders, error } = await client
      .from('ebook_orders')
      .select('id, student_id, ebook_id, amount, status, buyer_email, buyer_name, created_at, paid_at')
      .eq('status', 'paid')
      .order('paid_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(100)

    if (error) {
      throw new Error(`Không thể tải danh sách đơn Ebook: ${error.message}`, { cause: error })
    }

    const rows = (orders ?? []) as Array<Record<string, unknown>>
    const studentIds = [
      ...new Set(rows.map((r) => (r.student_id ? String(r.student_id) : '')).filter(Boolean)),
    ]
    const ebookIds = [...new Set(rows.map((r) => String(r.ebook_id)))]

    const [{ data: profiles }, { data: ebooks }] = await Promise.all([
      studentIds.length > 0
        ? client.from('profiles').select('id, full_name, email').in('id', studentIds)
        : Promise.resolve({ data: [] }),
      ebookIds.length > 0
        ? client.from('ebooks').select('id, title').in('id', ebookIds)
        : Promise.resolve({ data: [] }),
    ])

    const profileMap = new Map<string, { full_name: string; email: string }>()
    for (const p of profiles ?? []) {
      const r = p as { id: string; full_name?: string | null; email?: string | null }
      profileMap.set(r.id, {
        full_name: r.full_name?.trim() || 'Học viên',
        email: r.email?.trim() || '',
      })
    }

    const ebookMap = new Map<string, string>()
    for (const e of ebooks ?? []) {
      const r = e as { id: string; title?: string | null }
      ebookMap.set(r.id, r.title?.trim() || 'Ebook')
    }

    return rows.map((r) => {
      const student = r.student_id ? profileMap.get(String(r.student_id)) : undefined
      return {
        id: String(r.id),
        student_id: r.student_id ? String(r.student_id) : null,
        ebook_id: String(r.ebook_id),
        amount: Number(r.amount ?? 0),
        status: r.status as EbookOrderRow['status'],
        created_at: String(r.created_at),
        paid_at: typeof r.paid_at === 'string' ? r.paid_at : null,
        student_name:
          (typeof r.buyer_name === 'string' && r.buyer_name.trim()) ||
          student?.full_name ||
          'Học viên',
        student_email:
          (typeof r.buyer_email === 'string' && r.buyer_email.trim()) ||
          student?.email ||
          '',
        ebook_title: ebookMap.get(String(r.ebook_id)) || 'Ebook',
      }
    })
  }

  async findStudentEmail(
    studentId: string
  ): Promise<{ email: string; full_name: string; phone: string }> {
    const { data } = await this.getClient()
      .from('profiles')
      .select('email, full_name, phone')
      .eq('id', studentId)
      .maybeSingle()
    const row = data as { email?: string | null; full_name?: string | null; phone?: string | null } | null
    return {
      email: row?.email?.trim() || '',
      full_name: row?.full_name?.trim() || 'Học viên',
      phone: row?.phone?.trim() || '',
    }
  }
}

export const ebooksRepository = new EbooksRepository()
