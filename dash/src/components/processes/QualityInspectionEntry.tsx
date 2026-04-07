
import { useState, useRef } from "react"
import { useFrappePostCall, useFrappeAuth } from "frappe-react-sdk"
import { format } from "date-fns"
import { toast } from "sonner"

import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { FlaskConical } from "lucide-react"
import type { ProcessComponentProps } from '@/lib/processRegistry'

export function QualityInspectionEntry({ processCode,
  onComplete,
  onCancel, }: ProcessComponentProps) {

  const postingDate = format(new Date(), "yyyy-MM-dd")
  const { currentUser } = useFrappeAuth()

  // ───────── STATE ─────────
  const [status, setStatus] = useState("")
  const [item, setItem] = useState("")
  const [batch, setBatch] = useState("")
  const [sampleSize, setSampleSize] = useState("")
  const [inspectionType, setInspectionType] = useState("")
  const [referenceName, setReferenceName] = useState("")
  const [description, setDescription] = useState("")
  const [template, setTemplate] = useState("")
  const [inspectedBy, setInspectedBy] = useState("")
  const [verifiedBy, setVerifiedBy] = useState("")
  const [remarks, setRemarks] = useState("")
  const [file, setFile] = useState<File | null>(null)

  const [isSubmitting, setIsSubmitting] = useState(false)

  // ───────── API ─────────
  const { call: validateItem } = useFrappePostCall(
    "shree_polymer_console.api.validate_item"
  )

  const { call: validateBatch } = useFrappePostCall(
    "shree_polymer_console.api.validate_batch"
  )

  const { call: fetchTemplate } = useFrappePostCall(
    "shree_polymer_console.api.get_quality_template"
  )

  const { call: uploadFile } = useFrappePostCall(
    "shree_polymer_console.api.upload_quality_file"
  )

  const { call: createInspection } = useFrappePostCall(
    "shree_polymer_console.api.create_quality_inspection"
  )

  // ───────── HANDLERS ─────────

  const handleItemEnter = async () => {
    if (!item) return

    const res = await validateItem({ item_code: item })
    const result = res?.message

    if (result?.status !== "Success") {
      toast.error("Invalid Item")
      setItem("")
      return
    }

    // 🔥 AUTO FETCH TEMPLATE
    const t = await fetchTemplate({ item_code: item })
    setTemplate(t?.message?.template || "")
  }

  const handleBatchEnter = async () => {
    if (!batch) return

    const res = await validateBatch({ batch_no: batch })
    if (res?.message?.status !== "Success") {
      toast.error("Invalid Batch")
      setBatch("")
    }
  }

  // ───────── SUBMIT ─────────
  const handleSubmit = async () => {

    if (!status) return toast.error("Status required")
    if (!item) return toast.error("Item required")
    if (!sampleSize || Number(sampleSize) <= 0)
      return toast.error("Sample size > 0 required")
    if (!referenceName) return toast.error("Reference required")
    if (!verifiedBy) return toast.error("Verified by required")

    let fileUrl = ""

    if (file) {
      const allowed = ["application/pdf", "image/jpeg", "image/png"]

      if (!allowed.includes(file.type)) {
        return toast.error("Only PDF/JPG/PNG allowed")
      }

      const fd = new FormData()
      fd.append("file", file)

      const res = await uploadFile(fd)

      if (!res?.message?.file_url) {
        return toast.error("File upload failed")
      }

      fileUrl = res.message.file_url
    }

    const payload = {
      reference_id: Date.now().toString(),

      metadata: {
        process_code: processCode,
        process_type: "QUALITY_INSPECTION"
      },

      config: {
        operation: "Quality Inspection"
      },

      report_date: postingDate,
      status,
      item_code: item,
      batch_no: batch,
      sample_size: Number(sampleSize),
      inspection_type: inspectionType,
      reference_type: "Purchase Receipt",
      reference_name: referenceName,
      description,
      quality_document: fileUrl,
      quality_inspection_template: template,
      inspected_by: inspectedBy,
      verified_by: verifiedBy,
      remarks,
      run_as: currentUser
    }

    try {
      setIsSubmitting(true)

      await createInspection({ payload })

      toast.success("Quality Inspection Created ✅")

      // RESET
      setItem("")
      setBatch("")
      setSampleSize("")
      setReferenceName("")
      setTemplate("")
      setFile(null)

      onComplete?.(payload)

    } catch {
      toast.error("Submission Failed")
    } finally {
      setIsSubmitting(false)
    }
  }

  // ───────── UI ─────────
  return (
    <div className="p-4 space-y-4">

      {/* HEADER */}
      <div className="p-4 bg-primary text-white rounded-xl flex justify-between">
        <div className="flex gap-2 items-center">
          <FlaskConical /> QUALITY INSPECTION
        </div>
        <div>{postingDate}</div>
      </div>

      <div className="grid grid-cols-3 gap-4">

        <Input className="bg-white text-black border border-gray-300" placeholder="Status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        />

        <Input className="bg-white text-black border border-gray-300" placeholder="Item"
          value={item}
          onChange={(e) => setItem(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleItemEnter()}
        />

        <Input className="bg-white text-black border border-gray-300" placeholder="Batch"
          value={batch}
          onChange={(e) => setBatch(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleBatchEnter()}
        />

        <Input className="bg-white text-black border border-gray-300" placeholder="Sample Size"
          value={sampleSize}
          onChange={(e) => setSampleSize(e.target.value)}
        />

        <Input className="bg-white text-black border border-gray-300" placeholder="Inspection Type"
          value={inspectionType}
          onChange={(e) => setInspectionType(e.target.value)}
        />

        <Input className="bg-white text-black border border-gray-300" placeholder="Reference Name"
          value={referenceName}
          onChange={(e) => setReferenceName(e.target.value)}
        />

        <Input className="bg-white text-black border border-gray-300" placeholder="Template"
          value={template}
          readOnly
        />

        <Input className="bg-white text-black border border-gray-300" placeholder="Inspected By"
          value={inspectedBy}
          onChange={(e) => setInspectedBy(e.target.value)}
        />

        <Input className="bg-white text-black border border-gray-300" placeholder="Verified By"
          value={verifiedBy}
          onChange={(e) => setVerifiedBy(e.target.value)}
        />

        <Input className="bg-white text-black border border-gray-300" placeholder="Remarks"
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
        />

        <Input className="bg-white text-black border border-gray-300" type="file"
          onChange={(e) => setFile(e.target.files?.[0] || null)}
        />

      </div>

      <Button onClick={handleSubmit} disabled={isSubmitting}>
        {isSubmitting ? "Submitting..." : "SAVE & SUBMIT"}
      </Button>

    </div>
  )
}
