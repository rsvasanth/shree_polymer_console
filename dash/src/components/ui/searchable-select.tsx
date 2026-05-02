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
        <div className="space-y-2">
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
                            "w-full h-12 justify-between rounded-none border-2 px-4",
                            "bg-slate-800/80 border-slate-400 text-white font-black uppercase tracking-tight",
                            "hover:bg-slate-800 hover:text-white hover:border-slate-300",
                            "focus-visible:border-emerald-500 focus-visible:ring-emerald-500/30 focus-visible:ring-[3px]",
                            !value && "text-white/60",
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
                        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 text-white" />
                    </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[--radix-popover-trigger-width] p-0 bg-white border-2 border-slate-200 shadow-xl" align="start">
                    <Command className="bg-white">
                        <div className="flex items-center border-b-2 border-slate-200 px-3 bg-slate-50">
                            <Search className="mr-2 h-4 w-4 shrink-0 text-slate-500" />
                            <CommandInput
                                placeholder={placeholder}
                                className="flex h-11 w-full rounded-md bg-transparent py-3 text-sm outline-none text-slate-800 placeholder:text-slate-400 disabled:cursor-not-allowed disabled:opacity-50"
                            />
                        </div>
                        <CommandList className="bg-white max-h-[300px]">
                            <CommandEmpty className="text-slate-500 py-6 text-center">{emptyMessage}</CommandEmpty>
                            <CommandGroup>
                                {options.map((option) => (
                                    <CommandItem
                                        key={option.value}
                                        value={option.label}
                                        onSelect={() => {
                                            onChange(option.value)
                                            setOpen(false)
                                        }}
                                        className="text-slate-800 hover:bg-blue-50 aria-selected:bg-blue-100 aria-selected:text-blue-900"
                                    >
                                        <Check
                                            className={cn(
                                                "mr-2 h-4 w-4 text-blue-600",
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
