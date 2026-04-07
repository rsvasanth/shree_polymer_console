import { useState } from "react"
import { useFrappePostCall, useFrappeAuth } from "frappe-react-sdk"
import { format } from "date-fns"

import {
  Card, CardContent, CardHeader, CardTitle
} from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Alert, AlertDescription } from "@/components/ui/alert"

import {
  Search, AlertCircle
} from "lucide-react"

import type { ProcessComponentProps } from "@/lib/processRegistry"
import { toast } from "sonner"

export function WorkPlanEntry({
  processCode,
  onComplete
}: ProcessComponentProps) {

  const { currentUser } = useFrappeAuth()

  const [selectedDate, setSelectedDate] = useState(new Date())
  const displayDate = format(selectedDate, "dd/MM/yyyy HH:mm")

  const [shift, setShift] = useState("")
  const [supervisorId, setSupervisorId] = useState("")
  const [supervisorName, setSupervisorName] = useState("")

  const [rows, setRows] = useState([
    { item: "", press: "", mould: "" }
  ])

  const [error, setError] = useState("")
  const [isSubmitting, setIsSubmitting] = useState(false)

  const { call: validateOperator } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.validate_operator_role"
  )

  const { call: initializeSubmission } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.initialize_submission"
  )

  const { call: executeSubmissionStep } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.execute_submission_step"
  )

  const handleSupervisorScan = async () => {
    if (!supervisorId) return

    try {
      const res = await validateOperator({
        employee_id: supervisorId,
        required_role: "Line Inspector"
      })

      const result = res?.message || res

      if (result?.status === "Success") {
        setSupervisorName(result.employee_name)
      } else {
        setSupervisorName("")
        toast.error(result?.message || "Invalid Supervisor")
      }
    } catch (e: any) {
      toast.error(e.message)
    }
  }

  const addRow = () => {
    setRows(prev => [...prev, { item: "", press: "", mould: "" }])
  }

  const removeRow = (index: number) => {
    setRows(prev => prev.filter((_, i) => i !== index))
  }

  const updateRow = (
    index: number,
    field: "item" | "press" | "mould",
    value: string
  ) => {
    const updated = [...rows]
    updated[index][field] = value

    if (field === "item") {
      updated[index].mould = ""
    }

    setRows(updated)
  }

  const buildPayload = () => {
    return {
      reference_id: Date.now().toString(),

      metadata: {
        process_type: "WORK_PLANNING",
        process_code: processCode,
        entry_role: "Line Inspector"
      },

      context_data: {
        date: format(selectedDate, "yyyy-MM-dd"),
        shift_type: shift,
        supervisor_id: supervisorId,
        supervisor_name: supervisorName,
        items: rows
      },

      run_as: currentUser
    }
  }

  const handleSubmit = async () => {

    if (!shift) return toast.error("Shift is mandatory")
    if (!supervisorName) return toast.error("Scan valid supervisor")

    if (rows.some(r => !r.item || !r.press || !r.mould)) {
      return toast.error("Fill all rows properly")
    }

    const payload = buildPayload()
    setIsSubmitting(true)

    try {
      const init = await initializeSubmission({ payload })
      const initRes = init?.message || init

      if (initRes.status !== "Success")
        throw new Error(initRes.message)

      await Promise.all(
        initRes.target_logs.map((log: any) =>
          executeSubmissionStep({
            log_name: log.log_name,
            target_info: log
          })
        )
      )

      toast.success("Work Planning Saved Successfully")
      onComplete?.(payload)

    } catch (e: any) {
      setError(e.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="p-4 space-y-4">

      {/* HEADER */}
      <div className="p-4 rounded-xl bg-primary text-white shadow-xl">

        <div className="flex justify-between items-center">
          <div>
            <h2 className="font-black text-lg">WORK PLANNING</h2>
            <p className="text-xs opacity-70">LINE INSPECTOR ENTRY</p>
          </div>

          <Badge className="bg-white text-primary font-bold">
            {displayDate}
          </Badge>
        </div>

        {/* DATE + SUPERVISOR */}
        <div className="mt-4 flex items-center gap-3">

  {/* SUPERVISOR FIRST */}
  <Input
    placeholder="SCAN SUPERVISOR ID..."
    value={supervisorId}
    onChange={(e) => setSupervisorId(e.target.value)}
    onKeyDown={(e) => e.key === "Enter" && handleSupervisorScan()}
    className="w-[250px] bg-white text-black border border-black"
  />

  <Button onClick={handleSupervisorScan}>
    <Search />
  </Button>

  {supervisorName && (
    <Badge className="bg-green-600 text-white font-bold">
      ✓ {supervisorName}
    </Badge>
  )}

  {/* DATE NEXT */}
  <Input
    type="date"
    value={format(selectedDate, "yyyy-MM-dd")}
    onChange={(e) => setSelectedDate(new Date(e.target.value))}
    className="w-[180px] bg-white text-black border border-black ml-4"
  />

</div>
      </div>

      {/* FORM */}
      <Card>
        <CardHeader>
          <CardTitle>Work Plan Details</CardTitle>
        </CardHeader>

        <CardContent className="space-y-4">

          {/* SHIFT */}
          <Input
            placeholder="Shift (A / B / C)"
            value={shift}
            onChange={(e) => setShift(e.target.value)}
            className="w-[200px] bg-white border border-black"
          />

          {/* TABLE */}
          <table className="w-full border border-gray-300 rounded-md overflow-hidden">

  <thead className="bg-gray-200 text-xs font-bold uppercase">
    <tr>
      <th className="p-3 text-left">Item</th>
      <th className="p-3 text-left">Workstation</th>
      <th className="p-3 text-left">Mould</th>
      <th className="p-3 w-[60px]"></th>
    </tr>
  </thead>

  <tbody>
    {rows.map((row, index) => (
      <tr key={index} className="border-t">

        {/* ITEM */}
        <td className="p-3">
          <Input
            value={row.item}
            placeholder="Select Item"
            className="h-9 w-[220px] bg-white border border-black"
            onChange={(e) =>
              updateRow(index, "item", e.target.value)
            }
          />
        </td>

        {/* WORKSTATION */}
        <td className="p-3">
          <Input
            value={row.press}
            placeholder="Select Workstation"
            className="h-9 w-[220px] bg-white border border-black"
            onChange={(e) =>
              updateRow(index, "press", e.target.value)
            }
          />
        </td>

        {/* MOULD */}
        <td className="p-3">
          <Input
            value={row.mould}
            placeholder="Select Mould"
            className="h-9 w-[220px] bg-white border border-black"
            onChange={(e) =>
              updateRow(index, "mould", e.target.value)
            }
          />
        </td>

        {/* DELETE BUTTON */}
        <td className="p-3 text-center">
          <button
            onClick={() => removeRow(index)}
            disabled={rows.length === 1}
            className="w-7 h-7 rounded-md bg-red-300 text-white text-sm flex items-center justify-center hover:bg-red-400"
          >
            ✕
          </button>
        </td>

      </tr>
    ))}
  </tbody>
</table>
          <div className="mt-3">
  <Button
    onClick={addRow}
    className="bg-green-600 hover:bg-green-700 text-white font-bold px-4 py-2"
  >
    + ADD ITEM
  </Button>
</div>

          {/* SAVE BUTTON */}
          <div className="flex justify-center mt-6">
  <Button
    onClick={handleSubmit}
    className="bg-green-600 hover:bg-green-700 text-white font-bold px-16 py-3 text-lg rounded-md shadow-md"
  >
    SAVE WORK PLAN
  </Button>
</div>

        </CardContent>
      </Card>

      {error && (
        <Alert className="bg-red-50 border-red-500">
          <AlertCircle />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

    </div>
  )
}