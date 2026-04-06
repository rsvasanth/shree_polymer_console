import { useState, useEffect } from "react"
import { useFrappePostCall, useFrappeAuth } from "frappe-react-sdk"
import { format } from "date-fns"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"

import { Search } from "lucide-react"
import { toast } from "sonner"
import type { ProcessComponentProps } from "@/lib/processRegistry"

export function BlankBinIssueEntry({ processCode }: ProcessComponentProps) {

  const { currentUser } = useFrappeAuth()

  // 🔹 Live Time
  const [currentTime, setCurrentTime] = useState(new Date())

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date())
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  // 🔹 Operator
  const [operatorId, setOperatorId] = useState("")
  const [operatorName, setOperatorName] = useState("")

  // 🔹 Date selection
  const [selectedDate, setSelectedDate] = useState(new Date())

  // 🔹 Job Card
  const [jobInput, setJobInput] = useState("")
  const [jobData, setJobData] = useState<any>(null)

  // 🔹 Bin
  const [binInput, setBinInput] = useState("")
  const [binData, setBinData] = useState<any>(null)

  // 🔹 Actual Qty
  const [actualQty, setActualQty] = useState("")

  // 🔹 API
  const { call: validateOperator } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.validate_operator_role"
  )

  const { call: validateJob } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.validate_job_card"
  )

  const { call: validateBin } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.validate_bin"
  )

  const { call: initializeSubmission } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.initialize_submission"
  )

  const { call: executeSubmissionStep } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.execute_submission_step"
  )

  // ✅ Operator Scan (same as sheeting)
  const handleOperatorScan = async () => {
    if (!operatorId) return

    const res = await validateOperator({
      employee_id: operatorId,
      required_role: "Press Operator"
    })

    const result = res?.message || res

    if (result?.status === "Success") {
      setOperatorName(result.employee_name)
    } else {
      setOperatorName("")
      toast.error("Invalid Operator")
    }
  }

  // ✅ Job Scan
  const handleJobScan = async () => {
    if (!jobInput) return

    const res = await validateJob({ job_card: jobInput })
    const result = res?.message || res

    if (result?.status === "Success") {
      setJobData(result.data)
    } else {
      toast.error(result.message)
    }
  }

  // ✅ Bin Scan
  const handleBinScan = async () => {
    if (!binInput || !jobData) {
      toast.error("Scan job card first")
      return
    }

    const res = await validateBin({
      bin: binInput,
      item: jobData.production_item
    })

    const result = res?.message || res

    if (result?.status === "Success") {
      setBinData(result.data)
    } else {
      toast.error(result.message)
    }
  }

  // ✅ Submit
  const handleSubmit = async () => {

    if (!operatorName) return toast.error("Scan operator")
    if (!jobData) return toast.error("Scan job card")
    if (!binData) return toast.error("Scan bin")
    if (!actualQty) return toast.error("Enter actual qty")

    const payload = {
      reference_id: Date.now().toString(),
      metadata: {
        process_type: "BLANK_BIN_ISSUE",
        process_code: processCode
      },
      context_data: {
        operator_id: operatorId,
        operator_name: operatorName,
        date: format(selectedDate, "yyyy-MM-dd"),
        job_card: jobData.job_card,
        item: jobData.production_item,
        press: jobData.press,
        mould: jobData.mould,
        batch: jobData.spp_batch_number,
        bin: binData.bin,
        compound: binData.compound,
        actual_qty: actualQty
      },
      run_as: currentUser
    }

    const init = await initializeSubmission({ payload })
    const initRes = init?.message || init

    await Promise.all(
      initRes.target_logs.map((log: any) =>
        executeSubmissionStep({
          log_name: log.log_name,
          target_info: log
        })
      )
    )

    toast.success("Saved successfully")
  }

  return (
    <div className="p-4 space-y-4">

      {/* HEADER */}
      <div className="p-4 bg-primary text-white rounded-xl space-y-3">

        <div className="flex justify-between">
          <h2 className="font-bold text-lg">BLANK BIN ISSUE</h2>
          <Badge className="bg-white text-primary">
            {format(currentTime, "dd/MM/yyyy HH:mm:ss")}
          </Badge>
        </div>

        <div className="flex gap-3 items-center">

          {/* Operator */}
          <Input
            placeholder="SCAN OPERATOR ID..."
            value={operatorId}
            onChange={(e) => setOperatorId(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleOperatorScan()}
            className="w-[220px] bg-white text-black border border-black"
          />

          <Button onClick={handleOperatorScan}>
            <Search />
          </Button>

          {operatorName && (
            <Badge className="bg-green-600 text-white">
              ✓ {operatorName}
            </Badge>
          )}

          {/* Date Picker */}
          <Input
            type="datetime-local"
            value={format(selectedDate, "dd-MM-yyyy")}
            onChange={(e) => setSelectedDate(new Date(e.target.value))}
            className="w-[150px] h-9 text-sm px-2 bg-white text-black border border-black"
          />

        </div>
      </div>

      {/* BODY */}
      <Card>
        <CardHeader>
          <CardTitle>Scan Details</CardTitle>
        </CardHeader>

        <CardContent className="grid grid-cols-2 gap-4">

          {/* LEFT */}
          <div className="space-y-3">

            <Input
              placeholder="Scan Job Card"
              value={jobInput}
              onChange={(e) => setJobInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleJobScan()}
              className="bg-white border border-black text-black"
            />

            <Input
              placeholder="Scan Bin"
              value={binInput}
              onChange={(e) => setBinInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleBinScan()}
              className="bg-white border border-black text-black"
            />

            

          </div>

          {/* RIGHT (AUTO FILL) */}
          <div className="space-y-2 text-sm">

            {jobData && (
              <>
                <p><b>Job Card:</b> {jobData.job_card}</p>
                <p><b>Item:</b> {jobData.production_item}</p>
                <p><b>Qty:</b> {jobData.qty_to_manufacture}</p>
                <p><b>Press:</b> {jobData.press}</p>
                <p><b>Mould:</b> {jobData.mould}</p>
                <p><b>Batch:</b> {jobData.spp_batch_number}</p>
              </>
            )}

            {binData && (
              <>
                <p><b>Bin:</b> {binData.bin}</p>
                <p><b>Name:</b> {binData.bin_name}</p>
                <p><b>Weight:</b> {binData.bin_weight}</p>
                <p><b>Compound:</b> {binData.compound}</p>
                <p><b>Qty:</b> {binData.qty}</p>
              </>
            )}

          </div>

        </CardContent>

        <div className="flex justify-center p-4">
          <Button
            onClick={handleSubmit}
            className="bg-green-600 text-white px-16 py-3 text-lg"
          >
            SAVE
          </Button>
        </div>
      </Card>

    </div>
  )
}