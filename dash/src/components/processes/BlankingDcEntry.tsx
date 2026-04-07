import { useState, useRef, useEffect } from "react"
import { useFrappePostCall, useFrappeAuth } from "frappe-react-sdk"
import { format } from "date-fns"
import { toast } from "sonner"

import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import type { ProcessComponentProps } from '@/lib/processRegistry'
import { FlaskConical, Search, CheckCircle2 } from "lucide-react"
import type { ProcessComponentProps } from '@/lib/processRegistry'

<<<<<<< HEAD
export function BlankingDcEntry({ processCode }: ProcessComponentProps) {
=======
export function BlankingDcEntry({ processCode, onComplete }: ProcessComponentProps){
>>>>>>> feature/blank-bin-inward-entry-ui
  const postingDate = format(new Date(), "yyyy-MM-dd")
  const { currentUser } = useFrappeAuth()

  // ── REFS ──
  const empRef = useRef<HTMLInputElement>(null)
  const itemRef = useRef<HTMLInputElement>(null)
  const clipRef = useRef<HTMLInputElement>(null)
  const binRef = useRef<HTMLInputElement>(null)
  const weightRef = useRef<HTMLInputElement>(null)
  // ── STATE ──
  const [employeeId, setEmployeeId] = useState("")
  const [employeeName, setEmployeeName] = useState("")

  const [item, setItem] = useState("")
  const [itemData, setItemData] = useState(null)
  const [mouldRef, setMouldRef] = useState("")

  const [clipInput, setClipInput] = useState("")
  const [clips, setClips] = useState<any[]>([])

  const [binInput, setBinInput] = useState("")
  const [bins, setBins] = useState<any[]>([])

  const [grossWeight, setGrossWeight] = useState("")
  const [netWeight, setNetWeight] = useState(0)

  const [autoRelease, setAutoRelease] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // ── API ──
  const { call: validateOperator } = useFrappePostCall(
    "shree_polymer_console.api.validate_operator_role"
  )

  const { call: validateClip } = useFrappePostCall(
    "shree_polymer_console.api.validate_clip"
  )

  const { call: validateBin } = useFrappePostCall(
    "shree_polymer_console.api.validate_bin"
  )

  const { call: validateItem } = useFrappePostCall(
    "shree_polymer_console.api.validate_item"
  )

  const { call: createEntry } = useFrappePostCall(
    "shree_polymer_console.api.create_blanking_entry"
  )
  const { call: validateMould } = useFrappePostCall(
  "shree_polymer_console.api.validate_mould"
)
  // ── EMPLOYEE ──
  const handleEmployeeScan = async () => {
    if (!employeeId) return

    const res = await validateOperator({
      employee_id: employeeId,
      required_role: "Blanker"
    })

    const result = res?.message

    if (result?.status === "Success") {
      setEmployeeName(result.employee_name)
      setTimeout(() => itemRef.current?.focus(), 100)
    } else {
      toast.error("Invalid Employee")
      setEmployeeName("")
    }
  }

  // ── ITEM ──
  const handleItemEnter = async () => {
  if (!item) return

  try {
    const res = await validateItem({ item_code: item })
    const result = res?.message

    if (result?.status !== "Success") {
      toast.error("Invalid Item")
      setItem("")
      return
    }

    setItemData(result.item)

    // ✅ RESET EVERYTHING
    setClips([])
    setBins([])
    setGrossWeight("")
    setNetWeight(0)

    setTimeout(() => clipRef.current?.focus(), 100)

  } catch {
    toast.error("Server error")
  }
}

  // ── CLIP ──
 const handleClipScan = async () => {
  if (!item) return toast.error("Enter item first")
  if (!clipInput) return

  try {
    const res = await validateClip({ clip_barcode: clipInput })
    const result = res?.message

    if (result?.status === "Success") {

      // ✅ duplicate check
      if (clips.some(c => c.sheeting_clip === result.clip.sheeting_clip)) {
        return toast.error("Clip already scanned")
      }

      // ✅ item validation
      if (result.clip.item_code !== item) {
        return toast.error("Clip not mapped to item")
      }

      setClips(prev => [...prev, result.clip])
      setClipInput("")

      setTimeout(() => clipRef.current?.focus(), 50)

    } else {
      toast.error(result?.message || "Invalid Clip")
    }

  } catch {
    toast.error("Server error")
  }
}

  // ── BIN ──
  const handleBinScan = async () => {
  if (clips.length === 0) return toast.error("Scan clip first")
  if (!binInput) return

  try {
    const res = await validateBin({ bin_code: binInput })
    const result = res?.message

    if (result?.status === "Success") {

      // ✅ duplicate check
      if (bins.some(b => b.blanking_bin === result.bin.blanking_bin)) {
        return toast.error("Bin already scanned")
      }

      // ✅ release check
      if (!result.bin.is_released) {
        return toast.error("Bin is not released")
      }

      setBins(prev => [...prev, result.bin])
      setBinInput("")

      setTimeout(() => weightRef.current?.focus(), 50)

    } else {
      toast.error("Invalid Bin")
    }

  } catch {
    toast.error("Server error")
  }
}
const handleMouldCheck = async () => {
  if (!mouldRef) return

  const res = await validateMould({ mould_ref: mouldRef })

  if (res?.message?.status !== "Success") {
    toast.error("Invalid Mould Ref")
    setMouldRef("")
  }
}
  // ── WEIGHT CALC ──
  useEffect(() => {
    const totalBinWeight = bins.reduce((sum, b) => sum + (b.bin_weight || 0), 0)
    const gross = parseFloat(grossWeight || "0")

    setNetWeight(gross - totalBinWeight)
  }, [grossWeight, bins])

  // ── SUBMIT ──
  const handleSubmit = async () => {
  if (!employeeName) return toast.error("Scan Employee")
  if (!item) return toast.error("Enter Item")
  if (clips.length === 0) return toast.error("Scan Clips")
  if (bins.length === 0) return toast.error("Scan Bins")
  if (!grossWeight) return toast.error("Enter Gross Weight")

  try {
    // ✅ optional mould validation
    if (mouldRef) {
      const res = await validateMould({ mould_ref: mouldRef })
      if (res?.message?.status !== "Success") {
        return toast.error("Invalid Mould Ref")
      }
    }

    const gross = parseFloat(grossWeight || "0")

    const totalBinWeight = bins.reduce(
      (sum, b) => sum + (b.bin_weight || 0),
      0
    )

    const totalClipQty = clips.reduce(
      (sum, c) => sum + (c.available_quantity || 0),
      0
    )

    const net = gross - totalBinWeight

    if (gross <= totalBinWeight) {
      return toast.error("Gross must be greater than bin weight")
    }

    if (net > totalClipQty) {
      return toast.error("Net exceeds clip quantity")
    }

    if (net < 0) {
      return toast.error("Invalid weight calculation")
    }

    const payload = {
      employee: employeeId,
      mat: item,
      mould_ref: mouldRef,
      gross_weight: gross,
      net_weight: net,
      is_retired: autoRelease ? 1 : 0,
      posting_date: postingDate,
      run_as: currentUser,

      clips: clips.map(c => ({
        sheeting_clip: c.sheeting_clip,
        qty: c.available_quantity,
        spp_batch_number: c.spp_batch_number
      })),

      bins: bins.map(b => ({
        blanking_bin: b.blanking_bin,
        bin_weight: b.bin_weight
      }))
    }

    setIsSubmitting(true)

    await createEntry({ payload })

    toast.success("Blanking DC Saved")

    // ✅ RESET FORM
    setEmployeeId("")
    setEmployeeName("")
    setItem("")
    setItemData(null)
    setMouldRef("")
    setClips([])
    setBins([])
    setGrossWeight("")
    setNetWeight(0)

    onComplete?.()

  } catch {
    toast.error("Submission Failed")
  } finally {
    setIsSubmitting(false)
  }
}
  // ── UI ──
  return (
    <div className="h-full flex flex-col p-4 gap-4 bg-background">

      {/* HEADER */}
      <div className="relative z-10 p-6 rounded-2xl border-2 border-primary/20 bg-gradient-to-br from-primary to-primary/90 shadow-xl text-white">
        <div className="flex justify-between">
          <div className="flex items-center gap-3">
            <FlaskConical className="w-8 h-8" />
            <div>
              <h1 className="font-black text-2xl uppercase">BLANKING DC ENTRY</h1>
              <p className="text-white/70 text-sm">BLANKING STATION</p>
            </div>
          </div>

          <div className="text-right">
            <p className="text-xs uppercase text-white/60">Posting Date</p>
            <div className="mt-1 bg-white/10 px-5 py-2 rounded-xl font-mono font-bold text-lg">
              {postingDate}
            </div>
          </div>
        </div>
      </div>

      {/* FORM */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

        {/* EMPLOYEE */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold uppercase">Blanker</Label>
          <div className="flex gap-2">
            <Input
              ref={empRef}
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleEmployeeScan()}
              className="h-14 text-lg font-semibold"
            />
            <Button onClick={handleEmployeeScan} size="icon" className="h-14 w-14">
              {employeeName ? <CheckCircle2 /> : <Search />}
            </Button>
          </div>
          {employeeName && <p className="text-emerald-600">✓ {employeeName}</p>}
        </div>

        {/* ITEM */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold uppercase">Item</Label>
          <Input
            ref={itemRef}
            value={item}
            onChange={(e) => setItem(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleItemEnter()}
            className="h-14 text-lg font-semibold"
          />
        </div>

        {/* MOULD */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold uppercase">Mould Ref</Label>
          <Input
  value={mouldRef}
  onChange={(e) => setMouldRef(e.target.value)}
  onKeyDown={(e) => e.key === "Enter" && handleMouldCheck()}
  className="h-14 text-lg font-semibold"
/>
        </div>

        {/* CLIP */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold uppercase">Scan Clip</Label>
          <Input
            ref={clipRef}
            value={clipInput}
            onChange={(e) => setClipInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleClipScan()}
            className="h-14 text-lg font-semibold"
          />
        </div>

        {/* BIN */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold uppercase">Scan Bin</Label>
          <Input
            ref={binRef}
            value={binInput}
            onChange={(e) => setBinInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleBinScan()}
            className="h-14 text-lg font-semibold"
          />
        </div>

        {/* WEIGHT */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold uppercase">Gross Weight</Label>
          <Input
            ref={weightRef}
            type="number"
            value={grossWeight}
            onChange={(e) => setGrossWeight(e.target.value)}
            className="h-14 text-2xl font-black text-center"
          />
          <p className="text-sm text-muted-foreground">Net: {netWeight}</p>
        </div>
      </div>

      {/* CLIP LIST */}
      {clips.length > 0 && (
        <div className="bg-white border rounded-xl p-4 shadow-md">
          {clips.map((c, i) => (
            <div key={i} className="flex justify-between font-semibold">
              <span>{c.sheeting_clip}</span>
              <span>{c.available_quantity}</span>
            </div>
          ))}
        </div>
      )}

      {/* BIN LIST */}
      {bins.length > 0 && (
        <div className="bg-white border rounded-xl p-4 shadow-md">
          {bins.map((b, i) => (
            <div key={i} className="flex justify-between font-semibold">
              <span>{b.blanking_bin}</span>
              <span>{b.bin_weight}</span>
            </div>
          ))}
        </div>
      )}

      {/* SUBMIT */}
      <div className="flex justify-center mt-4">
        <Button
          onClick={handleSubmit}
          className="h-16 px-12 text-xl font-black"
          disabled={isSubmitting}
        >
          SAVE & SUBMIT
        </Button>
      </div>
    </div>
  )
}