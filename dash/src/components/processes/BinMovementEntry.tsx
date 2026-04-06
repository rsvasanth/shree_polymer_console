import { useState,useEffect } from "react"
import { format } from "date-fns"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { FlaskConical } from "lucide-react"
import { useFrappePostCall } from "frappe-react-sdk"
import { toast } from "sonner"

export function BinMovementEntry() {
  const [dateTime, setDateTime] = useState(
  format(new Date(), "dd/MM/yyyy HH:mm")
)
  const [operator, setOperator] = useState("")
  const [binCode, setBinCode] = useState("")
  const [binData, setBinData] = useState<any>(null)

  // 🔥 API: GET BIN DETAILS
  const { call: validateOperator } = useFrappePostCall(
        'shree_polymer_console.shree_polymer_console.api.validate_operator_role'
    )
  const { call: getBin } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.get_bin_details"
  )

  // 🔥 API: MOVE BIN
  const { call: moveBin } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.move_bin"
  )

  // 🔹 SCAN BIN
  const handleBinScan = async (e: any) => {
    if (e.key !== "Enter") return

    if (!operator) {
      toast.error("Scan operator first")
      return
    }

    if (!binCode) return

    try {
      const res = await getBin({ bin_code: binCode })
      const result = res?.message

      if (result?.status !== "Success") {
        toast.error(result?.message || "Invalid bin")
        return
      }

      const data = result.data

      // 🔴 VALIDATION
      if (data.bin_released) {
        toast.error("Bin already released")
        return
      }

      setBinData(data)
      setBinCode("")

    } catch (err) {
      toast.error("Failed to fetch bin")
    }
  }

  // 🔹 SUBMIT
  const handleSubmit = async () => {

    if (!operator) return toast.error("Operator required")
    if (!binData) return toast.error("Scan bin first")

    try {
      const res = await moveBin({
        operator,
        bin_id: binData.bin_id,
        move_to: "U3-Store"
      })

      const result = res?.message

      if (result?.status === "Success") {
        toast.success("Bin moved successfully ✅")
        setBinData(null)
      } else {
        toast.error(result?.message || "Move failed")
      }

    } catch (err) {
      toast.error("Submission failed")
    }
  }

  return (
    <div className="p-4 space-y-4">

      {/* HEADER */}
      <header className="p-4 rounded-xl bg-primary text-white space-y-3">

        <div className="flex justify-between items-center">
    
    <div className="flex items-center gap-2">
      <FlaskConical className="h-5 w-5" />
      <span className="font-bold text-lg">Bin Movement</span>
    </div>

    {/* ✅ DATE TIME */}
    <div className="text-sm font-semibold">
      {dateTime}
    </div>

  </div>

        <Separator className="bg-white/20" />

        {/* OPERATOR */}
        <div>
          <Label className="text-white font-bold">OPERATOR</Label>
          <Input
            placeholder="Scan employee ID..."
            value={operator}
            onChange={(e) => setOperator(e.target.value)}
            className="h-10 w-[350px] bg-white text-black mt-2 border border-black"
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
            className="h-10 w-[350px] bg-white text-black mt-2 border border-black"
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
          className="h-14 px-10 text-lg font-bold"
        >
          MOVE TO U3 STORE
        </Button>
      </div>

    </div>
  )
}