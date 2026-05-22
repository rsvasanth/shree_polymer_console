import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const inputVariants = cva(
  [
    "file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground",
    "bg-card border-input text-foreground",
    "w-full min-w-0 rounded-sm border px-2.5 text-sm shadow-none",
    "transition-[color,border-color] outline-none",
    "focus-visible:border-ring focus-visible:ring-ring/30 focus-visible:ring-[2px]",
    "file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium",
    "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
    "aria-invalid:ring-destructive/20 aria-invalid:border-destructive",
  ].join(" "),
  {
    variants: {
      size: {
        default: "h-8 py-1",
        sm: "h-7 py-0.5 text-xs",
        touch: "h-10 py-2 text-sm",
      },
    },
    defaultVariants: { size: "default" },
  }
)

type InputSize = VariantProps<typeof inputVariants>["size"]

type InputProps = Omit<React.ComponentProps<"input">, "size"> & {
  size?: InputSize
}

function Input({ className, type, size, ...props }: InputProps) {
  return (
    <input
      type={type}
      data-slot="input"
      data-size={size ?? "default"}
      className={cn(inputVariants({ size }), className)}
      {...props}
    />
  )
}

export { Input, inputVariants }
