import * as React from 'react'
import { ChevronDownIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

// A styled native <select>: light, keyboard-friendly, and right for dense rows of fields.
function NativeSelect({ className, ...props }: React.ComponentProps<'select'>): React.JSX.Element {
  return (
    <div data-slot="native-select-wrapper" className={cn('relative w-fit has-[select:disabled]:opacity-50', className)}>
      <select
        data-slot="native-select"
        className="h-8 w-full min-w-0 cursor-pointer appearance-none rounded-md border border-input bg-[var(--c-0e0e0e)] py-1 pr-8 pl-2.5 text-[13px] shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed [&>option]:bg-popover"
        {...props}
      />
      <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
    </div>
  )
}

export { NativeSelect }
