import { useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { FlaskConical } from "lucide-react"
import { useFrappeGetCall, useFrappePostCall } from 'frappe-react-sdk'
export function BinMovementEntry() {

  const [operator, setOperator] = useState("")
  const [binCode, setBinCode] = useState("")
  const [binData, setBinData] = useState<any>(null)

  // 🔹 Handle bin scan (dummy for now)
  const handleBinScan = (e: any) => {
    if (e.key !== "Enter") return

    if (!operator) {
      console.error("Scan operator first")
      return
    }

    if (!binCode) return

    // Dummy data (replace with API later)
    setBinData({
      bin_id: binCode,
      bin_name: "BIN-A1",
      compound: "C-1001",
      spp_batch_number: "SPP-001",
      qty: 25,
      current_location: "Shop Floor",
      bin_released: 0
    })

    setBinCode("")
  }

  // 🔹 Submit
  const handleSubmit = () => {
    if (!operator) return console.error("Operator required")
    if (!binData) return console.error("Scan bin first")

    const payload = {
      operator,
      bin_id: binData.bin_id,
      move_to: "U3-Store"
    }

    console.log("BIN MOVEMENT:", payload)
  }

  return (
    <div className="p-4 space-y-4">

      {/* HEADER */}
      <header className="p-4 rounded-xl border bg-primary text-white space-y-3">

        <div className="flex items-center gap-2">
          <FlaskConical className="h-5 w-5" />
          <span className="font-bold text-lg">Bin Movement</span>
        </div>

        <Separator className="bg-white/20" />

        {/* OPERATOR */}
        <div>
          <Label className="text-white text-sm font-bold">OPERATOR</Label>
          <Input
            placeholder="Scan employee ID..."
            value={operator}
            onChange={(e) => setOperator(e.target.value)}
            className="h-12 bg-white text-black mt-2"
          />
        </div>

      </header>

      {/* SCAN BIN */}
      <Card>
        <CardContent className="p-4">

          <Label className="text-xs font-bold">Scan Bin</Label>
          <Input
            placeholder="Scan bin code..."
            value={binCode}
            onChange={(e) => setBinCode(e.target.value)}
            onKeyDown={handleBinScan}
            className="h-12 font-bold mt-2"
          />

        </CardContent>
      </Card>

      {/* BIN DETAILS */}
      {binData && (
        <Card>
          <CardContent className="grid grid-cols-2 gap-4 p-4 text-sm">

            <div>
              <Label>Bin Name</Label>
              <div className="font-bold">{binData.bin_name}</div>
            </div>

            <div>
              <Label>Compound</Label>
              <div className="font-bold">{binData.compound}</div>
            </div>

            <div>
              <Label>SPP Batch</Label>
              <div className="font-bold">{binData.spp_batch_number}</div>
            </div>

            <div>
              <Label>Quantity</Label>
              <div className="font-bold">{binData.qty}</div>
            </div>

            <div>
              <Label>Current Location</Label>
              <div className="font-bold">{binData.current_location}</div>
            </div>

          </CardContent>
        </Card>
      )}

      {/* SUBMIT */}
      <div className="flex justify-center mt-4">
        <Button
          onClick={handleSubmit}
          className="h-16 px-12 text-xl font-black"
        >
          SAVE & SUBMIT
        </Button>
      </div>

    </div>
  )
}