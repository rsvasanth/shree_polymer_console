import { useState } from "react"
import { useFrappePostCall } from "frappe-react-sdk"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Separator } from "@/components/ui/separator"

// ✅ Type definition (VERY IMPORTANT)
type QualityInspectionForm = {
  report_date: string
  status: string
  item_code: string
  item_serial_no: string
  batch_no: string
  sample_size: number
  inspection_type: string
  reference_type: string
  reference_name: string
  description: string
  spp_batch_no: string
  quality_document: File | null
  quality_inspection_template: string
  inspected_by: string
  verified_by: string
  remarks: string
}

export default function QualityInspectionEntry() {
  const { call, loading } = useFrappePostCall("frappe.client.insert")

  const [formData, setFormData] = useState<QualityInspectionForm>({
    report_date: new Date().toISOString().split("T")[0],
    status: "",
    item_code: "",
    item_serial_no: "",
    batch_no: "",
    sample_size: 0,
    inspection_type: "",
    reference_type: "",
    reference_name: "",
    description: "",
    spp_batch_no: "",
    quality_document: null,
    quality_inspection_template: "",
    inspected_by: "",
    verified_by: "",
    remarks: ""
  })
  // 🔽 Item Dropdown State
const [itemList, setItemList] = useState<any[]>([])
const [showItemDropdown, setShowItemDropdown] = useState(false)

const { call: fetchItems } = useFrappePostCall("frappe.client.get_list")

let itemSearchTimeout: any

const handleItemSearch = (value: string) => {
  handleChange("item_code", value)

  clearTimeout(itemSearchTimeout)

  itemSearchTimeout = setTimeout(async () => {
    if (!value) {
      setItemList([])
      return
    }

    try {
      const res = await fetchItems({
        doctype: "Console Item",
        fields: ["name"],
        filters: [["name", "like", `${value}%`]],
        limit_page_length: 10
      })

      setItemList(res.message || [])
      setShowItemDropdown(true)
    } catch (err) {
      console.error(err)
    }
  }, 300)
}

  const handleChange = (field: keyof QualityInspectionForm, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
  }

  const handleSubmit = async () => {
    // ✅ Validations
    if (!formData.report_date || !formData.status || !formData.item_code) {
      alert("Please fill mandatory fields")
      return
    }

    if (formData.sample_size <= 0) {
      alert("Sample size must be greater than 0")
      return
    }

    if (!formData.reference_type || !formData.reference_name) {
      alert("Reference details are required")
      return
    }

    if (!formData.verified_by) {
      alert("Verified By is required")
      return
    }

    try {
      await call({
        doctype: "Quality Inspection",
        report_date: formData.report_date,
        status: formData.status,
        item_code: formData.item_code,
        item_serial_no: formData.item_serial_no,
        batch_no: formData.batch_no,
        sample_size: formData.sample_size,
        inspection_type: formData.inspection_type,
        reference_type: formData.reference_type,
        reference_name: formData.reference_name,
        description: formData.description,
        spp_batch_no: formData.spp_batch_no,
        quality_inspection_template:
          formData.quality_inspection_template,
        inspected_by: formData.inspected_by,
        verified_by: formData.verified_by,
        remarks: formData.remarks
      })

      alert("✅ Quality Inspection Created Successfully")
    } catch (err) {
      console.error(err)
      alert("❌ Error creating Quality Inspection")
    }
  }

  return (
    <div className="p-6 space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>
            Quality Inspection <Badge>New</Badge>
          </CardTitle>
        </CardHeader>

        {/* ================= MAIN SECTION ================= */}
        <CardContent className="grid grid-cols-2 gap-6">

          {/* LEFT */}
          <div className="space-y-4">

            <div>
              <Label>Report Date *</Label>
              <Input
                type="date"
                value={formData.report_date}
                onChange={(e) =>
                  handleChange("report_date", e.target.value)
                }
              />
            </div>

            <div>
              <Label>Status *</Label>
              <select
                className="w-full border rounded p-2"
                value={formData.status}
                onChange={(e) =>
                  handleChange("status", e.target.value)
                }
              >
                <option value="">Select</option>
                <option value="Accepted">Accepted</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>

            <div>
              <Label>Item Code *</Label>
              <Input
  placeholder="Search Item"
  value={formData.item_code}
  onChange={(e) =>
    handleChange("item_code", e.target.value)
  }
/>
            </div>

            <div>
              <Label>Item Serial No</Label>
              <Input
                value={formData.item_serial_no}
                onChange={(e) =>
                  handleChange("item_serial_no", e.target.value)
                }
              />
            </div>

            <div>
              <Label>Batch No</Label>
              <Input
                value={formData.batch_no}
                onChange={(e) =>
                  handleChange("batch_no", e.target.value)
                }
              />
            </div>

            <div>
              <Label>Sample Size *</Label>
              <Input
                type="number"
                value={formData.sample_size}
                onChange={(e) =>
                  handleChange(
                    "sample_size",
                    Number(e.target.value) || 0
                  )
                }
              />
            </div>

          </div>

          {/* RIGHT */}
          <div className="space-y-4">

            <div>
              <Label>Inspection Type *</Label>
              <select
                className="w-full border rounded p-2"
                value={formData.inspection_type}
                onChange={(e) =>
                  handleChange("inspection_type", e.target.value)
                }
              >
                <option value="">Select</option>
                <option value="Incoming">Incoming</option>
                <option value="In Process">In Process</option>
                <option value="Outgoing">Outgoing</option>
              </select>
            </div>

            <div>
              <Label>Reference Type *</Label>
              <select
                className="w-full border rounded p-2"
                value={formData.reference_type}
                onChange={(e) =>
                  handleChange("reference_type", e.target.value)
                }
              >
                <option value="">Select</option>
                <option value="Purchase Receipt">Purchase Receipt</option>
                <option value="Stock Entry">Stock Entry</option>
              </select>
            </div>

            <div>
              <Label>Reference Name *</Label>
              <Input className="col-span-2 !bg-white !text-black"
                placeholder="Enter Document ID"
                value={formData.reference_name}
                onChange={(e) =>
                  handleChange("reference_name", e.target.value)
                }
              />
            </div>

            <div>
              <Label>Description</Label>
              <Input className="col-span-2 !bg-white !text-black"
                value={formData.description}
                onChange={(e) =>
                  handleChange("description", e.target.value)
                }
              />
            </div>

            <div>
              <Label>SPP Batch No</Label>
              <Input className="col-span-2 !bg-white !text-black"
                value={formData.spp_batch_no}
                onChange={(e) =>
                  handleChange("spp_batch_no", e.target.value)
                }
              />
            </div>

            <div>
              <Label>Quality Document</Label>
              <Input className="col-span-2 !bg-white !text-black"
                type="file"
                onChange={(e) =>
                  handleChange(
                    "quality_document",
                    e.target.files?.[0] || null
                  )
                }
              />
            </div>

          </div>
        </CardContent>

        <Separator />

        <div className="relative">
  <input
    className="w-full border rounded p-2 col-span-2 !bg-white !text-black"
    placeholder="Search Item"
    value={formData.item_code}
    onChange={(e) => handleItemSearch(e.target.value)}
    onFocus={() => formData.item_code && setShowItemDropdown(true)}
  />

  {showItemDropdown && itemList.length > 0 && (
    <div className="absolute z-10 w-full bg-white border rounded shadow max-h-40 overflow-y-auto">
      {itemList.map((item) => (
        <div
          key={item.name}
          className="p-2 hover:bg-gray-100 cursor-pointer"
          onClick={() => {
            handleChange("item_code", item.name)
            setShowItemDropdown(false)
          }}
        >
          {item.name}
        </div>
      ))}
    </div>
  )}
</div>

        {/* ================= EXTRA SECTION ================= */}
        <CardContent className="grid grid-cols-2 gap-6">

          <div>
            <Label>Quality Inspection Template</Label>
            <Input className="col-span-2 !bg-white !text-black"
              value={formData.quality_inspection_template}
              onChange={(e) =>
                handleChange(
                  "quality_inspection_template",
                  e.target.value
                )
              }
            />
          </div>

          <div>
            <Label>Inspected By</Label>
            <Input className="col-span-2 !bg-white !text-black"
              value={formData.inspected_by}
              onChange={(e) =>
                handleChange("inspected_by", e.target.value)
              }
            />
          </div>

          <div>
            <Label>Verified By *</Label>
            <Input className="col-span-2 !bg-white !text-black"
              value={formData.verified_by}
              onChange={(e) =>
                handleChange("verified_by", e.target.value)
              }
            />
          </div>

          <div>
            <Label>Remarks</Label>
            <Input className="col-span-2 !bg-white !text-black"
              value={formData.remarks}
              onChange={(e) =>
                handleChange("remarks", e.target.value)
              }
            />
          </div>

        </CardContent>

        <CardContent>
          <Button onClick={handleSubmit} disabled={loading}>
            {loading ? "Saving..." : "Submit"}
          </Button>
        </CardContent>

      </Card>
    </div>
  )
}