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

  // ───────────────── STATE ─────────────────
  const [hasPO, setHasPO] = useState(false)
  const [purchaseOrder, setPurchaseOrder] = useState('')
  const [poList, setPOList] = useState<any[]>([])
  const [showPODropdown, setShowPODropdown] = useState(false)

  const [supplier, setSupplier] = useState('')
  const [supplierQuery, setSupplierQuery] = useState('')
  const [supplierList, setSupplierList] = useState<any[]>([])
  const [showSupplierDropdown, setShowSupplierDropdown] = useState(false)

  const [deliveryNote, setDeliveryNote] = useState('')
  const [invoiceNo, setInvoiceNo] = useState('')
  const [invoiceDate, setInvoiceDate] = useState('')

  const [items, setItems] = useState([
    { item_code: '', item_name: '', accepted_qty: '', rejected_qty: '', rate: '', batch_no: '',amount: '',t_warehouse: '' }
  ])

  const [itemList, setItemList] = useState<any[]>([])
  const [itemDropdownIndex, setItemDropdownIndex] = useState<number | null>(null)
  const [taxes, setTaxes] = useState<any[]>([])
  const [taxCategory, setTaxCategory] = useState('')
  const [taxCategoryQuery, setTaxCategoryQuery] = useState('')
  const [taxCategoryList, setTaxCategoryList] = useState<any[]>([])
  const [showTaxDropdown, setShowTaxDropdown] = useState(false)

  const [qualityFile, setQualityFile] = useState<File | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // ───────────────── API ─────────────────
  const { call: fetchPO } = useFrappePostCall(
    'shree_polymer_console.shree_polymer_console.api.get_purchase_orders'
  )

  const { call: fetchSuppliers } = useFrappePostCall(
    'shree_polymer_console.shree_polymer_console.api.get_suppliers'
  )

  const { call: fetchItems } = useFrappePostCall(
    'shree_polymer_console.shree_polymer_console.api.get_items'
  )

  const { call: fetchTaxCategories } = useFrappePostCall(
    'shree_polymer_console.shree_polymer_console.api.get_tax_categories'
  )

  const { call: initializeSubmission } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.initialize_submission"
  )

  const { call: executeSubmissionStep } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.execute_submission_step"
  )

  const { call: uploadQualityFile } = useFrappePostCall(
    "shree_polymer_console.shree_polymer_console.api.upload_quality_file"
  )

  // ───────────────── HANDLERS ─────────────────

  const handleItemChange = (index: number, field: string, value: string) => {
    const updated = [...items]
    updated[index][field as keyof typeof updated[0]] = value
    // 🔥 AUTO CALCULATE AMOUNT
  const qty = Number(updated[index].accepted_qty || 0)
  const rate = Number(updated[index].rate || 0)

  updated[index].amount = (qty * rate).toFixed(2)
    setItems(updated)
  }

  const addRow = () => {
    setItems([...items, { item_code: '', item_name: '', accepted_qty: '', rejected_qty: '', rate: '', batch_no: '' ,amount:'',t_warehouse: ''}])
  }

  // 🔥 PO SEARCH
  const handlePOSearch = async (value: string) => {
    setPurchaseOrder(value)

    const res = await fetchPO({ search_text: value })
    const result = res?.message

    if (result?.status === "Success") {
      setPOList(result.data)
      setShowPODropdown(true)
    }
  }

 const selectPO = async (po: any) => {

  setPurchaseOrder(po.name)
  setShowPODropdown(false)

  // 🔥 FETCH FULL PO DATA
  const res = await fetchPO({
    po_number: po.name
  })

  const result = res?.message

  if (result?.status === "Success") {

    const data = result.data
    console.log("FULL DATA:", data)        
    console.log("TAXES:", data.taxes)

    // ✅ SUPPLIER
    setSupplier(data.supplier)
    setSupplierQuery(data.supplier)

    // ✅ ITEMS (AUTO FILL + AMOUNT)
    const mappedItems = data.items.map((i: any) => {

      const qty = Number(i.pending_qty || i.qty || 0)
      const rate = Number(i.rate || 0)

      return {
        item_code: i.item_code,
        item_name: i.item_name,
        accepted_qty: qty.toString(),   // 🔥 AUTO FILL
        rejected_qty: "0",
        rate: rate.toString(),
        batch_no: "",
        t_warehouse: "Incoming Store - SPP INDIA",
        amount: (qty * rate).toFixed(2)  // 🔥 AUTO CALCULATE
      }
    })

    setItems(mappedItems)

    // ✅ TAX CATEGORY
    if (data.tax_category) {
      setTaxCategory(data.tax_category)
      setTaxCategoryQuery(data.tax_category)
    }

    // ✅ TAXES (ADD THIS STATE FIRST!)
    const mappedTaxes = (data.taxes || []).map((t: any) => ({
  charge_type: t.charge_type,
  tax_rate: t.tax_rate,
  tax_amount: t.tax_amount
}))
console.log("MAPPED TAXES:", mappedTaxes)
setTaxes(mappedTaxes)
  
}
}

  // 🔥 SUPPLIER SEARCH
  const handleSupplierSearch = async (value: string) => {
    if (hasPO) return
    setSupplierQuery(value)
    setSupplier(value)

    const res = await fetchSuppliers({ search_text: value })
    const result = res?.message

    if (result?.status === "Success") {
      setSupplierList(result.data)
      setShowSupplierDropdown(true)
    }
  }

  // 🔥 ITEM SEARCH
  const handleItemSearch = async (value: string, index: number) => {
    handleItemChange(index, 'item_code', value)

    const res = await fetchItems({ search_text: value })
    const result = res?.message

    if (result?.status === "Success") {
      setItemList(result.data)
      setItemDropdownIndex(index)
    }
  }

  // 🔥 TAX SEARCH
  const handleTaxSearch = async (value: string) => {
    setTaxCategoryQuery(value)
    setTaxCategory(value)

    const res = await fetchTaxCategories({ search_text: value })
    const result = res?.message

    if (result?.status === "Success") {
      setTaxCategoryList(result.data)
      setShowTaxDropdown(true)
    }
  }

  // 🔥 VALIDATION
  const validate = () => {

    if (!supplier) return "Supplier required"
    if (!invoiceNo) return "Invoice No required"
    if (!invoiceDate) return "Invoice Date required"
    if (!taxCategory) return "Tax Category required"
    if (!qualityFile) return "Quality document is required"
    if (!items.length) return "Add at least one item"

    const batchSet = new Set()

    for (const i of items) {
      if (!i.item_code) return "Item code required"
      if (!i.accepted_qty || Number(i.accepted_qty) <= 0)
        return "Accepted Qty must be > 0"
      if (!i.rate || Number(i.rate) <= 0)
        return "Rate must be > 0"
      if (!i.batch_no) return "Batch No required"

      if (batchSet.has(i.batch_no))
        return "Duplicate batch not allowed"

      batchSet.add(i.batch_no)
    }

    return null
  }

  const buildPayload = (fileUrl: string) => {
  return {
    reference_id: Date.now().toString(),

    metadata: {
      process_code: processCode,
      process_type: "PURCHASE_RECEIPT"
    },

    config: {
      operation: "Purchase Receipt"
    },

    // 🔥 FLATTEN EVERYTHING (IMPORTANT)
    supplier,
    purchase_order: hasPO ? purchaseOrder : null,
    supplier_delivery_note: deliveryNote,
    supplier_invoice_no: invoiceNo,
    supplier_invoice_date: invoiceDate,
    tax_category: taxCategory,
    posting_date: postingDate,
    quality_document: fileUrl,

    items: items.map(i => ({
      item_code: i.item_code,
      qty: Number(i.accepted_qty),
      rejected_qty: Number(i.rejected_qty || 0),
      rate: Number(i.rate),
      batch_no: i.batch_no
    })),

    taxes: taxes.map(t => ({
      charge_type: t.charge_type,
      rate: t.tax_rate,
      tax_amount: t.tax_amount
    }))
  }
}

  // 🔥 SUBMIT
  const handleSubmit = async () => {

    const error = validate()
    if (error) return toast.error(error)

    setIsSubmitting(true)

    try {

      let fileUrl = ""

if (qualityFile) {
  const formData = new FormData()
  formData.append("file", qualityFile)

  const res = await uploadQualityFile(formData)
  if (!res?.message?.file_url) {
  throw new Error("File upload failed")
}
  fileUrl = res.message.file_url
}

      const payload = buildPayload(fileUrl)
      const init = await initializeSubmission({ payload })
      console.log("INIT RESPONSE FULL:", init)
      const logs = init?.message?.target_logs
      if (!logs || !Array.isArray(logs)) {
      console.error("INIT FAILED:", init)
      throw new Error(init?.message?.message || "Initialization failed")
    }
    await Promise.all(
    logs.map((l: any) =>
    executeSubmissionStep({
      log_name: l.log_name,
      target_info: l
    })
  )
)
      toast.success("Purchase Receipt Created 🚀")

    } catch (e: any) {
      toast.error(e.message)
    } finally {
      setIsSubmitting(false)
    }
  
  }
  const totalAmount = items.reduce(
  (sum, i) => sum + Number(i.amount || 0),
  0
)
const taxTotal = taxes.reduce(
  (sum, t) => sum + Number(t.tax_amount || 0),
  0
)

const grandTotal = totalAmount + taxTotal
  // ───────────────── UI ─────────────────
  return (
    
    <div className="p-4 space-y-4">

      {/* HEADER */}
      <div className="p-4 bg-primary rounded-xl text-white space-y-3">

        <div className="flex justify-between">
          <div className="flex gap-2 items-center">
            <FlaskConical /> PURCHASE RECEIPT
          </div>
          <Badge>{postingDate}</Badge>
        </div>

        <Separator />

        <div className="grid grid-cols-12 gap-3">

          {/* PO CHECK */}
          <div className="col-span-3 flex items-center gap-2">
            <input
              type="checkbox"
              checked={hasPO}
              onChange={(e) => setHasPO(e.target.checked)}
            />
            Has PO
          </div>

          {/* PO */}
          {hasPO && (
            <div className="col-span-3 relative">
              <Input
                placeholder="Search PO"
                value={purchaseOrder}
                onChange={(e) => handlePOSearch(e.target.value)}
              />
              {showPODropdown && (
                <div className="absolute bg-white text-black w-full border">
                  {poList.map((po) => (
                    <div key={po.name} onMouseDown={() => selectPO(po)}>
                      {po.name}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* SUPPLIER */}
          <Input
            className="col-span-3 bg-white text-black border border-gray-300"
            placeholder="Supplier"
            value={supplierQuery}
            disabled={hasPO}
            onChange={(e) => handleSupplierSearch(e.target.value)}
          />

          <Input className="col-span-3 bg-white text-black border border-gray-300" placeholder="Delivery Note"
            value={deliveryNote}
            onChange={(e) => setDeliveryNote(e.target.value)}
          />

          <Input className="col-span-3 bg-white text-black border border-gray-300" placeholder="Invoice No"
            value={invoiceNo}
            onChange={(e) => setInvoiceNo(e.target.value)}
          />

          <input type="date" className="col-span-3 bg-white text-black border border-gray-300"
            value={invoiceDate}
            onChange={(e) => setInvoiceDate(e.target.value)}
          />

        </div>
      </div>

      {/* ITEMS */}
      <Card>
        <CardHeader><CardTitle>Items</CardTitle></CardHeader>
        <CardContent>
          <div className="grid grid-cols-12 gap-2 mb-2 text-sm font-semibold text-gray-700">

  <div className="col-span-3">Item</div>
  <div className="col-span-1 text-center">Accepted</div>
  <div className="col-span-1 text-center">Rejected</div>
  <div className="col-span-2 text-center">Rate</div>
  <div className="col-span-2 text-center">Amount</div>
  <div className="col-span-3">Batch</div>

</div>

          {items.map((item, i) => (
            <div key={i} className="grid grid-cols-12 gap-2 mb-2">

              <Input className="col-span-3 bg-white text-black border border-gray-300"
                disabled={hasPO}
                value={item.item_code}
                onChange={(e) => handleItemSearch(e.target.value, i)}
              />

              <Input className="col-span-1   bg-white text-black border border-gray-300" type="number"
                placeholder="Accepted"
                value={item.accepted_qty}
                onChange={(e) => handleItemChange(i, 'accepted_qty', e.target.value)}
              />

              <Input className="col-span-1 bg-white text-black border border-gray-300" type="number"
                placeholder="Rejected"
                value={item.rejected_qty}
                onChange={(e) => handleItemChange(i, 'rejected_qty', e.target.value)}
              />

              <Input className="col-span-2 bg-white text-black border border-gray-300" type="number"
                disabled={hasPO}
                placeholder="Rate"
                value={item.rate}
                onChange={(e) => handleItemChange(i, 'rate', e.target.value)}
              />

              <Input
                className="col-span-2 bg-white text-black border border-gray-300"
                placeholder="Amount"
                value={item.amount}
                disabled
              />

              <Input className="col-span-3 bg-white text-black border border-gray-300"
                placeholder="Batch"
                value={item.batch_no}
                onChange={(e) => handleItemChange(i, 'batch_no', e.target.value)}
              />
              

            </div>
          ))}

          {/*<Button onClick={addRow}>+ Add Item</Button>*/}
          <div className="mt-4 text-right font-semibold">
  Total: ₹ {totalAmount.toFixed(2)}
</div>
        </CardContent>
      </Card>
      {/* ✅ TAXES SECTION */}
{taxes.length > 0 && (
  <Card>
    <CardHeader><CardTitle>Taxes</CardTitle></CardHeader>
    <CardContent>
      {taxes.map((t, i) => (
        <div key={i} className="flex justify-between text-sm mb-1">
          <span>{t.charge_type} ({t.tax_rate}%)</span>
          <span>₹ {t.tax_amount}</span>
        </div>
      ))}
    </CardContent>
  </Card>
)}

      {/* TAX */}
      <Input
        placeholder="Tax Category"
        value={taxCategoryQuery}
        disabled={hasPO}
        onChange={(e) => handleTaxSearch(e.target.value)}
      />

      {/* FILE */}
      <div className="space-y-1">
  <Label>Quality Document *</Label>

  <Input
    type="file"
    accept=".pdf,.jpg,.jpeg,.png"
    className="bg-white text-black border border-gray-300"
    onChange={(e) => setQualityFile(e.target.files?.[0] || null)}
  />

  {qualityFile && (
    <p className="text-xs text-green-600">
      Selected: {qualityFile.name}
    </p>
  )}
</div>
    <div className="mt-2 text-right font-semibold">
  GST: ₹ {taxTotal.toFixed(2)}
</div>

<div className="text-right font-bold text-lg">
  Grand Total: ₹ {grandTotal.toFixed(2)}
</div>
      {/* SUBMIT */}
      <Button onClick={handleSubmit} disabled={isSubmitting}>
        {isSubmitting ? "Submitting..." : "SAVE & SUBMIT"}
      </Button>

    </div>
  )
}
