import { useState, useEffect } from "react"
import { useFrappePostCall } from "frappe-react-sdk"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Search, CheckCircle2, User, Calendar } from "lucide-react"
import { format } from "date-fns"
import { toast } from "sonner"

export default function DeflashDespatchEntry() {

  // ─── STATE ─────────────────────────────────────────
  const [operatorId, setOperatorId] = useState("")
  const [operatorName, setOperatorName] = useState("")
  const [postingDate, setPostingDate] = useState(new Date())
  const [currentTime, setCurrentTime] = useState(new Date())

  const [lotNumber, setLotNumber] = useState("")
  const [vendor, setVendor] = useState("")

  // ─── AUTO TIME ─────────────────────────────────────
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date())
    }, 1000)
    return () => clearInterval(timer)
  }, [])

  // ─── API ───────────────────────────────────────────
  const { call: validateOperator } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.validate_operator_role"
  )

  const { call: validateLot } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.validate_lot_number"
  )

  const { call: validateVendor } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.validate_vendor"
  )

  // ─── HANDLERS ──────────────────────────────────────
  const handleOperatorScan = async () => {
    if (!operatorId.trim()) return

    const res = await validateOperator({
      employee_id: operatorId,
      required_role: "Press Operator"
    })

    const result = res?.message || res

    if (result?.status === "Success") {
      setOperatorName(result.employee_name)
    } else {
      toast.error(result.message)
      setOperatorName("")
    }
  }

  const handleLotScan = async () => {
    if (!lotNumber) return

    const res = await validateLot({ lot_number: lotNumber })
    const result = res?.message || res

    if (result.status === "Success") {
      setLotNumber("")
    } else {
      toast.error(result.message)
    }
  }

  const handleVendorScan = async () => {
    if (!vendor) return

    const res = await validateVendor({ vendor })
    const result = res?.message || res

    if (result.status === "Success") {
      setVendor("")
    } else {
      toast.error(result.message)
    }
  }

  // ─── UI ────────────────────────────────────────────
  return (
    <div className="p-4 space-y-4 bg-background">

      {/* 🔷 HEADER (SAME AS SHEETING) */}
      <header className="p-4 rounded-xl border-2 bg-primary shadow-xl space-y-3">

        {/* Title + Time */}
        <div className="flex justify-between items-center">
          <div>
            <h2 className="text-lg font-black text-white uppercase">
              Deflash Despatch Entry
            </h2>
            <p className="text-xs text-white/60 uppercase">
              PRESS OPERATOR ENTRY
            </p>
          </div>

          <Badge className="bg-white text-black font-bold px-3 py-1">
            {format(currentTime, "dd/MM/yyyy HH:mm:ss")}
          </Badge>
        </div>

        {/* Divider */}
        <div className="border-t border-white/20" />

        {/* Operator + Date */}
        <div className="flex gap-4 items-end">

          {/* Operator */}
          <div>
            <Label className="text-white text-xs font-bold">
              OPERATOR
            </Label>

            <div className="flex gap-2">
              <Input
                value={operatorId}
                onChange={(e) => setOperatorId(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleOperatorScan()}
                placeholder="SCAN ID"
                className="w-[180px] h-10 bg-white text-black border-2 border-primary/40"
              />

              <Button
                onClick={handleOperatorScan}
                className="h-10 bg-white/20 text-white"
              >
                {operatorName ? <CheckCircle2 size={16} /> : <Search size={16} />}
              </Button>
            </div>
          </div>

          {/* Date */}
          <div>
            <Label className="text-white text-xs font-bold">
              DATE
            </Label>

            <Input
              type="date"
              value={format(postingDate, "yyyy-MM-dd")}
              onChange={(e) => setPostingDate(new Date(e.target.value))}
              className="w-[140px] h-10 bg-white text-black border-2 border-primary/40"
            />
          </div>

        </div>

        {/* Operator Name */}
        {operatorName && (
          <div className="text-green-400 font-bold text-sm mt-1">
            ✓ {operatorName}
          </div>
        )}
      </header>

      {/* 🔷 BODY */}
      <div className="border rounded-xl p-6 space-y-6">

        {/* LOT */}
        <div className="space-y-1">
          <Label className="text-xs font-bold uppercase">
            Scan Lot Number
          </Label>
          <Input
            value={lotNumber}
            onChange={(e) => setLotNumber(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleLotScan()}
            className="w-[280px] h-10 bg-white text-black border border-black"
          />
        </div>

        {/* VENDOR */}
        <div className="space-y-1">
          <Label className="text-xs font-bold uppercase">
            Scan Vendor
          </Label>
          <Input
            value={vendor}
            onChange={(e) => setVendor(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleVendorScan()}
            className="w-[280px] h-10 bg-white text-black border border-black"
          />
        </div>

        {/* SAVE */}
        <div className="flex justify-center pt-4">
          <Button className="bg-green-600 px-10 py-2 text-white font-bold text-md">
            SAVE
          </Button>
        </div>

      </div>
    </div>
  )
}