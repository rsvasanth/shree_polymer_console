import * as React from "react"
import { type VariantProps } from "class-variance-authority"
import { Button, buttonVariants } from "@/components/ui/button"

type ButtonOwnProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }

export type IconButtonProps = Omit<ButtonOwnProps, "size" | "aria-label"> & {
  "aria-label": string
  size?: "icon" | "icon-sm" | "icon-lg"
}

export function IconButton({
  size = "icon",
  ...props
}: IconButtonProps) {
  return <Button size={size} {...props} />
}
