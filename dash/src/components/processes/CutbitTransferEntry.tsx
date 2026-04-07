import { useState, useEffect, useRef } from 'react'
import { useFrappePostCall, useFrappeAuth } from 'frappe-react-sdk'
import { format } from 'date-fns'
import { toast } from "sonner"
import { Loader2 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import type { ProcessComponentProps } from '@/lib/processRegistry'
import { FlaskConical, Search, CheckCircle2 } from 'lucide-react'

export function CutbitTransferEntry({ processCode,onComplete }: ProcessComponentProps) {

    const postingDate = format(new Date(), 'yyyy-MM-dd')
    const { currentUser } = useFrappeAuth()

    // ── REFS (for smooth scanner flow) ──
    const empRef = useRef<HTMLInputElement>(null)
    const clipRef = useRef<HTMLInputElement>(null)
    const qtyRef = useRef<HTMLInputElement>(null)

    // ── STATE ──
    const [employeeId, setEmployeeId] = useState('')
    const [employeeName, setEmployeeName] = useState('')

    const [clipInput, setClipInput] = useState('')
    const [clipData, setClipData] = useState<any>(null)
    const [renderFlag, setRenderFlag] = useState(false)

    const [cutbitQty, setCutbitQty] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)
    useEffect(() => {
  console.log("CLIP DATA CHANGED:", clipData)
}, [clipData])

    // ── API ──
    const { call: validateOperator } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_operator_role'
    )

    const { call: validateClip } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_cutbit_clip'
    )

    const { call: validateQty } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_cutbit_qty'
    )

    const { call: initializeSubmission } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.initialize_submission'
    )

    const { call: executeSubmissionStep } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.execute_submission_step'
    )

    // ── AUTO SCAN (DEBOUNCED) ──

    

    // ── EMPLOYEE SCAN ──
    const handleEmployeeScan = async () => {

        if (!employeeId.trim()) return

        try {
            const res = await validateOperator({
                employee_id: employeeId,
                required_role: "Blanker"
            })

            const result = res?.message

            if (result?.status === "Success") {
              console.log("API RESULT:", result)
              console.log("CLIP OBJECT:", result.clip)
                setEmployeeName(result.employee_name)

                // 👉 Move focus to clip
                setTimeout(() => clipRef.current?.focus(), 100)

            } else {
                toast.error(result?.message || "Invalid operator")
                setEmployeeName('')
            }

        } catch (e: any) {
            toast.error(e.message || "Error validating operator")
        }
    }

    // ── CLIP SCAN ──
    const handleClipScan = async () => {
        if (!employeeName) {
  return toast.error("Scan employee first")
}
        if (!clipInput.trim()) return

        const scanned = clipInput.trim()

        try {
            const res = await validateClip({
                clip_barcode: scanned
            })

            const result = res?.message
            console.log("RESULT:", result)
            if (result?.status === "Success") {

                setClipData({
                    ...result.clip,
                    clip_barcode: scanned
                })
                // 🔥 force render
                setRenderFlag(prev => !prev)
                //console.log("SETTING CLIP DATA")
                //setClipInput('')
                setTimeout(() => qtyRef.current?.focus(), 100)

            } else {
                toast.error(result?.message || "Invalid clip")
            }

        } catch (e: any) {
            toast.error(e.message || "Error validating clip")
        }
    }
    const handleQtyEnter = async (e: React.KeyboardEvent) => {
  if (e.key !== "Enter") return

  if (!clipData) return toast.error("Scan clip first")

  const entered = parseFloat(cutbitQty)
  const available = parseFloat(clipData.qty)

  // ✅ BLOCK HERE FIRST (IMPORTANT)
  if (!entered || entered <= 0) {
    return toast.error("Enter valid qty")
  }

  if (entered > available) {
    return toast.error(`Qty cannot exceed ${available}`)
  }

  // ✅ THEN backend validation
  const res = await validateQty({
    clip_barcode: clipData.clip_barcode,
    qty: cutbitQty
  })

  const result = res?.message

  if (result?.status === "Failed") {
    return toast.error(result.message)
  }

  handleSubmit()
}
    // ── PAYLOAD ──
    const buildPayload = () => ({
        reference_id: Date.now().toString(),

        metadata: {
            process_type: "CUTBIT_TRANSFER",
            process_code: processCode,
            entry_role: "Blanker"
        },

        config: {
            source_warehouse: clipData.warehouse,
            operation: "Cutbit Transfer"
        },

        item_code: clipData.item_code,
        batch_no: clipData.batch_no,
        transfer_qty: parseFloat(cutbitQty),

        from_warehouse: "Sheeting Warehouse - SPP INDIA",
        to_warehouse: "Cutbit Warehouse - SPP INDIA",

        operator_id: employeeId,
        operator_name: employeeName,

        run_as: currentUser,

        stock_entry_data: {
            posting_date: postingDate,
            stock_entry_type: "Material Transfer",
            items: [
                {
                    item_code: clipData.item_code,
                    qty: parseFloat(cutbitQty),
                    batch_no: clipData.batch_no,
                    s_warehouse: "Sheeting Warehouse - SPP INDIA",
                    t_warehouse: "Cutbit Warehouse - SPP INDIA"
                }
            ]
        }
    })

    // ── SUBMIT ──
    const handleSubmit = async () => {

        if (!employeeName)
            return toast.error("Scan Blanker")

        if (!clipData)
            return toast.error("Scan clip")

        if (!cutbitQty || parseFloat(cutbitQty) <= 0)
            return toast.error("Enter valid qty")

        const qtyRes = await validateQty({
            clip_barcode: clipData.clip_barcode,
            qty: cutbitQty
        })

        if (qtyRes?.message?.status === "Failed") {
            return toast.error(qtyRes.message.message)
        }
        const entered = parseFloat(cutbitQty)
const available = parseFloat(clipData.qty)

if (entered > available) {
  return toast.error(`Qty cannot exceed ${available}`)
}

        const payload = buildPayload()

        setIsSubmitting(true)

        try {
            const init = await initializeSubmission({ payload })
            const { target_logs } = init.message

            await Promise.all(
                target_logs.map((log:any) =>
                    executeSubmissionStep({
                        log_name: log.log_name,
                        target_info: log
                    })
                )
            )

            toast.success("Cutbit Transfer Done")
            onComplete?.(payload)

        } catch {
            toast.error("Submission Failed")
        } finally {
            setIsSubmitting(false)
        }

        
    }

    // ── UI ──
    return (
      
      
    <div className="h-full flex flex-col p-4 gap-4 bg-background">
      {/*<div key={renderFlag ? "A" : "B"} className="h-full flex flex-col p-4 gap-4 bg-background">
       Header */}
      
      <div className="relative z-10 p-6 rounded-2xl border-2 border-primary/20 bg-gradient-to-br from-primary to-primary/90 shadow-xl text-white">
        <div className="flex justify-between items-start">
          <div>
            <div className="flex items-center gap-3">
              <FlaskConical className="w-8 h-8" />
              <div>
                <h1 className="font-black text-2xl uppercase tracking-tight">CUTBIT TRANSFER</h1>
                <p className="text-white/70 text-sm font-medium">BLANKING STATION</p>
              </div>
            </div>
          </div>

          <div className="text-right">
            <p className="text-xs text-white/60 uppercase tracking-widest">Posting Date</p>
            <div className="mt-1 bg-white/10 backdrop-blur-sm px-5 py-2 rounded-xl font-mono font-bold text-lg">
              {postingDate}
            </div>
          </div>
        </div>
      </div>

      {/* Form Fields */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Blanker */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Blanker (Operator)
          </Label>
          <div className="flex gap-2">
            <Input
              ref={empRef}
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleEmployeeScan()}
              placeholder="Scan Employee ID"
              className="h-14 text-lg font-semibold"
              autoFocus
            />
            <Button onClick={handleEmployeeScan} variant="secondary" size="icon" className="h-14 w-14">
              {employeeName ? <CheckCircle2 className="w-5 h-5" /> : <Search className="w-5 h-5" />}
            </Button>
          </div>
          {employeeName && (
            <p className="text-sm text-emerald-600 font-medium pl-1">✓ {employeeName}</p>
          )}
        </div>

        {/* Clip Barcode */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Clip Barcode
          </Label>
          <Input
            ref={clipRef}
            value={clipInput}
            onChange={(e) => setClipInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleClipScan()}
            placeholder="Scan Clip Barcode"
            className="h-14 text-lg font-semibold"
            disabled={false}
          />
          
        </div>
     

        {/* Quantity */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Cutbit Quantity
          </Label>
          <Input
            ref={qtyRef}
            type="number"
            value={cutbitQty}
            onChange={(e) => {
  const value = e.target.value
  setCutbitQty(value)

  if (!clipData) return

  const entered = parseFloat(value)
  const available = parseFloat(clipData.qty)

  if (entered > available) {
    toast.error(`Qty cannot exceed ${available}`)
  }
}}
            //onKeyDown={handleKeyDown}
            onKeyDown={handleQtyEnter}
            placeholder="0.00"
            className="h-14 text-2xl font-black text-center"
            disabled={!clipData}
          />
        </div>
      </div>
      {clipData && (
  <div className="bg-white border rounded-xl p-4 shadow-md grid grid-cols-2 gap-4 mt-4">

    <div>
      <p className="text-xs text-muted-foreground">Item Code</p>
      <p className="font-bold">{clipData.item_code}</p>
    </div>

    <div>
      <p className="text-xs text-muted-foreground">Clip Name</p>
      <p className="font-bold">{clipData.clip_name}</p>
    </div>

    <div>
      <p className="text-xs text-muted-foreground">Batch No</p>
      <p className="font-bold">{clipData.batch_no}</p>
    </div>

    <div>
      <p className="text-xs text-muted-foreground">SPP Batch</p>
      <p className="font-bold">{clipData.spp_batch_no}</p>
    </div>

    <div>
      <p className="text-xs text-muted-foreground">Available Qty</p>
      <p className="font-bold">{clipData.qty}</p>
    </div>

  </div>
)}

      {/* Status / Submit Area */}
      <div className="flex-1 flex flex-col items-center justify-start gap-6">

  {!clipData ? (
    <div className="text-center py-20">
      ...
    </div>
  ) : (
    <>

      {/* 🔥 BUTTON */}
      <Button
        onClick={handleSubmit}
        className="h-16 px-12 text-xl font-black"
      >
        CONFIRM CUTBIT TRANSFER
      </Button>
    </>
  )}

</div>
    </div>
    
  );
}
