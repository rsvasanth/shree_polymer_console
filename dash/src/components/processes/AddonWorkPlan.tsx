import { useState,useEffect } from "react"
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

export function AddonWorkPlan({ processCode, onComplete }: ProcessComponentProps) {
  const [currentTime, setCurrentTime] = useState(new Date())
  const { currentUser } = useFrappeAuth()

  const [selectedDate, setSelectedDate] = useState(new Date())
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
useEffect(() => {
  const timer = setInterval(() => {
    setCurrentTime(new Date())
  }, 1000)

  return () => clearInterval(timer)
}, [])
  // ✅ Supervisor scan (same as sheeting)
  const handleSupervisorScan = async () => {
    if (!supervisorId.trim()) return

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

  // ✅ Rows
  const addRow = () => {
    setRows(prev => [...prev, { item: "", press: "", mould: "" }])
  }

  const removeRow = (index: number) => {
    setRows(prev => prev.filter((_, i) => i !== index))
  }

  const updateRow = (index: number, field: keyof Row, value: string) => {
    const updated = [...rows]
    updated[index][field] = value

    if (field === "item") {
      updated[index].mould = ""
    }

    setRows(updated)
  }

  // ✅ Validation
  const validateRows = () => {
    const seen = new Set()

    for (const row of rows) {
      if (!row.item || !row.press || !row.mould) {
        toast.error("Fill all fields")
        return false
      }

      const key = `${row.item}-${row.mould}`

      if (seen.has(key)) {
        toast.error("Duplicate mould not allowed")
        return false
      }

      seen.add(key)
    }

    return true
  }

  const handleSubmit = async () => {

    if (!shift) return toast.error("Shift is mandatory")
    if (!supervisorName) return toast.error("Scan valid supervisor")
    if (!validateRows()) return

    const payload = {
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
      <div className="p-4 rounded-xl bg-primary text-white space-y-3">

        <div className="flex justify-between">
          <h2 className="font-bold text-lg">ADD-ON WORK PLANNING</h2>
          <Badge className="bg-white text-primary">
  {format(currentTime, "dd/MM/yyyy HH:mm:ss")}
</Badge>
        </div>

        {/* Supervisor FIRST */}
        <div className="flex gap-3 items-center">

          <Input
            placeholder="SCAN SUPERVISOR ID..."
            value={supervisorId || ""}
            onChange={(e) => setSupervisorId(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleSupervisorScan()}
            className="w-[220px] h-10 bg-white border border-black text-black caret-black"
          />

          <Button onClick={handleSupervisorScan}>
            <Search />
          </Button>

          {supervisorName && (
            <Badge className="bg-green-600 text-white">
              ✓ {supervisorName}
            </Badge>
          )}

          {/* DATE */}
          <Input
            type="date"
            value={format(selectedDate, "yyyy-MM-dd")}
            onChange={(e) => {
              if (e.target.value) {
                setSelectedDate(new Date(e.target.value))
              }
            }}
            className="w-[200px] h-10 bg-white border border-black text-black caret-black"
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
            placeholder="SHIFT (A / B / C)"
            value={shift || ""}
            onChange={(e) => setShift(e.target.value)}
            className="w-[200px] h-10 bg-white border border-black text-black caret-black"
          />

          {/* TABLE */}
          <table className="w-full border border-gray-300">

            <thead className="bg-gray-200 text-xs uppercase">
              <tr>
                <th className="p-3 text-left">Item</th>
                <th className="p-3 text-left">Workstation</th>
                <th className="p-3 text-left">Mould</th>
                <th className="w-[50px]"></th>
              </tr>
            </thead>

            <tbody>
              {rows.map((row, index) => (
                <tr key={index} className="border-t">

                  <td className="p-3">
                    <Input
                      value={row.item || ""}
                      onChange={(e) =>
                        updateRow(index, "item", e.target.value)
                      }
                      className="h-10 bg-white border border-black text-black caret-black"
                    />
                  </td>

                  <td className="p-3">
                    <Input
                      value={row.press || ""}
                      onChange={(e) =>
                        updateRow(index, "press", e.target.value)
                      }
                      className="h-10 bg-white border border-black text-black caret-black"
                    />
                  </td>

                  <td className="p-3">
                    <Input
                      value={row.mould || ""}
                      onChange={(e) =>
                        updateRow(index, "mould", e.target.value)
                      }
                      className="h-10 bg-white border border-black text-black caret-black"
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

          {/* ADD BUTTON */}
          <Button
            onClick={addRow}
            className="bg-green-600 text-white"
          >
            + ADD ITEM
          </Button>

          {/* SAVE BUTTON */}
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