import * as React from "react"
import { Check, ChevronsUpDown, Search } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"
import { Label } from "@/components/ui/label"

interface SearchableSelectProps {
    label?: string
    placeholder?: string
    emptyMessage?: string
    options: { value: string; label: string }[]
    value: string
    onChange: (value: string) => void
    disabled?: boolean
    required?: boolean
    error?: string
    isLoading?: boolean
    className?: string
    id?: string
}

export function SearchableSelect({
    label,
    placeholder = "Search...",
    emptyMessage = "No results found.",
    options,
    value,
    onChange,
    disabled = false,
    required = false,
    error,
    isLoading = false,
    className,
    id,
}: SearchableSelectProps) {
    const [open, setOpen] = React.useState(false)

    const selectedOption = options.find((option) => option.value === value)

    return (
        <div className="space-y-1.5">
            {label && (
                <Label>
                    {label}
                    {required && <span className="text-destructive ml-1">*</span>}
                </Label>
            )}
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger asChild>
                    <Button
                        variant="outline"
                        role="combobox"
                        aria-expanded={open}
                        className={cn(
                            "w-full justify-between font-normal",
                            !value && "text-muted-foreground",
                            error && "border-destructive",
                            className
                        )}
                        disabled={disabled || isLoading}
                        id={id}
                    >
                        {isLoading
                            ? "Loading..."
                            : selectedOption
                                ? selectedOption.label
                                : placeholder}
                        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-70 text-muted-foreground" />
                    </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
                    <Command>
                        <div className="flex items-center border-b border-border px-2.5 bg-muted/40">
                            <Search className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
                            <CommandInput
                                placeholder={placeholder}
                                className="flex h-8 w-full rounded-sm bg-transparent py-1 text-sm outline-none text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
                            />
                        </div>
                        <CommandList className="max-h-[300px]">
                            <CommandEmpty className="text-muted-foreground py-6 text-center text-sm">{emptyMessage}</CommandEmpty>
                            <CommandGroup>
                                {options.map((option) => (
                                    <CommandItem
                                        key={option.value}
                                        value={option.label}
                                        onSelect={() => {
                                            onChange(option.value)
                                            setOpen(false)
                                        }}
                                        className="text-foreground hover:bg-accent aria-selected:bg-accent aria-selected:text-accent-foreground"
                                    >
                                        <Check
                                            className={cn(
                                                "mr-2 h-4 w-4 text-primary",
                                                value === option.value
                                                    ? "opacity-100"
                                                    : "opacity-0"
                                            )}
                                        />
                                        {option.label}
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        </CommandList>
                    </Command>
                </PopoverContent>
            </Popover>
            {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
    )
}
