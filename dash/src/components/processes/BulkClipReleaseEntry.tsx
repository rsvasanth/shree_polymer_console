import { useState } from "react"
import { useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import { FlaskConical } from "lucide-react"

export function BulkClipReleaseEntry() {

  const [operator, setOperator] = useState("")
  const [clipCode, setClipCode] = useState("")
  const [clips, setClips] = useState<string[]>([])

  // 🔹 Handle clip scan
  const handleClipScan = (e: any) => {
    if (e.key !== "Enter") return

    if (!operator) {
      console.error("Scan operator first")
      return
    }

    if (!clipCode) return

    setClips((prev) => [...prev, clipCode])
    setClipCode("")
  }

  // 🔹 Dummy submit
  const handleSubmit = () => {
    if (!operator) {
      return console.error("Operator required")
    }

    if (clips.length === 0) {
      return console.error("Scan at least one clip")
    }

    const payload = {
      operator,
      clips
    }

    console.log("SUBMIT:", payload)
  }

  return (
    <div className="p-4 space-y-4">

      {/* HEADER */}
      <header className="p-4 rounded-xl border bg-primary text-white space-y-3">
        <div className="flex items-center gap-2">
          <FlaskConical className="h-5 w-5" />
          <span className="font-bold text-lg">Bulk Clip Release</span>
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

      {/* SCAN SECTION */}
      <Card>
        <CardContent className="p-4 space-y-4">

          <div>
            <Label className="text-xs font-bold">Scan Clip</Label>
            <Input
              placeholder="Scan clip barcode..."
              value={clipCode}
              onChange={(e) => setClipCode(e.target.value)}
              onKeyDown={handleClipScan}
              className="h-12 font-bold"
            />
          </div>

        </CardContent>
      </Card>

      {/* LIST OF SCANNED CLIPS */}
      {clips.length > 0 && (
        <Card>
          <CardContent className="p-4 space-y-2">

            <Label className="text-sm font-bold">Scanned Clips</Label>

            {clips.map((clip, index) => (
              <div
                key={index}
                className="flex justify-between border p-2 rounded"
              >
                <span>{clip}</span>
                <button
                  className="text-red-500"
                  onClick={() =>
                    setClips(clips.filter((_, i) => i !== index))
                  }
                >
                  Remove
                </button>
              </div>
            ))}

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