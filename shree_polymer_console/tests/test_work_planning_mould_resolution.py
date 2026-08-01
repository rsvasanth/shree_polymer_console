import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import _resolve_work_planning_mould_spec


class TestWorkPlanningMouldResolution(FrappeTestCase):
    def setUp(self):
        self.mould_ref = "TEST-WP-MOULD-ASSET"
        self.produced_item = "TEST-WP-FG"
        self.naming_id = "TEST-WP-MOULD-PMD"

        frappe.db.delete("Console Product Mould Definition", {"mould_ref": self.mould_ref})
        frappe.db.delete("Console Product Mould Definition", {"naming_id": self.naming_id})
        frappe.db.commit()

    def tearDown(self):
        frappe.db.delete("Console Product Mould Definition", {"mould_ref": self.mould_ref})
        frappe.db.delete("Console Product Mould Definition", {"naming_id": self.naming_id})
        frappe.db.commit()

    def test_resolves_pmd_by_spp_ref(self):
        # Product Mould Definition is the sole master (Console Mould Specification
        # retired). The resolver returns the PMD row; .naming_id carries the legacy
        # Mould-Spec-style identifier that Legacy Work Planning validates against.
        pmd = frappe.get_doc(
            {
                "doctype": "Console Product Mould Definition",
                "naming_id": self.naming_id,
                "mould_ref": self.mould_ref,
                "spp_ref": self.produced_item,
                "ops_name": self.naming_id,
                "is_active": 1,
                "cure_time": 120,
                "noof_cavities": "144",
            }
        ).insert(ignore_permissions=True)

        spec = _resolve_work_planning_mould_spec(self.mould_ref, self.produced_item)

        self.assertTrue(spec)
        self.assertEqual(spec.name, pmd.name)
        self.assertEqual(spec.naming_id, self.naming_id)
        self.assertEqual(spec.spp_ref, self.produced_item)
