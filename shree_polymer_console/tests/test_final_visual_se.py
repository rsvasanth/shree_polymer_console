import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import (
    _normalise_final_visual_payload, _create_lot_resource_tags)


class TestFinalVisualSE(FrappeTestCase):
    def _p(self, **o):
        p = {"metadata": {"process_code": "QUALITY_CONTROL"}, "reference_id": "FV-TEST",
             "inspection_type": "Final Visual Inspection", "lot_no": "26B25Y12-1",
             "product_ref_no": "P3403", "batch_no": "P26B25Y12-1", "total_rejected_qty": 4,
             "operations": [{"operation_type": "ID Trimming", "operator_id": "E1", "qty": 100},
                            {"operation_type": "OD Trimming", "operator_id": "E2", "qty": 100},
                            {"operation_type": "Post Curing", "operator_id": "E3", "qty": 100}]}
        p.update(o); return p

    def test_rejection_se(self):
        p = _normalise_final_visual_payload(self._p())
        items = p["final_visual_se"]["items"]
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["item_code"], "P3403")
        self.assertEqual(items[0]["batch_no"], "P26B25Y12-1")
        self.assertEqual(items[0]["t_warehouse"], "F1 - Rejection - SPP")
        self.assertEqual(items[0]["uom"], "Nos")
        self.assertEqual(float(items[0]["qty"]), 4.0)
        self.assertEqual(p["has_final_rejection"], 1)

    def test_no_rejection_omits(self):
        p = _normalise_final_visual_payload(self._p(total_rejected_qty=0))
        self.assertEqual(len(p["final_visual_se"]["items"]), 0)
        self.assertEqual(p["has_final_rejection"], 0)

    def test_default_source_warehouse(self):
        p = _normalise_final_visual_payload(self._p())
        self.assertEqual(p["final_visual_se"]["items"][0]["s_warehouse"], "Unit-2 Store - SPP")

    def test_location_aware_source(self):
        # Finishing at Unit-1: reject out of the lot's actual warehouse.
        p = _normalise_final_visual_payload(self._p(warehouse="Unit-1 Store - SPP"))
        self.assertEqual(p["final_visual_se"]["items"][0]["s_warehouse"], "Unit-1 Store - SPP")

    def test_resource_tags_created(self):
        if not frappe.db.exists("DocType", "Console Lot Resource Tagging"):
            self.skipTest("doctype not installed")
        ref = "FV-TAGS-TEST"
        frappe.db.delete("Console Lot Resource Tagging", {"reference_id": ref})
        _create_lot_resource_tags({"context": self._p(reference_id=ref)}, ref)
        tags = frappe.get_all("Console Lot Resource Tagging", filters={"reference_id": ref},
                              fields=["operation_type", "operator_id", "qty"])
        self.assertEqual(len(tags), 3)
        self.assertEqual({t.operation_type for t in tags}, {"ID Trimming", "OD Trimming", "Post Curing"})
