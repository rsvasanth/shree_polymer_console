import * as React from "react"
import { AlertTriangle, RefreshCw, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"

export interface ErrorStateProps {
  title: string
  description?: string
  icon?: LucideIcon
  onRetry?: () => void
  retryLabel?: string
  className?: string
}

export function ErrorState({
  title,
  description,
  icon: Icon = AlertTriangle,
  onRetry,
  retryLabel = "Retry",
  className,
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center text-center p-8 text-destructive",
        className
      )}
    >
      <Icon className="h-10 w-10 mb-3" aria-hidden="true" />
      <span className="font-bold uppercase tracking-widest text-sm">
        {title}
      </span>
      {description && (
        <p className="mt-1 text-xs font-medium text-muted-foreground max-w-sm">
          {description}
        </p>
      )}
      {onRetry && (
        <Button
          variant="outline"
          size="sm"
          onClick={onRetry}
          className="mt-4"
        >
          <RefreshCw className="h-3.5 w-3.5 mr-2" aria-hidden="true" />
          {retryLabel}
        </Button>
      )}
    </div>
  )
}
