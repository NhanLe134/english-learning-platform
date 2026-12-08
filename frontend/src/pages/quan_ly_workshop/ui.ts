// Button / control styles shared by the workshop admin screens.
// Same sizes and look as the course & exercise management pages.

export const btnPrimary =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-[#F60005] px-3.5 text-[12px] font-bold text-white shadow-[0_2px_8px_rgba(246,0,5,0.25)] transition-all duration-150 ease-out hover:-translate-y-0.5 hover:bg-[#D60004] hover:shadow-[0_4px_12px_rgba(246,0,5,0.35)] active:translate-y-0 active:scale-98 disabled:pointer-events-none disabled:opacity-50 cursor-pointer'

export const btnSecondary =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-3.5 text-[12px] font-semibold text-slate-700 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-all duration-150 ease-out hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:scale-98 disabled:pointer-events-none disabled:opacity-50 cursor-pointer'

export const btnDanger =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3.5 text-[12px] font-bold text-white shadow-[0_2px_8px_rgba(225,29,72,0.25)] transition-all duration-150 ease-out hover:bg-rose-700 active:scale-98 disabled:pointer-events-none disabled:opacity-50 cursor-pointer'

export const btnWarning =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-3.5 text-[12px] font-bold text-white shadow-[0_2px_8px_rgba(245,158,11,0.25)] transition-all duration-150 ease-out hover:bg-amber-600 active:scale-98 disabled:pointer-events-none disabled:opacity-50 cursor-pointer'

export const btnIcon =
  'inline-flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-all duration-150 ease-out hover:bg-slate-50 hover:text-ink-700 active:scale-98 disabled:pointer-events-none disabled:opacity-40 cursor-pointer'

export const chip = (active: boolean) =>
  `inline-flex h-8 items-center rounded-lg px-3 text-[12px] font-semibold transition-all duration-150 cursor-pointer ${
    active
      ? 'bg-ink-900 text-white shadow-sm'
      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
  }`

export const inputClass =
  'h-[38px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100 disabled:bg-slate-50'

export const textareaClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100'

export const labelClass = 'mb-1 block text-[12px] font-semibold text-ink-700'

export const modalOverlay = 'fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[2px]'
export const modalCard = 'w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-2xl'
