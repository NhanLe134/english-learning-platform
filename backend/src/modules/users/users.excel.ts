import ExcelJS from 'exceljs'
import type { UserProfile, UserRole } from './users.types.js'

// Times are shown in Vietnam time no matter where the server runs.
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000

const ROLE_LABELS: Record<UserRole, string> = {
  STUDENT: 'Học viên',
  TEACHER: 'Giáo viên',
  ADMIN: 'Admin',
}

const COLORS = {
  title: 'FF0F172A',
  muted: 'FF64748B',
  headerFill: 'FF1E3A8A',
  headerText: 'FFFFFFFF',
  stripe: 'FFF1F5F9',
  border: 'FFCBD5E1',
  green: 'FF047857',
  red: 'FFB91C1C',
  amber: 'FFB45309',
} as const

interface StatusDisplay {
  label: string
  color: string
}

function statusDisplay(user: UserProfile): StatusDisplay {
  switch (user.status) {
    case 'active':
      return { label: 'Đang hoạt động', color: COLORS.green }
    case 'locked':
      return { label: 'Đã khoá', color: COLORS.red }
    case 'pending':
      return user.role === 'TEACHER'
        ? { label: 'Chờ kích hoạt', color: COLORS.amber }
        : { label: 'Chưa mua khoá học', color: COLORS.amber }
    default:
      return { label: 'Đã xoá', color: COLORS.muted }
  }
}

/** Excel stores dates without a timezone; shift so the cell reads as Vietnam time. */
function toVietnamCellDate(value: string | Date): Date {
  const time = new Date(value).getTime()
  return new Date((Number.isFinite(time) ? time : Date.now()) + VIETNAM_OFFSET_MS)
}

function formatVietnamDateTime(value: Date): string {
  const shifted = toVietnamCellDate(value)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(shifted.getUTCDate())}/${pad(shifted.getUTCMonth() + 1)}/${shifted.getUTCFullYear()} ` +
    `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`
}

const thinBorder: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: COLORS.border } },
  left: { style: 'thin', color: { argb: COLORS.border } },
  bottom: { style: 'thin', color: { argb: COLORS.border } },
  right: { style: 'thin', color: { argb: COLORS.border } },
}

export async function buildUsersWorkbook(users: UserProfile[], exportedAt = new Date()): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Your English Voice'
  workbook.created = exportedAt

  const sheet = workbook.addWorksheet('Người dùng', {
    // Keep the title, summary and header visible while scrolling.
    views: [{ state: 'frozen', ySplit: 4 }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
  })

  sheet.columns = [
    { key: 'index', width: 6 },
    { key: 'full_name', width: 28 },
    { key: 'nickname', width: 16 },
    { key: 'email', width: 34 },
    { key: 'phone', width: 16 },
    { key: 'role', width: 13 },
    { key: 'status', width: 20 },
    { key: 'verified', width: 15 },
    { key: 'created_at', width: 18 },
  ]
  const columnCount = sheet.columns.length
  const headers = [
    'STT',
    'Họ và tên',
    'Nickname',
    'Email',
    'Số điện thoại',
    'Vai trò',
    'Trạng thái',
    'Email xác minh',
    'Ngày tạo',
  ]

  // Row 1: title
  sheet.mergeCells(1, 1, 1, columnCount)
  const title = sheet.getCell(1, 1)
  title.value = 'DANH SÁCH NGƯỜI DÙNG – YOUR ENGLISH VOICE'
  title.font = { bold: true, size: 15, color: { argb: COLORS.title } }
  title.alignment = { vertical: 'middle', horizontal: 'left' }
  sheet.getRow(1).height = 26

  // Row 2: summary
  const counts = { STUDENT: 0, TEACHER: 0, ADMIN: 0 } satisfies Record<UserRole, number>
  for (const user of users) counts[user.role] = (counts[user.role] ?? 0) + 1
  sheet.mergeCells(2, 1, 2, columnCount)
  const summary = sheet.getCell(2, 1)
  summary.value =
    `Xuất lúc ${formatVietnamDateTime(exportedAt)} (giờ Việt Nam) · Tổng ${users.length} tài khoản: ` +
    `${counts.STUDENT} học viên, ${counts.TEACHER} giáo viên, ${counts.ADMIN} admin`
  summary.font = { italic: true, size: 10, color: { argb: COLORS.muted } }

  // Row 4: header (row 3 is a spacer)
  const headerRow = sheet.getRow(4)
  headerRow.values = headers
  headerRow.height = 22
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: COLORS.headerText } }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.headerFill } }
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
    cell.border = thinBorder
  })

  users.forEach((user, index) => {
    const status = statusDisplay(user)
    const row = sheet.addRow({
      index: index + 1,
      full_name: user.full_name,
      nickname: user.nickname ?? '',
      email: user.email,
      // Stored as text so leading zeros in phone numbers are kept.
      phone: user.phone_number ?? '',
      role: ROLE_LABELS[user.role] ?? user.role,
      status: status.label,
      verified: user.is_verified ? 'Đã xác minh' : 'Chưa xác minh',
      created_at: toVietnamCellDate(user.created_at),
    })
    row.height = 18
    const striped = index % 2 === 1
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = thinBorder
      cell.alignment = { vertical: 'middle' }
      if (striped) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.stripe } }
    })
    row.getCell('index').alignment = { vertical: 'middle', horizontal: 'center' }
    row.getCell('phone').numFmt = '@'
    row.getCell('role').alignment = { vertical: 'middle', horizontal: 'center' }
    row.getCell('status').font = { bold: true, color: { argb: status.color } }
    row.getCell('verified').alignment = { vertical: 'middle', horizontal: 'center' }
    if (!user.is_verified) row.getCell('verified').font = { color: { argb: COLORS.muted } }
    const created = row.getCell('created_at')
    created.numFmt = 'dd/mm/yyyy hh:mm'
    created.alignment = { vertical: 'middle', horizontal: 'center' }
  })

  if (users.length > 0) {
    sheet.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + users.length, column: columnCount } }
  }

  const buffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(buffer)
}
