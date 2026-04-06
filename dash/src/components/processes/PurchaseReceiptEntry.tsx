import { useState,useRef } from 'react'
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
let debounceTimer: any 

export function PurchaseReceiptEntry({ processCode }: ProcessComponentProps) {

  const postingDate = format(new Date(), 'dd/MM/yyyy hh:mm a')
  // ───────────────── STATE ─────────────────
  //const debounceRef = useRef<any>(null)
  const [searchText, setSearchText] = useState('')
const [searchResults, setSearchResults] = useState<any[]>([])
const [showSearchDropdown, setShowSearchDropdown] = useState(false)
const [isSelected, setIsSelected] = useState(false)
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
  { item_code: '', item_name: '', ordered_qty: '', received_qty: '' }
])

  const [itemList, setItemList] = useState<any[]>([])
  const [itemDropdownIndex, setItemDropdownIndex] = useState<number | null>(null)
  

  const [qualityFile, setQualityFile] = useState<File | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [vehicleNo, setVehicleNo] = useState('')
const [driverName, setDriverName] = useState('')
const [contact, setContact] = useState('')
const [remarks, setRemarks] = useState('')

  // ───────────────── API ─────────────────

  const { call: searchAPI } = useFrappePostCall(
  "shree_polymer_console.shree_polymer_console.api.search_purchase_data"
)
  const { call: fetchPO } = useFrappePostCall(
    'shree_polymer_console.shree_polymer_console.api.get_purchase_orders'
  )

  const { call: fetchSuppliers } = useFrappePostCall(
    'shree_polymer_console.shree_polymer_console.api.get_suppliers'
  )

  const { call: fetchItems } = useFrappePostCall(
    'shree_polymer_console.shree_polymer_console.api.get_items'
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
  const handleGlobalSearch = (value: string) => {
  setSearchText(value)

  clearTimeout(debounceTimer)

  debounceTimer = setTimeout(async () => {
    if (!value.trim()) {
      setSearchResults([])
      setShowSearchDropdown(false)
      return
    }

    const res = await searchAPI({ search_text: value })
    const result = res?.message

    if (result?.status === "Success") {
      const poResults = result.data.po.map((p: any) => ({
        type: "PO",
        label: `${p.name} (${p.supplier})`,
        value: p.name
      }))

      const supplierResults = result.data.supplier.map((s: any) => ({
        type: "SUPPLIER",
        label: s.name,
        value: s.name
      }))

      setSearchResults([...poResults, ...supplierResults])
      setShowSearchDropdown(true)
    }
  }, 300)
}
const handleSelect = async (item: any) => {
  setSearchText(item.label)
  setShowSearchDropdown(false)
  setIsSelected(true)

  if (item.type === "PO") {
    await selectPO({ name: item.value })  
    setHasPO(true)
  } else {
  setSupplier(item.value)
  setSupplierQuery(item.value)
  setHasPO(false)

  // 🔥 load items for supplier
  const res = await fetchItems({ supplier: item.value })
  const result = res?.message

  if (result?.status === "Success") {
    const mappedItems = result.data.map((i: any) => ({
  item_code: i.item_code,
  item_name: i.item_name,
  ordered_qty: "",
  received_qty: ""
}))
    setItems(mappedItems)
  }
}
}
  const handleItemChange = (index: number, field: string, value: string) => {
  const updated = [...items]
  updated[index][field as keyof typeof updated[0]] = value
  setItems(updated)
}

  const addRow = () => {
  setItems([
    ...items,
    { item_code: '', item_name: '', ordered_qty: '', received_qty: '' }
  ])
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
  const qty = Number(i.qty || 0)

  return {
    item_code: i.item_code,
    item_name: i.item_name,
    ordered_qty: qty.toString(),   // ✅ AUTO
    received_qty: ""               // ✅ USER INPUT
  }
})

    setItems(mappedItems)

    // ✅ TAX CATEGORY
    

    // ✅ TAXES (ADD THIS STATE FIRST!)
    const mappedTaxes = (data.taxes || []).map((t: any) => ({
  charge_type: t.charge_type,
  tax_rate: t.tax_rate,
  tax_amount: t.tax_amount
}))
console.log("MAPPED TAXES:", mappedTaxes)

  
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

  
  

  // 🔥 VALIDATION
  const validate = () => {

    if (!supplier) return "Supplier required"
    if (!invoiceNo) return "Invoice No required"
    if (!invoiceDate) return "Invoice Date required"
    
    
    if (!items.length) return "Add at least one item"

    const batchSet = new Set()

    for (const i of items) {
  if (!i.item_code) return "Item code required"

  if (!i.received_qty || Number(i.received_qty) <= 0)
    return "Received Qty must be > 0"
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
    vehicle_no: vehicleNo,
driver_name: driverName,
contact: contact,
remarks: remarks,
    
    posting_date: postingDate,
    
    items: items.map(i => ({
  item_code: i.item_code,
  qty: Number(i.received_qty)
})),   

    
  }
}

  // 🔥 SUBMIT
  const handleSubmit = async () => {

    const error = validate()
    if (error) return toast.error(error)

    setIsSubmitting(true)

    try {
      const payload = buildPayload("")

    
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
  



  // ───────────────── UI ─────────────────
return (
  <div className="p-4 space-y-4">

    {/* SEARCH SCREEN */}
    {!isSelected && (
      <Card>
        <CardHeader>
          <CardTitle>Search Purchase Order / Supplier</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="w-[400px] relative bg-white text-black border border-gray-300">
            <Input
              placeholder="Search PO or Supplier..."
              value={searchText}
              onChange={(e) => handleGlobalSearch(e.target.value)}
            />

            {showSearchDropdown && (
              <div className="absolute w-full bg-white border text-black z-[999] shadow-lg">
                {searchResults.length === 0 ? (
                  <div className="p-2 text-gray-500">No results found</div>
                ) : (
                  searchResults.map((r, i) => (
                    <div
                      key={i}
                      className="p-2 hover:bg-gray-200 cursor-pointer"
                      onMouseDown={() => handleSelect(r)}
                    >
                      {r.label} ({r.type})
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    )}

    {/* MAIN FORM */}
    {isSelected && (
      <>
        {/* CHANGE SELECTION */}
        <Button
            variant="outline"
            className="border border-black text-black bg-white hover:bg-gray-100"
            onClick={() => {
              setIsSelected(false)
              setSearchText('')
              setItems([
                {
                  item_code: '',
                  item_name: '',
                  ordered_qty: '',
                  received_qty: ''
                }
              ])
              setShowSearchDropdown(false)
              setSearchResults([])
            }}
          >
            ← Change Selection
        </Button>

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

            <div className="col-span-3 flex items-center gap-2">
              <input
                type="checkbox"
                checked={hasPO}
                onChange={(e) => setHasPO(e.target.checked)}
              />
              Has PO
            </div>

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

            <Input
              className="col-span-3 bg-white text-black border border-gray-300"
              placeholder="Supplier"
              value={supplierQuery}
              disabled={hasPO}
              onChange={(e) => handleSupplierSearch(e.target.value)}
            />

            <Input
              className="col-span-3 bg-white text-black border border-gray-300"
              placeholder="Delivery Note"
              value={deliveryNote}
              onChange={(e) => setDeliveryNote(e.target.value)}
            />

            <Input
              className="col-span-3 bg-white text-black border border-gray-300"
              placeholder="Invoice No"
              value={invoiceNo}
              onChange={(e) => setInvoiceNo(e.target.value)}
            />

            <input
              type="date"
              className="col-span-3 bg-white text-black border border-gray-300"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
            />
          </div>
        </div>
        <div className="grid grid-cols-12 gap-3 mt-3">

  <Input
    className="col-span-3 bg-white text-black"
    placeholder="Vehicle Number"
    value={vehicleNo}
    onChange={(e) => setVehicleNo(e.target.value)}
  />

  <Input
    className="col-span-3 bg-white text-black"
    placeholder="Driver Name"
    value={driverName}
    onChange={(e) => setDriverName(e.target.value)}
  />

  <Input
    className="col-span-3 bg-white text-black"
    placeholder="Contact"
    value={contact}
    onChange={(e) => setContact(e.target.value)}
  />

</div>
        {/* ITEMS */}
        <Card>
          <CardHeader><CardTitle>Items</CardTitle></CardHeader>
          <CardContent>
            <div className="grid grid-cols-12 gap-2 mb-2 text-sm font-semibold text-gray-700">
              <div className="col-span-5">Item</div>
              <div className="col-span-3 text-center">Ordered Qty</div>
              <div className="col-span-2 text-center">Received Qty</div>
            </div>

  {items.map((item, i) => (
  <div key={i} className="grid grid-cols-12 gap-2 mb-2 items-center">

    {/* ITEM */}
    <Input
      className="col-span-5 bg-white text-black"
      value={item.item_code}
      disabled
    />

    {/* ORDERED QTY (SMALL) */}
    <Input
      className="col-span-3 bg-gray-100 text-black text-center"
      value={item.ordered_qty}
      disabled
    />

    {/* RECEIVED QTY (SMALL BOX) */}
    <Input
      className="col-span-2 bg-white text-black text-center"
      type="text"
      inputMode="numeric"
      value={item.received_qty}
      onChange={(e) => {
        const val = Number(e.target.value)
        if (val > Number(item.ordered_qty)) return
        handleItemChange(i, 'received_qty', e.target.value)
      }}
    />

  </div>
))}

            
          </CardContent>
        </Card>

       
        

       <div className="space-y-1 mt-3">
          <Label>Remarks</Label>
          <textarea
            className="w-full max-w-md border border-black rounded-md px-3 py-2 text-black"
            rows={3}
            placeholder="Enter remarks..."
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
          />
        </div> 

        

        <Button onClick={handleSubmit} disabled={isSubmitting}>
          {isSubmitting ? "Submitting..." : "SAVE & SUBMIT"}
        </Button>
      </>
    )}
  </div>
)
}