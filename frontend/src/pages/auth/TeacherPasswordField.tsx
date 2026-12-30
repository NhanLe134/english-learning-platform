import { useState, type ComponentProps } from 'react'
import { Eye, EyeOff } from 'lucide-react'

type Props = Omit<ComponentProps<'input'>, 'type' | 'id'> & { label: string; name: string }

export function TeacherPasswordField({ label, name, ...input }: Props) {
  const [visible, setVisible] = useState(false)
  return (
    <div className="grid gap-1.5 text-sm font-medium text-slate-700">
      <label htmlFor={name}>{label}</label>
      <div className="relative">
        <input
          {...input}
          id={name}
          name={name}
          type={visible ? 'text' : 'password'}
          className="w-full rounded-lg border border-slate-300 py-2 pl-3 pr-12 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200"
        />
        <button
          type="button"
          aria-label={`${visible ? 'Ẩn' : 'Hiện'} ${label.toLowerCase()}`}
          aria-controls={name}
          disabled={input.disabled}
          onClick={() => setVisible(previous => !previous)}
          className="absolute inset-y-0 right-0 flex w-11 cursor-pointer items-center justify-center rounded-lg text-slate-500 hover:text-brand-600"
        >
          {visible ? <EyeOff size={17} aria-hidden /> : <Eye size={17} aria-hidden />}
        </button>
      </div>
    </div>
  )
}
