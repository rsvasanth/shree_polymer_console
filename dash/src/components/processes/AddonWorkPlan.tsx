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

import { Search, AlertCircle } from "lucide-react"
import { toast } from "sonner"
import type { ProcessComponentProps } from "@/lib/processRegistry"

type Row = {
  item: string
  press: string
  mould: string
}

export function AddonWorkPlan({
  processCode,
  onComplete
}: ProcessComponentProps) {

  const { currentUser } = useFrappeAuth()

  const today = new Date()
  const [selectedDate, setSelectedDate] = useState(today)

  const [shift, setShift] = useState("")
  const [supervisorId, setSupervisorId] = useState("")
  const [supervisorName, setSupervisorName] = useState("")

  const [rows, setRows] = useState<Row[]>([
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

  // ── Supervisor Scan ─────────────────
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
        toast.error("Invalid Supervisor")
      }
    } catch (e: any) {
      toast.error(e.message)
    }
  }

  // ── Row Handling ───────────────────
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

  // ── VALIDATION ─────────────────────
  const validateRows = () => {
    const seen = new Set()

    for (const row of rows) {
      if (!row.item || !row.press || !row.mould) {
        toast.error("Fill all fields")
        return false
      }

      const key = `${row.item}-${row.mould}`

      if (seen.has(key)) {
        toast.error("Duplicate mould for same item not allowed")
        return false
      }

      seen.add(key)
    }

    return true
  }

  // ── Payload ───────────────────────
  const buildPayload = () => {
    return {
      reference_id: Date.now().toString(),

      metadata: {
        process_type: "ADD_ON_WORK_PLANNING",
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

  // ── Submit ────────────────────────
  const handleSubmit = async () => {

    // Date validation (only today)
    if (format(selectedDate, "yyyy-MM-dd") !== format(new Date(), "yyyy-MM-dd")) {
      return toast.error("Only current date allowed")
    }

    if (!shift) return toast.error("Shift is mandatory")
    if (!supervisorName) return toast.error("Scan valid supervisor")

    if (!validateRows()) return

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

      toast.success("Add-on Work Plan Saved")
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
      <div className="p-4 rounded-xl bg-primary text-white">

        <div className="flex justify-between items-center">
          <h2 className="font-bold">ADD-ON WORK PLANNING</h2>

          <Badge className="bg-white text-primary">
            {format(new Date(), "dd/MM/yyyy HH:mm")}
          </Badge>
        </div>

        <div className="mt-4 flex gap-3">

          {/* Supervisor */}
          <Input
            placeholder="SCAN SUPERVISOR ID..."
            value={supervisorId}
            onChange={(e) => setSupervisorId(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSupervisorScan()}
            className="w-[250px] bg-white border border-black"
          />

          <Button onClick={handleSupervisorScan}>
            <Search />
          </Button>

          {supervisorName && (
            <Badge className="bg-green-600 text-white">
              ✓ {supervisorName}
            </Badge>
          )}

          {/* Date */}
          <Input
            type="date"
            value={format(selectedDate, "yyyy-MM-dd")}
            onChange={(e) => setSelectedDate(new Date(e.target.value))}
            className="w-[180px] bg-white border border-black"
          />

        </div>
      </div>

      {/* BODY */}
      <Card>
        <CardHeader>
          <CardTitle>Work Plan Details</CardTitle>
        </CardHeader>

        <CardContent className="space-y-4">

          {/* SHIFT */}
          <Input
            placeholder="Shift"
            value={shift}
            onChange={(e) => setShift(e.target.value)}
            className="w-[200px] bg-white border border-black"
          />

          {/* TABLE */}
          <table className="w-full border border-gray-300">
            <thead className="bg-gray-200 text-xs uppercase">
              <tr>
                <th className="p-3">Item</th>
                <th className="p-3">Workstation</th>
                <th className="p-3">Mould</th>
                <th className="p-3 w-[50px]"></th>
              </tr>
            </thead>

            <tbody>
              {rows.map((row, index) => (
                <tr key={index} className="border-t">

                  <td className="p-3">
                    <Input
                      value={row.item}
                      className="w-[200px] bg-white border border-black"
                      onChange={(e) => updateRow(index, "item", e.target.value)}
                    />
                  </td>

                  <td className="p-3">
                    <Input
                      value={row.press}
                      className="w-[200px] bg-white border border-black"
                      onChange={(e) => updateRow(index, "press", e.target.value)}
                    />
                  </td>

                  <td className="p-3">
                    <Input
                      value={row.mould}
                      className="w-[200px] bg-white border border-black"
                      onChange={(e) => updateRow(index, "mould", e.target.value)}
                    />
                  </td>

                  <td className="p-3 text-center">
                    <button
                      onClick={() => removeRow(index)}
                      className="w-6 h-6 bg-red-400 text-white rounded"
                    >
                      ✕
                    </button>
                  </td>

                </tr>
              ))}
            </tbody>
          </table>

          <Button
            onClick={addRow}
            className="bg-green-600 text-white"
          >
            + ADD ITEM
          </Button>

          <div className="flex justify-center">
            <Button
              onClick={handleSubmit}
              className="bg-green-600 text-white px-16 py-3 text-lg"
            >
              SAVE ADD-ON PLAN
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