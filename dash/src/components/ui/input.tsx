import * as React from "react"

import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground",
        "bg-slate-800/80 border-slate-400 text-white font-black uppercase tracking-tight",
        "h-12 w-full min-w-0 rounded-none border-2 px-4 py-2 text-base shadow-none",
        "transition-[color,box-shadow,border-color] outline-none",
        "focus-visible:border-emerald-500 focus-visible:ring-emerald-500/30 focus-visible:ring-[3px]",
        "file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium",
        "disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        "aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
        className
      )}
      {...props}
    />
  )
}

export { Input }
