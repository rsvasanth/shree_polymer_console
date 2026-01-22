# DCR Sample Data for Testing

The following sample data has been seeded to your environment for end-to-end testing of the DCR Workflow.

## Process Template
- **Process Code:** `DCR-RECEIPT-01`
- **Template Name:** `Delivery Challan Receipt`
- **Steps:**
  1. **Select Warehouse:** Uses a dropdown (Select) to choose from available warehouses.
  2. **Scan Items:** A table to record items received.

## Sample Warehouses
- `DCR Store`
- `Production Floor`
- `Quality Inspection`

## Sample Items (Available for scanning)
- `RM-POLY-001` (Polymer Grade A)
- `RM-CHEM-002` (Chemical Catalyst)

---

### How to Test
1. Log in to the Console: **http://smartscreen.local:8081**
2. In the Sidebar, navigation to **Operations > DCR Receipt** should show this process if filtered correctly, or you can verify the template in the backend `Console Process Template` list.
3. Start the workflow and follow the steps.
