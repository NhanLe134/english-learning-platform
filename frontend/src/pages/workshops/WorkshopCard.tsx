import { ArrowRight, CalendarDays, CheckCircle2, Clock, Presentation, UserRound, Users, Video } from 'lucide-react'
import {
  formatSeats,
  formatWorkshopDate,
  formatWorkshopPrice,
  formatWorkshopTimeRange,
  registrationBlockedReason,
  type PublicWorkshop,
} from './workshopApi'

interface WorkshopCardProps {
  workshop: PublicWorkshop
  onRegister: (workshop: PublicWorkshop) => void
  /** Replaces the register button, e.g. "Đã đăng ký" on the student page. */
  registeredLabel?: string | null
  /**
   * vertical (default): portrait card for the /workshops grids.
   * ticket: landscape ticket for the dark homepage section.
   */
  variant?: 'vertical' | 'ticket'
}

export function WorkshopCard({ variant = 'vertical', ...props }: WorkshopCardProps) {
  return variant === 'ticket' ? <TicketCard {...props} /> : <VerticalCard {...props} />
}

type CardProps = Omit<WorkshopCardProps, 'variant'>

function seatsAreLow(workshop: PublicWorkshop): boolean {
  return workshop.seatsLeft !== null && workshop.seatsLeft <= 5
}

function datePart(value: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', ...options }).format(new Date(value))
}

/* --------------------------------- Vertical -------------------------------- */
/*
 * Every text block has a fixed height (title 2 lines, description 2 lines,
 * one line per detail) so cards in the same row line up no matter how much
 * text each workshop has.
 */

function VerticalCard({ workshop, onRegister, registeredLabel }: CardProps) {
  const blocked = registrationBlockedReason(workshop)
  const day = datePart(workshop.startTime, { day: '2-digit' })
  const month = datePart(workshop.startTime, { month: 'numeric' })

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm transition-all duration-200 hover:-translate-y-1 hover:shadow-xl hover:shadow-ink-900/10">
      {/* Cover */}
      <div className="relative aspect-[16/9] overflow-hidden bg-gradient-to-br from-brand-500 to-brand-700">
        {workshop.thumbnailUrl ? (
          <img
            src={workshop.thumbnailUrl}
            alt=""
            loading="lazy"
            className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
        ) : (
          <div className="flex size-full items-center justify-center" aria-hidden="true">
            <Presentation className="size-16 text-white/25" strokeWidth={1.5} />
          </div>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/10" aria-hidden="true" />

        <div className="absolute left-3 top-3 flex min-w-12 flex-col items-center rounded-xl bg-white px-2 py-1.5 shadow-md">
          <span className="text-xl font-black leading-none text-brand-600">{day}</span>
          <span className="mt-0.5 text-[10px] font-bold uppercase text-ink-500">Th{month}</span>
        </div>
        {workshop.category && (
          <span className="absolute right-3 top-3 max-w-[60%] truncate rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-bold text-brand-600 shadow-sm backdrop-blur">
            {workshop.category}
          </span>
        )}
        <span
          className={`absolute bottom-3 left-3 flex items-center gap-1 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-semibold backdrop-blur ${seatsAreLow(workshop) ? 'text-amber-300' : 'text-white'}`}
        >
          <Users className="size-3" />
          {formatSeats(workshop)}
        </span>
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col p-4">
        <h3 className="line-clamp-2 min-h-11 text-base font-bold leading-[1.375rem] text-ink-900" title={workshop.title}>
          {workshop.title}
        </h3>
        <p className="mt-1 line-clamp-2 h-10 text-xs leading-5 text-ink-500" title={workshop.description ?? undefined}>
          {workshop.description}
        </p>

        <div className="mt-3 space-y-1.5 text-xs text-ink-700">
          <div className="flex items-center gap-1.5">
            <CalendarDays className="size-3.5 shrink-0 text-brand-600" />
            <span className="truncate capitalize">{formatWorkshopDate(workshop.startTime)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <Clock className="size-3.5 shrink-0 text-brand-600" />
            <span>{formatWorkshopTimeRange(workshop.startTime, workshop.endTime)}</span>
            <span className="text-ink-400">·</span>
            <Video className="size-3.5 shrink-0 text-brand-600" />
            <span>Trực tuyến</span>
          </div>
          <div className="flex items-center gap-1.5">
            <UserRound className="size-3.5 shrink-0 text-brand-600" />
            <span className="truncate" title={workshop.speakerTitle ? `${workshop.speakerName} — ${workshop.speakerTitle}` : workshop.speakerName}>
              {workshop.speakerName}
              {workshop.speakerTitle && <span className="text-ink-500"> — {workshop.speakerTitle}</span>}
            </span>
          </div>
        </div>

        {/* Tear line + price / action */}
        <div className="mt-auto pt-4">
          <div className="flex items-center justify-between gap-3 border-t-2 border-dashed border-gray-100 pt-3">
            <span className={`shrink-0 text-lg font-black ${workshop.price > 0 ? 'text-ink-900' : 'text-emerald-600'}`}>
              {formatWorkshopPrice(workshop.price)}
            </span>
            <CardAction workshop={workshop} onRegister={onRegister} registeredLabel={registeredLabel} blocked={blocked} />
          </div>
        </div>
      </div>
    </article>
  )
}

function CardAction({ workshop, onRegister, registeredLabel, blocked }: CardProps & { blocked: string | null }) {
  if (registeredLabel) {
    return (
      <span className="flex min-w-0 items-center gap-1 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700" title={registeredLabel}>
        <CheckCircle2 className="size-3.5 shrink-0" />
        <span className="truncate">Đã đăng ký</span>
      </span>
    )
  }
  if (blocked) {
    return <span className="truncate rounded-full bg-gray-100 px-3 py-1.5 text-xs font-semibold text-ink-500">{blocked}</span>
  }
  return (
    <button
      type="button"
      onClick={() => onRegister(workshop)}
      className="flex shrink-0 items-center gap-1.5 rounded-full bg-brand-600 px-4 py-2 text-xs font-bold text-white shadow-md shadow-brand-600/30 transition-colors hover:bg-brand-700"
    >
      Giữ chỗ ngay
      <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
    </button>
  )
}

/* ---------------------------------- Ticket --------------------------------- */

/** The notches are punched with the homepage section colour (#17181c). */
const NOTCH = 'absolute -right-2 size-4 rounded-full bg-[#17181c]'

function TicketCard({ workshop, onRegister, registeredLabel }: CardProps) {
  const blocked = registrationBlockedReason(workshop)
  const weekday = datePart(workshop.startTime, { weekday: 'long' })
  const day = datePart(workshop.startTime, { day: '2-digit' })
  const month = datePart(workshop.startTime, { month: 'numeric' })
  const year = datePart(workshop.startTime, { year: 'numeric' })

  return (
    <article className="group flex rounded-2xl bg-white shadow-lg shadow-black/20 transition-transform duration-200 hover:-translate-y-1">
      {/* Stub: date (thumbnail behind it when there is one) */}
      <div className="relative flex w-24 shrink-0 flex-col items-center justify-center rounded-l-2xl bg-gradient-to-br from-brand-500 to-brand-700 px-2 text-center text-white sm:w-32">
        {workshop.thumbnailUrl && (
          <>
            <img src={workshop.thumbnailUrl} alt="" className="absolute inset-0 size-full rounded-l-2xl object-cover" loading="lazy" />
            <div className="absolute inset-0 rounded-l-2xl bg-gradient-to-br from-brand-700/85 to-ink-900/80" aria-hidden="true" />
          </>
        )}
        <span className="relative text-[11px] font-semibold uppercase tracking-wide text-white/75">{weekday}</span>
        <span className="relative my-1 text-4xl font-black leading-none">{day}</span>
        <span className="relative rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold">
          Th{month} · {year}
        </span>
        {/* Perforation */}
        <span className={`${NOTCH} -top-2`} aria-hidden="true" />
        <span className={`${NOTCH} -bottom-2`} aria-hidden="true" />
      </div>

      {/* Body */}
      <div className="flex min-w-0 flex-1 flex-col border-l-2 border-dashed border-gray-200 py-4 pl-5 pr-4">
        <div className="flex items-center gap-2 text-[11px] font-semibold">
          {workshop.category && (
            <span className="max-w-[55%] truncate rounded-full bg-brand-50 px-2 py-0.5 text-brand-600">
              {workshop.category}
            </span>
          )}
          <span className={`ml-auto flex shrink-0 items-center gap-1 ${seatsAreLow(workshop) ? 'text-amber-600' : 'text-ink-500'}`}>
            <Users className="size-3" />
            {formatSeats(workshop)}
          </span>
        </div>

        <h3 className="mt-1.5 line-clamp-1 text-base font-bold text-ink-900" title={workshop.title}>
          {workshop.title}
        </h3>
        <p className="mt-0.5 line-clamp-1 h-4 text-xs leading-4 text-ink-500" title={workshop.description ?? undefined}>
          {workshop.description}
        </p>

        <div className="mt-2.5 flex items-center gap-x-3 text-xs text-ink-700">
          <span className="flex shrink-0 items-center gap-1">
            <Clock className="size-3.5 text-brand-600" />
            {formatWorkshopTimeRange(workshop.startTime, workshop.endTime)}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            <Video className="size-3.5 text-brand-600" />
            Trực tuyến
          </span>
          <span className="flex min-w-0 items-center gap-1" title={workshop.speakerTitle ?? undefined}>
            <UserRound className="size-3.5 shrink-0 text-brand-600" />
            <span className="truncate">{workshop.speakerName}</span>
          </span>
        </div>

        <div className="mt-auto flex items-center justify-between gap-3 pt-3">
          <span className={`text-lg font-black ${workshop.price > 0 ? 'text-ink-900' : 'text-emerald-600'}`}>
            {formatWorkshopPrice(workshop.price)}
          </span>
          <CardAction workshop={workshop} onRegister={onRegister} registeredLabel={registeredLabel} blocked={blocked} />
        </div>
      </div>
    </article>
  )
}
