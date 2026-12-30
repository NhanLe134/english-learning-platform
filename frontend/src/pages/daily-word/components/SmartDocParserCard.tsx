import React, { useState, useRef } from 'react'
import {
  UploadCloud,
  FileSpreadsheet,
  CalendarCheck,
  X,
  Trash2,
  AlertCircle,
  LoaderCircle,
} from 'lucide-react'
import type { TuVungBocTach } from '../types/dailyWord.types'
import {
  parseDocumentFile,
  downloadSampleImportFile,
} from '../services/docParserService'

interface SmartDocParserCardProps {
  onClose: () => void
  onConfirmSchedule: (
    words: TuVungBocTach[],
    startDate: string,
    time: string,
    fileName: string
  ) => void
  onDownloadTemplate?: () => void
}

const ACCEPTED_FILE_TYPES = '.xlsx,.xls,.csv'

const getTodayDateStr = () => {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** Ngày phát của từ cuối cùng (mỗi ngày 1 từ), dạng dd/mm/yyyy. Tính theo lịch địa phương. */
function calculateEndDate(start: string, count: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(start)
  if (!match || count <= 0) return ''
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + count - 1)
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
}

const dateTimeInputClass =
  'h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 outline-none focus:border-brand-600 focus:ring-1 focus:ring-brand-600'

const cellInputClass =
  'w-full rounded bg-transparent px-1.5 py-0.5 outline-none transition-colors hover:bg-slate-50 focus:bg-white focus:ring-1 focus:ring-brand-500'

export const SmartDocParserCard: React.FC<SmartDocParserCardProps> = ({
  onClose,
  onConfirmSchedule,
  onDownloadTemplate,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [parsing, setParsing] = useState(false)
  const [fileName, setFileName] = useState<string>('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [parsedWords, setParsedWords] = useState<TuVungBocTach[]>([])
  const [startDate, setStartDate] = useState<string>(getTodayDateStr)
  const [publishTime, setPublishTime] = useState<string>('03:00')

  // Xử lý khi chọn file (hỗ trợ XLSX, XLS, CSV)
  async function handleFileSelected(file: File) {
    setParsing(true)
    setErrorMessage(null)
    try {
      const result = await parseDocumentFile(file)
      setFileName(result.fileName)
      setParsedWords(result.words)
      if (result.words.length === 0) {
        setErrorMessage('Không tìm thấy từ vựng nào trong file. Hãy kiểm tra lại theo file mẫu.')
      }
    } catch (err) {
      setFileName('')
      setParsedWords([])
      setErrorMessage(
        err instanceof Error ? err.message : 'Không thể đọc tệp Excel/CSV. Vui lòng thử lại.'
      )
    } finally {
      setParsing(false)
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) void handleFileSelected(file)
  }

  // Chỉnh sửa từng ô trong bảng xem trước
  function handleUpdateWordCell(id: string, field: keyof TuVungBocTach, value: string) {
    setParsedWords((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    )
  }

  // Xóa 1 từ khỏi danh sách xem trước
  function handleDeleteWord(id: string) {
    setParsedWords((prev) => prev.filter((item) => item.id !== id))
  }

  function handleConfirm() {
    if (parsedWords.length === 0) return
    onConfirmSchedule(parsedWords, startDate, `${publishTime}:00`, fileName)
  }

  const handleDownloadTemplate = () => {
    if (onDownloadTemplate) {
      onDownloadTemplate()
    } else {
      downloadSampleImportFile()
    }
  }

  const openFilePicker = () => fileInputRef.current?.click()

  const hasWords = parsedWords.length > 0
  const endDateDisplay = calculateEndDate(startDate, parsedWords.length)

  return (
    <div className="mb-6 rounded-2xl border border-slate-100 bg-white p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)] animate-in fade-in duration-200">
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_FILE_TYPES}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void handleFileSelected(file)
          e.target.value = ''
        }}
      />

      {/* Tiêu đề */}
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-slate-900">Nạp từ vựng từ file</h2>
        <button
          type="button"
          onClick={onClose}
          className="flex size-7 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          title="Đóng"
          aria-label="Đóng bộ nạp file"
        >
          <X className="size-4" />
        </button>
      </div>

      {hasWords ? (
        /* Đã có file: thu gọn thành một dòng tên file */
        <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2 text-xs">
            <FileSpreadsheet className="size-4 shrink-0 text-emerald-600" />
            <span className="truncate font-semibold text-slate-900" title={fileName}>
              {fileName}
            </span>
            <span className="shrink-0 text-slate-400">·</span>
            <span className="shrink-0 font-semibold text-slate-600">{parsedWords.length} từ</span>
          </div>
          <button
            type="button"
            onClick={openFilePicker}
            disabled={parsing}
            className="shrink-0 text-xs font-semibold text-brand-700 hover:underline disabled:opacity-50 cursor-pointer"
          >
            {parsing ? 'Đang đọc…' : 'Đổi file'}
          </button>
        </div>
      ) : (
        /* Chưa có file: khung kéo thả */
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setIsDragging(true)
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`mt-3 flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-5 py-7 text-center transition-colors ${
            isDragging
              ? 'border-brand-500 bg-brand-50/40'
              : 'border-slate-200 bg-slate-50/40 hover:border-slate-300'
          }`}
        >
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-600">
            {parsing ? (
              <LoaderCircle className="size-4.5 animate-spin text-brand-600" />
            ) : (
              <UploadCloud className="size-4.5 text-slate-400" strokeWidth={1.8} />
            )}
            <span>{parsing ? 'Đang đọc file…' : 'Kéo thả file vào đây hoặc'}</span>
            {!parsing && (
              <button
                type="button"
                onClick={openFilePicker}
                className="inline-flex h-7 items-center rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-800 shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:bg-slate-50 cursor-pointer"
              >
                Chọn file
              </button>
            )}
          </div>
          <p className="text-[11px] text-slate-400">
            .xlsx, .xls, .csv ·{' '}
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="font-semibold text-slate-500 underline-offset-2 hover:text-brand-700 hover:underline cursor-pointer"
            >
              Tải file mẫu
            </button>
          </p>
        </div>
      )}

      {errorMessage && (
        <p
          role="alert"
          className="mt-2 flex items-start gap-1.5 text-[11.5px] font-medium text-red-600"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <span>{errorMessage}</span>
        </p>
      )}

      {hasWords && (
        <>
          {/* Cài lịch phát: một dòng */}
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
            <label className="flex items-center gap-2">
              <span className="font-medium">Bắt đầu</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className={dateTimeInputClass}
              />
            </label>
            <label className="flex items-center gap-2">
              <span className="font-medium">Giờ phát</span>
              <input
                type="time"
                value={publishTime}
                onChange={(e) => setPublishTime(e.target.value)}
                className={dateTimeInputClass}
              />
            </label>
            {endDateDisplay && (
              <span className="text-slate-500">
                → đến <strong className="font-semibold text-slate-900">{endDateDisplay}</strong>
                <span className="text-slate-400"> (mỗi ngày 1 từ)</span>
              </span>
            )}
          </div>

          {/* Bảng xem trước, sửa trực tiếp */}
          <div className="mt-3 max-h-80 overflow-y-auto rounded-xl border border-slate-100">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50 text-[11px] text-slate-500">
                <tr>
                  <th className="w-10 px-3 py-2 text-center font-semibold">#</th>
                  <th className="w-32 px-3 py-2 font-semibold">Từ vựng</th>
                  <th className="w-28 px-3 py-2 font-semibold">IPA</th>
                  <th className="w-20 px-3 py-2 font-semibold">Từ loại</th>
                  <th className="px-3 py-2 font-semibold">Nghĩa</th>
                  <th className="px-3 py-2 font-semibold">Ví dụ</th>
                  <th className="w-10 px-3 py-2" aria-label="Xóa" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {parsedWords.map((word, index) => (
                  <tr key={word.id} className="transition-colors hover:bg-slate-50/70">
                    <td className="px-3 py-1.5 text-center text-slate-300">{index + 1}</td>
                    <td className="px-3 py-1.5">
                      <input
                        value={word.tu_tieng_anh}
                        onChange={(e) => handleUpdateWordCell(word.id, 'tu_tieng_anh', e.target.value)}
                        aria-label={`Từ vựng dòng ${index + 1}`}
                        className={`${cellInputClass} font-bold text-slate-900`}
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      <input
                        value={word.phien_am_ipa}
                        onChange={(e) => handleUpdateWordCell(word.id, 'phien_am_ipa', e.target.value)}
                        aria-label={`Phiên âm dòng ${index + 1}`}
                        className={`${cellInputClass} font-mono text-slate-600`}
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      {word.tu_loai && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                          {word.tu_loai}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-1.5">
                      <input
                        value={word.dinh_nghia_tieng_viet}
                        onChange={(e) =>
                          handleUpdateWordCell(word.id, 'dinh_nghia_tieng_viet', e.target.value)
                        }
                        aria-label={`Nghĩa dòng ${index + 1}`}
                        className={`${cellInputClass} text-slate-700`}
                      />
                    </td>
                    <td className="px-3 py-1.5">
                      <input
                        value={word.vi_du_tieng_anh}
                        onChange={(e) => handleUpdateWordCell(word.id, 'vi_du_tieng_anh', e.target.value)}
                        aria-label={`Ví dụ dòng ${index + 1}`}
                        className={`${cellInputClass} text-slate-600`}
                      />
                    </td>
                    <td className="px-3 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => handleDeleteWord(word.id)}
                        className="mx-auto flex size-6 items-center justify-center rounded text-slate-300 transition-colors hover:bg-red-50 hover:text-red-600 cursor-pointer"
                        title="Xóa từ này"
                        aria-label={`Xóa từ ${word.tu_tieng_anh || index + 1}`}
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex justify-end">
            <button
              type="button"
              disabled={parsing}
              onClick={handleConfirm}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-r from-brand-600 to-brand-700 px-3.5 text-xs font-bold text-white shadow-[0_2px_8px_rgba(200,16,46,0.25)] ring-1 ring-brand-700/20 transition-all duration-150 ease-out hover:from-brand-500 hover:to-brand-600 active:scale-98 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <CalendarCheck className="size-3.5" />
              Xếp lịch {parsedWords.length} ngày
            </button>
          </div>
        </>
      )}
    </div>
  )
}
