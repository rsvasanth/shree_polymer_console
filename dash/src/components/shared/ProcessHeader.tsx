import * as React from "react"
import { type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"

export interface ProcessHeaderProps {
  icon: LucideIcon
  title: string
  subtitle?: string
  actions?: React.ReactNode
  children?: React.ReactNode
  className?: string
}

export interface ProcessHeaderTimestampProps {
  icon: LucideIcon
  label: string
  value: string
}

export function ProcessHeaderTimestamp({
  icon: Icon,
  label,
  value,
}: ProcessHeaderTimestampProps) {
  return (
    <div className="flex flex-col items-end gap-1 text-slate-400">
      <Label className="text-[10px] uppercase font-black tracking-widest flex items-center gap-1 opacity-70">
        <Icon className="h-3 w-3" aria-hidden="true" /> {label}
      </Label>
      <Badge
        variant="outline"
        className="h-10 px-4 text-sm font-black bg-slate-800 text-blue-400 border-slate-700 shadow-sm rounded-lg border-0"
      >
        {value}
      </Badge>
    </div>
  )
}

export function ProcessHeader({
  icon: Icon,
  title,
  subtitle,
  actions,
  children,
  className,
}: ProcessHeaderProps) {
  return (
    <header
      className={cn(
        "p-6 rounded-2xl bg-process-header shadow-xl border-b-4 border-blue-900/30 space-y-6",
        className
      )}
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-blue-600 rounded-xl shadow-lg shadow-blue-900/20 text-white">
              <Icon className="h-6 w-6" aria-hidden="true" />
            </div>
            <h2 className="text-2xl font-black uppercase tracking-tight text-white italic">
              {title}
            </h2>
          </div>
          {subtitle && (
            <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest pl-14">
              {subtitle}
            </div>
          )}
        </div>
        {actions && <div className="flex items-center gap-3">{actions}</div>}
      </div>
      {children}
    </header>
  )
}
