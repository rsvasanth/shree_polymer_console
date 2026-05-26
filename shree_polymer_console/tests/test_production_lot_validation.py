import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import (
    create_local_spp_qc_inspection,
    validate_lot_number,
)


class TestProductionLotValidation(FrappeTestCase):
    def setUp(self):
        self.lot_no = "TEST-LOT-MPE-001"
        self.item = "TEST-MPE-ITEM"
        self.compound = "TEST-MPE-COMPOUND"
        self.mould = "TEST-MPE-MOULD"
        self.spec = "TEST-MPE-SPEC"
        self.workstation = "TEST-MPE-WS"
        self.bbi_ref = "TEST-MPE-BBI-REF"

        frappe.db.delete("Console SPP QC Inspection", {"reference_id": "TEST-QC-REF"})
        frappe.db.delete("Console Blank Bin Issue", {"reference_id": self.bbi_ref})
        frappe.db.delete("Console Work Plan Item", {"lot_number": self.lot_no})
        frappe.db.delete("Console Mould Specification", {"name": self.spec})
        frappe.db.delete("Console Item", {"name": ["in", [self.item, self.compound]]})
        frappe.db.delete("Console Asset", {"name": self.mould})
        frappe.db.delete("Console Workstation", {"name": self.workstation})
        frappe.db.commit()

        for item_code in (self.item, self.compound):
            frappe.get_doc(
                {
                    "doctype": "Console Item",
                    "item_code": item_code,
                    "item_name": item_code,
                }
            ).insert(ignore_permissions=True)

        frappe.get_doc(
            {
                "doctype": "Console Asset",
                "name": self.mould,
                "asset_name": self.mould,
                "item_code": self.item,
            }
        ).insert(ignore_permissions=True)
        frappe.get_doc(
            {
                "doctype": "Console Workstation",
                "name": self.workstation,
                "workstation_name": self.workstation,
                "is_active": 1,
            }
        ).insert(ignore_permissions=True)
        frappe.get_doc(
            {
                "doctype": "Console Mould Specification",
                "name": self.spec,
                "naming_id": self.spec,
                "mould_ref": self.mould,
                "spp_ref": self.item,
                "compound_code": self.compound,
                "one_no_qty_equal_kgs": 0.05,
                "is_active": 1,
            }
        ).insert(ignore_permissions=True)
        frappe.get_doc(
            {
                "doctype": "Console Work Plan Item",
                "parent": "TEST-WP-MPE",
                "parenttype": "Console Work Planning",
                "parentfield": "items",
                "item": self.item,
                "work_station": self.workstation,
                "mould": self.mould,
                "job_card": "OPS-JOB-TEST",
                "lot_number": self.lot_no,
            }
        ).insert(ignore_permissions=True, ignore_links=True, ignore_mandatory=True)
        frappe.get_doc(
            {
                "doctype": "Console Blank Bin Issue",
                "reference_id": self.bbi_ref,
                "scan_production_lot": self.lot_no,
                "scan_bin": "TEST-BIN",
                "job_card": "OPS-JOB-TEST",
                "production_item": self.item,
                "compound": self.compound,
                "spp_batch_number": "TEST-BATCH",
                "qty": 4.2,
                "items": [
                    {
                        "job_card": "OPS-JOB-TEST",
                        "production_item": self.item,
                        "compound": self.compound,
                        "spp_batch_number": "TEST-BATCH",
                        "qty": 4.2,
                    }
                ],
            }
        ).insert(ignore_permissions=True, ignore_links=True, ignore_mandatory=True)
        frappe.db.commit()

    def tearDown(self):
        frappe.db.delete("Console SPP QC Inspection", {"reference_id": "TEST-QC-REF"})
        frappe.db.delete("Console Blank Bin Issue", {"reference_id": self.bbi_ref})
        frappe.db.delete("Console Work Plan Item", {"lot_number": self.lot_no})
        frappe.db.delete("Console Mould Specification", {"name": self.spec})
        frappe.db.delete("Console Asset", {"name": self.mould})
        frappe.db.delete("Console Workstation", {"name": self.workstation})
        frappe.db.delete("Console Item", {"name": ["in", [self.item, self.compound]]})
        frappe.db.commit()

    def test_validate_lot_number_uses_console_work_plan_and_bbi(self):
        result = validate_lot_number(self.lot_no)

        self.assertTrue(result.get("ok"), result)
        self.assertEqual(result["job_card"], "OPS-JOB-TEST")
        self.assertEqual(result["production_item"], self.item)
        self.assertEqual(result["mould_reference"], self.mould)
        self.assertEqual(result["compound"], self.compound)
        self.assertEqual(result["spp_batch_number"], "TEST-BATCH")
        self.assertEqual(result["one_no_qty_equal_kgs"], 0.05)

    def test_spp_qc_local_create_normalizes_dash_payload(self):
        docname = create_local_spp_qc_inspection(
            {
                "context": {
                    "metadata": {"process_code": "LINE_INSPECTION"},
                    "inspection_type": "LINE_INSPECTION",
                    "lot_no": self.lot_no,
                    "operator_id": "TEST-INSPECTOR",
                    "operator_name": "Test Inspector",
                    "production_item": self.item,
                    "mould": self.mould,
                    "workstation": self.workstation,
                    "items": [{"defect_type": "FLOW", "rejected_nos": "3", "rejected_kg": "0.150"}],
                }
            },
            "TEST-QC-REF",
        )

        doc = frappe.get_doc("Console SPP QC Inspection", docname)
        self.assertEqual(doc.inspection_type, "Line Inspection")
        self.assertEqual(doc.process_code, "LINE_INSPECTION")
        self.assertEqual(doc.inspector_code, "TEST-INSPECTOR")
        self.assertEqual(doc.product_ref_no, self.item)
        self.assertEqual(doc.mould_reference, self.mould)
        self.assertEqual(doc.items[0].rejected_qty, 3)
        self.assertEqual(doc.items[0].rejected_qty_kg, 0.150)
