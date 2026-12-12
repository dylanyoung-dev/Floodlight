import * as React from 'react'
import { Slot as SlotPrimitive } from 'radix-ui'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-[color,box-shadow] [&>svg]:pointer-events-none [&>svg]:size-3',
  {
    variants: {
      variant: {
        default: 'border-lime-dim bg-lime-bg text-lime',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        outline: 'border-input text-muted-2',
        warn: 'border-warn/40 bg-warn/10 text-warn',
        destructive: 'border-destructive/40 bg-destructive/10 text-destructive',
        mocked: 'border-mocked/40 bg-mocked/10 text-mocked'
      }
    },
    defaultVariants: { variant: 'default' }
  }
)

function Badge({ className, variant, asChild = false, ...props }: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants> & { asChild?: boolean }): React.JSX.Element {
  const Comp = asChild ? SlotPrimitive.Slot : 'span'
  return <Comp data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { Badge, badgeVariants }
