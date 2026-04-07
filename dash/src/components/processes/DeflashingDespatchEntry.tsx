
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

  // ─── STATE ───────────────────────────────────────────
  const [operatorId, setOperatorId] = useState("")
  const [operatorName, setOperatorName] = useState("")
  const [postingDate, setPostingDate] = useState(new Date())

  const [currentTime, setCurrentTime] = useState(new Date())

  const [lotNumber, setLotNumber] = useState("")
  const [vendor, setVendor] = useState("")

  const [lotData, setLotData] = useState<any>(null)
  const [vendorData, setVendorData] = useState<any>(null)

  // ─── AUTO TIME UPDATE ────────────────────────────────
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date())
    }, 1000)

    return () => clearInterval(timer)
  }, [])

  // ─── API CALLS ───────────────────────────────────────
  const { call: validateOperator } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.validate_operator_role"
  )

  const { call: validateLot } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.validate_lot_number"
  )

  const { call: validateVendor } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.validate_vendor"
  )

  // ─── HANDLERS ────────────────────────────────────────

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
      toast.error(result.message)
      setOperatorName("")
    }
  }

  const handleLotScan = async () => {
    if (!lotNumber) return

    const res = await validateLot({ lot_number: lotNumber })
    const result = res?.message || res

    if (result.status === "Success") {
      setLotData(result.data)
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
      setVendorData(result.data)
      setVendor("")
    } else {
      toast.error(result.message)
    }
  }

  // ─── UI ──────────────────────────────────────────────
  return (
    <div className="p-4 space-y-4">

      {/* HEADER */}
      <div className="bg-blue-700 p-4 rounded-xl text-white">

        <div className="flex justify-between items-center">
          <div>
            <h2 className="font-bold text-lg">DEFLASH DESPATCH ENTRY</h2>
          </div>

          <Badge className="bg-white text-black font-bold">
            {format(currentTime, "dd/MM/yyyy HH:mm:ss")}
          </Badge>
        </div>

        {/* INPUT ROW */}
        <div className="flex gap-3 mt-4 items-end">

          {/* Operator */}
          <div>
            <Label className="text-white text-xs">OPERATOR</Label>
            <div className="flex gap-2">
              <Input
                value={operatorId}
                onChange={(e) => setOperatorId(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleOperatorScan()}
                className="w-[180px] bg-white text-black border border-black"
              />
              <Button onClick={handleOperatorScan}>
                <Search size={16} />
              </Button>
            </div>
          </div>

          {/* Date */}
          <div>
            <Label className="text-white text-xs">DATE</Label>
            <Input
              type="date"
              value={format(postingDate, "yyyy-MM-dd")}
              onChange={(e) => setPostingDate(new Date(e.target.value))}
              className="w-[140px] bg-white text-black border border-black"
            />
          </div>

        </div>

        {operatorName && (
          <div className="mt-2 text-green-300 text-sm font-bold">
            ✓ {operatorName}
          </div>
        )}
      </div>

      {/* BODY */}
      <div className="border p-4 rounded-xl space-y-4">

        {/* LOT SCAN */}
        <div>
          <Label>Scan Lot Number</Label>
          <Input
            value={lotNumber}
            onChange={(e) => setLotNumber(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleLotScan()}
            className="w-[300px] bg-white border border-black"
          />
        </div>

        {/* VENDOR */}
        <div>
          <Label>Scan Vendor</Label>
          <Input
            value={vendor}
            onChange={(e) => setVendor(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleVendorScan()}
            className="w-[300px] bg-white border border-black"
          />
        </div>

        {/* SAVE BUTTON */}
        <div className="flex justify-center">
          <Button className="bg-green-600 px-8 py-2 text-white font-bold">
            SAVE
          </Button>
        </div>

      </div>
    </div>
  )
}