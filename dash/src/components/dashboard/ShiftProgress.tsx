import { useFrappeGetCall } from "frappe-react-sdk"
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Target, TrendingUp } from "lucide-react"

export function ShiftProgress() {
    const today = new Date().toISOString().split('T')[0]

    const { data } = useFrappeGetCall(
        'frappe.client.get_count',
        {
            doctype: 'Console Transaction Log',
            filters: JSON.stringify([
                ['submission_time', '>=', `${today} 00:00:00`],
                ['status', '=', 'Success']
            ])
        }
    )

    const count = data?.message || 0
    const target = 100 // Demo target
    const percentage = Math.min(Math.round((count / target) * 100), 100)

    return (
        <Card className="border-4 border-primary/20 bg-background/50 rounded-none shadow-none">
            <CardHeader className="border-b-2 border-primary/10 py-3">
                <CardTitle className="text-sm font-black uppercase tracking-widest flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <Target className="h-4 w-4 text-purple-500" />
                        Shift Progress
                    </div>
                    <span className="text-xs font-black text-purple-500">{percentage}%</span>
                </CardTitle>
            </CardHeader>
            <CardContent className="p-4">
                <div className="flex items-center justify-between mb-4">
                    <div className="flex flex-col">
                        <span className="text-3xl font-black tabular-nums">{count}</span>
                        <span className="text-[10px] font-bold uppercase opacity-60">Actual Batches</span>
                    </div>
                    <TrendingUp className="h-8 w-8 text-primary/20" />
                    <div className="flex flex-col items-end">
                        <span className="text-3xl font-black tabular-nums">{target}</span>
                        <span className="text-[10px] font-bold uppercase opacity-60">Daily Target</span>
                    </div>
                </div>
                <Progress value={percentage} className="h-6 rounded-none border-2 border-primary/20 bg-primary/5" />
            </CardContent>
        </Card>
    )
}
