import { useState } from 'react'
import { useFrappePostCall } from 'frappe-react-sdk'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { toast } from "sonner"
import { Calendar, FlaskConical } from 'lucide-react'
import { format } from 'date-fns'
import type { ProcessComponentProps } from '@/lib/processRegistry'


export function PurchaseReceiptEntry({ processCode }: ProcessComponentProps) {

  const postingDate = format(new Date(), 'yyyy-MM-dd')

  // ── State ─────────────────────────────────────────
 const [supplierQuery, setSupplierQuery] = useState('')
 const [showDropdown, setShowDropdown] = useState(false)
  const [supplier, setSupplier] = useState('')
  const [deliveryNote, setDeliveryNote] = useState('')
  const [invoiceNo, setInvoiceNo] = useState('')
  const [invoiceDate, setInvoiceDate] = useState('')
 
    const [supplierList, setSupplierList] = useState<any[]>([])
  const [items, setItems] = useState([
    { item_code: '', accepted_qty: '', rejected_qty: '', rate: '', batch_no: '' }
  ])

  const [taxCategory, setTaxCategory] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  // ── API ───────────────────────────────────────────
  const { call: createPR } = useFrappePostCall('frappe.client.insert')

  // ── Handlers ──────────────────────────────────────

  const { call: fetchSuppliers } = useFrappePostCall(
  'shree_polymer_console.shree_polymer_console.api.get_suppliers'
)

  const handleItemChange = (index: number, field: string, value: string) => {
    const updated = [...items]
    updated[index][field as keyof typeof updated[0]] = value
    setItems(updated)
  }

  const addRow = () => {
    setItems([...items, { item_code: '', accepted_qty: '', rejected_qty: '', rate: '', batch_no: '' }])
  }

  const buildPayload = () => {
    return {
      doctype: "Purchase Receipt",
      supplier,
      supplier_delivery_note: deliveryNote,
      supplier_invoice_no: invoiceNo,
      supplier_invoice_date: invoiceDate,
      tax_category: taxCategory,

      items: items.map(i => ({
        item_code: i.item_code,
        qty: Number(i.accepted_qty),
        rejected_qty: Number(i.rejected_qty || 0),
        rate: Number(i.rate),
        batch_no: i.batch_no
      }))
    }
  }

  const handleSubmit = async () => {
    if (!supplier) return toast.error("Supplier is required")
    if (!invoiceNo) return toast.error("Invoice No is required")
    if (!invoiceDate) return toast.error("Invoice Date is required")

    const payload = buildPayload()

    setIsSubmitting(true)
    try {
      await createPR({ doc: payload })
      toast.success("Purchase Receipt Created Successfully")
    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleSupplierSearch = async (value: string) => {
  setSupplierQuery(value)

  if (!value) {
    setSupplierList([])
    setShowDropdown(false)
    return
  }

  try {
    const res = await fetchSuppliers({ search_text: value })

    console.log("FULL RESPONSE:", res)
    console.log("MESSAGE:", res?.message)

    const result = res?.message

    if (result?.status === "Success" && result?.data?.length > 0) {
      setSupplierList(result.data)
      setShowDropdown(true)
    } else {
      setSupplierList([])
      setShowDropdown(false)
    }

  } catch (e) {
    console.error(e)
    setShowDropdown(false)
  }
}

  // ── UI ────────────────────────────────────────────
  return (
    <div className="h-full flex flex-col p-4 gap-4 bg-background">

      {/* ── HEADER ───────────────────────────────── */}
      <header className="p-4 rounded-xl border-2 border-secondary bg-primary shadow-xl space-y-3">

        {/* Title */}
        <div className="grid grid-cols-12 gap-4 items-end">
          <div className="col-span-8">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-5 w-5 text-white" />
              <span className="text-lg font-black text-white">
                PURCHASE RECEIPT
              </span>
            </div>
            <div className="text-xs text-white/60">STORE ENTRY</div>
          </div>

          <div className="col-span-4 flex flex-col items-end">
            <Label className="text-white text-sm flex items-center gap-1">
              <Calendar className="h-3 w-3" /> Posting Date
            </Label>
            <Badge className="bg-white text-primary font-bold">
              {postingDate}
            </Badge>
          </div>
        </div>

        <Separator className="bg-white/20" />

        {/* Inputs */}
        <div className="grid grid-cols-12 gap-4">

                        <div className="col-span-3 relative space-y-1.5 overflow-visible">

                <Label className="text-white text-sm font-bold">
                    Supplier
                </Label>

                <Input
                  placeholder="Search supplier..."
                  value={supplierQuery}
                  onChange={(e) => handleSupplierSearch(e.target.value)}
                  onFocus={() => {
                    if (supplierList.length > 0) setShowDropdown(true)
                  }}
                  onBlur={() => {
                    setTimeout(() => setShowDropdown(false), 150)
                  }}
                  className="h-12 font-bold bg-white text-black placeholder:text-gray-400 border-2 border-primary/40"
                />

                {/* Dropdown */}
                {showDropdown && supplierList?.length > 0 && (
                  <div className="absolute top-full left-0 z-50 bg-white w-full border shadow-lg max-h-60 overflow-auto rounded-md">

                    {supplierList.map((sup: any) => (
                      <div
                        key={sup.name}
                        className="p-2 hover:bg-gray-100 cursor-pointer text-sm"
                        onClick={() => {
                          setSupplier(sup.name)
                          setSupplierQuery(sup.supplier_name || sup.name)
                          setShowDropdown(false)
                        }}
                      >
                        {sup.supplier_name || sup.name}
                      </div>
                    ))}

                  </div>
                )}

                </div>

                <Input
                  className="col-span-3 h-12 font-bold bg-white !text-black placeholder:!text-gray-400 border-2 border-primary/40"
                  placeholder="Delivery Note"
                  value={deliveryNote}
                  onChange={(e) => setDeliveryNote(e.target.value.toUpperCase())}
                />

              <Input
                className="col-span-3 h-12 font-bold !bg-white !text-black placeholder:!text-gray-400 border-2 border-primary/40"
                placeholder="Invoice No"
                value={invoiceNo}
                onChange={(e) => {
                  const value = e.target.value
                    .toUpperCase()
                    .replace(/[^A-Z0-9/-]/g, '')
                  setInvoiceNo(value)
                }}
              />

          <Input className="col-span-3 h-12 font-bold bg-white border-2 border-primary/40"
            type="date"
            value={invoiceDate}
            onChange={(e) => setInvoiceDate(e.target.value)}
          />

        </div>
      </header>

      {/* ── ITEMS ───────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>Items</CardTitle>
        </CardHeader>

        <CardContent className="space-y-3">

          {items.map((item, index) => (
            <div key={index} className="grid grid-cols-12 gap-2">

              <Input className="col-span-3"
                placeholder="Item Code"
                value={item.item_code}
                onChange={(e) => handleItemChange(index, 'item_code', e.target.value)}
              />

              <Input className="col-span-2"
                placeholder="Accepted Qty"
                type="number"
                value={item.accepted_qty}
                onChange={(e) => handleItemChange(index, 'accepted_qty', e.target.value)}
              />

              <Input className="col-span-2"
                placeholder="Rejected Qty"
                type="number"
                value={item.rejected_qty}
                onChange={(e) => handleItemChange(index, 'rejected_qty', e.target.value)}
              />

              <Input className="col-span-2"
                placeholder="Rate"
                type="number"
                value={item.rate}
                onChange={(e) => handleItemChange(index, 'rate', e.target.value)}
              />

              <Input className="col-span-3"
                placeholder="Batch No"
                value={item.batch_no}
                onChange={(e) => handleItemChange(index, 'batch_no', e.target.value)}
              />

            </div>
          ))}

          <Button onClick={addRow} variant="outline">
            + Add Item
          </Button>

        </CardContent>
      </Card>

      {/* ── SUBMIT ───────────────────────────────── */}
      <Button
        onClick={handleSubmit}
        className="h-12 bg-primary text-white font-bold"
        disabled={isSubmitting}
      >
        {isSubmitting ? "Submitting..." : "SAVE & SUBMIT"}
      </Button>

    </div>
  )
}