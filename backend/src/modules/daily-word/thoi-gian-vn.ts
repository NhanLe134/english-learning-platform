// Múi giờ Việt Nam (UTC+7) — nguồn thống nhất cho mọi phép tính
// "hôm nay / ngày mai" của tính năng Daily Word, bất kể máy chủ chạy múi giờ nào.
const VN_OFFSET_MS = 7 * 60 * 60 * 1000
const ONE_DAY_MS = 24 * 60 * 60 * 1000

/** Ngày hôm nay theo giờ Việt Nam, định dạng YYYY-MM-DD */
export function layNgayHomNayVN(): string {
  return new Date(Date.now() + VN_OFFSET_MS).toISOString().slice(0, 10)
}

/** Ngày mai theo giờ Việt Nam, định dạng YYYY-MM-DD */
export function layNgayMaiVN(): string {
  return new Date(Date.now() + VN_OFFSET_MS + ONE_DAY_MS).toISOString().slice(0, 10)
}

/** Mốc "cũ hơn 2 tháng" theo giờ Việt Nam (dùng cho dọn dẹp dữ liệu), YYYY-MM-DD */
export function layMocHaiThangTruocVN(): string {
  const d = new Date(Date.now() + VN_OFFSET_MS)
  d.setUTCMonth(d.getUTCMonth() - 2)
  return d.toISOString().slice(0, 10)
}

/** Ngày sau hôm nay `soNgay` ngày theo giờ Việt Nam, định dạng YYYY-MM-DD */
export function layNgaySauVN(soNgay: number): string {
  return new Date(Date.now() + VN_OFFSET_MS + soNgay * ONE_DAY_MS).toISOString().slice(0, 10)
}

/** Giờ hiện tại theo giờ Việt Nam, định dạng HH:MM:SS (so sánh được với cột TIME) */
export function layGioHienTaiVN(): string {
  return new Date(Date.now() + VN_OFFSET_MS).toISOString().slice(11, 19)
}

/** Chuẩn hoá giờ "HH:MM" hoặc "HH:MM:SS" về "HH:MM:SS"; giá trị không hợp lệ → null */
export function chuanHoaGio(gio: string | null | undefined): string | null {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(gio ?? '').trim())
  if (!match) return null
  const [, hh = '0', mm = '00', ss = '00'] = match
  return `${hh.padStart(2, '0')}:${mm}:${ss}`
}
