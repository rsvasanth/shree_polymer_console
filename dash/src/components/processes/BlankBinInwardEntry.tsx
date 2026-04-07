import { useState } from "react"
import { useFrappePostCall, useFrappeAuth } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"
import { FlaskConical, Weight, Package } from "lucide-react"

export function BlankBinInwardEntry() {

  const [binCode, setBinCode] = useState("")
  const [grossWeight, setGrossWeight] = useState("")
  const [binData, setBinData] = useState<any>(null)

  const { call: validateBin } = useFrappePostCall(
  "shree_polymer_console.shree_polymer_console.api.validate_blank_bin"
)

  
  const handleBinScan = async (e: any) => {
  if (e.key !== "Enter") return

  if (!binCode) return

  try {
    const res = await validateBin({ bin_code: binCode })
    const result = res?.message || res

    if (result?.status === "Success") {
      setBinData(result.data)
      setBinCode("")
    } else {
      console.error(result?.message)
    }

  } catch (err: any) {
    console.error(err.message)
  }
}
  const netWeight =
  grossWeight && binData
    ? Number(grossWeight) - Number(binData.bin_weight_kgs)
    : 0

const transferQty = netWeight
const handleSubmit = () => {
  if (!binData) {
    return { status: "Failed", message: "Scan bin first" }
  }

  if (!grossWeight) {
    return { status: "Failed", message: "Enter gross weight" }
  }

  const netWeight =
    Number(grossWeight) - Number(binData.bin_weight_kgs)

  if (netWeight <= 0) {
    return { status: "Failed", message: "Invalid weight" }
  }

  return {
    status: "Success",
    
  }
}
  return (
    <div className="p-4 space-y-4">

      {/* HEADER */}
      <header className="p-4 rounded-xl border bg-primary text-white">
        <div className="flex items-center gap-2">
          <FlaskConical className="h-5 w-5" />
          <span className="font-bold text-lg">Blank Bin Inward Entry</span>
        </div>
        <div className="mt-4">
          <Label className="text-sm text-white font-bold">Operator</Label>
          <Input
            placeholder="Scan employee ID..."
            className="h-12 bg-white text-black mt-2  w-80"
          />
        </div>
      </header>

      <Separator />

      {/* INPUT SECTION */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-bold uppercase">
            Scan Details
          </CardTitle>
        </CardHeader>

        <CardContent className="grid grid-cols-2 gap-6">

          {/* Scan Bin */}
          <div>
            <Label className="text-xs font-bold">Scan Bin</Label>
            <Input
              className="bg-white text-black border border-gray-300 h-12"
              placeholder="Scan or paste bin code..."
              value={binCode}
              onChange={(e) => setBinCode(e.target.value)}
              onKeyDown={handleBinScan}
            />
          </div>

          {/* Gross Weight */}
          <div>
            <Label className="text-xs font-bold">Gross Weight</Label>
            <Input
              className="bg-white text-black border border-gray-300 h-12"
              type="text"
              inputMode="decimal"
              placeholder="Enter gross weight"
              value={grossWeight}
              onChange={(e) => setGrossWeight(e.target.value)}
            />
          </div>

        </CardContent>
      </Card>

      {/* OUTPUT SECTION */}
      {binData && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-bold uppercase flex items-center gap-2">
              <Package className="h-4 w-4" />
              Bin Details
            </CardTitle>
          </CardHeader>

          <CardContent className="grid grid-cols-2 gap-4 text-sm">

            <div>
              <Label className="text-xs">Item</Label>
              <div className="font-bold">{binData.item}</div>
            </div>

            <div>
              <Label className="text-xs">Batch No</Label>
              <div className="font-bold">{binData.batch_no}</div>
            </div>
            <div>
              <Label className="text-xs">Compound Code</Label>
              <div className="font-bold">{binData.compound_code}</div>
            </div>

            <div>
              <Label className="text-xs">SPP Batch</Label>
              <div className="font-bold">{binData.spp_batch_number}</div>
            </div>

            <div>
              <Label className="text-xs">Bin Name</Label>
              <div className="font-bold">{binData.bin_name}</div>
            </div>
            <div>
              <Label className="text-xs">Bin Weight</Label>
              <div className="font-bold">{binData.bin_weight_kgs} Kg</div>
            </div>

            <div>
              <Label className="text-xs">Net Weight</Label>
              <Badge className="bg-green-600 text-white">
                {netWeight} Kg
              </Badge>
            </div>

          </CardContent>
        </Card>
      )}

      {/* SUBMIT BUTTON (UI only) */}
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