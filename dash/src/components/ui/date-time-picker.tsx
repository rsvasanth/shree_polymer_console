import * as React from "react"
import { format } from "date-fns"
import { Calendar as CalendarIcon, Clock } from "lucide-react"

import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover"
import { Input } from "@/components/ui/input"

export interface DateTimePickerProps {
    date?: Date
    setDate: (date?: Date) => void
    label?: string
    error?: string
}

export function DateTimePicker({ date, setDate, label, error }: DateTimePickerProps) {
    const [selectedDate, setSelectedDate] = React.useState<Date | undefined>(date)
    const [timeValue, setTimeValue] = React.useState<string>(
        date ? format(date, "HH:mm") : "00:00"
    )

    const handleDateSelect = (newDate: Date | undefined) => {
        if (!newDate) return

        // Maintain the existing time if possible
        const [hours, minutes] = timeValue.split(":").map(Number)
        const updatedDate = new Date(newDate)
        updatedDate.setHours(hours)
        updatedDate.setMinutes(minutes)

        setSelectedDate(updatedDate)
        setDate(updatedDate)
    }

    const handleTimeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const newTime = e.target.value
        setTimeValue(newTime)

        if (selectedDate) {
            const [hours, minutes] = newTime.split(":").map(Number)
            const updatedDate = new Date(selectedDate)
            updatedDate.setHours(hours)
            updatedDate.setMinutes(minutes)
            setSelectedDate(updatedDate)
            setDate(updatedDate)
        }
    }

    return (
        <div className="space-y-1">
            {label && <label className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70">{label}</label>}
            <Popover>
                <PopoverTrigger asChild>
                    <Button
                        variant={"outline"}
                        className={cn(
                            "w-full justify-start text-left font-normal h-10 border-slate-600 bg-slate-800/50 hover:bg-slate-800 text-white",
                            !date && "text-muted-foreground",
                            error && "border-destructive"
                        )}
                    >
                        <CalendarIcon className="mr-2 h-4 w-4 text-emerald-500" />
                        {date ? format(date, "PPP HH:mm") : <span>Pick a date & time</span>}
                    </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0 bg-slate-900 border-slate-700" align="start">
                    <Calendar
                        mode="single"
                        selected={selectedDate}
                        onSelect={handleDateSelect}
                        initialFocus
                        className="rounded-t-md"
                    />
                    <div className="p-3 border-t border-slate-700 flex items-center gap-3">
                        <Clock className="h-4 w-4 text-emerald-500" />
                        <Input
                            type="time"
                            value={timeValue}
                            onChange={handleTimeChange}
                            className="flex-1 h-9 bg-slate-800 border-slate-600 text-white"
                        />
                    </div>
                </PopoverContent>
            </Popover>
            {error && <p className="text-sm text-destructive mt-1">{error}</p>}
        </div>
    )
}
