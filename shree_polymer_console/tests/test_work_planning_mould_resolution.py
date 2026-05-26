import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import _resolve_work_planning_mould_spec


class TestWorkPlanningMouldResolution(FrappeTestCase):
    def setUp(self):
        self.mould_ref = "TEST-WP-MOULD-ASSET"
        self.produced_item = "TEST-WP-FG"
        self.compound = "TEST-WP-COMPOUND"
        self.spec_name = "TEST-WP-MOULD-SPEC"

        frappe.db.delete("Console Mould Specification", {"mould_ref": self.mould_ref})
        frappe.db.delete("Console Mould Specification", {"name": self.spec_name})
        frappe.db.commit()

    def tearDown(self):
        frappe.db.delete("Console Mould Specification", {"mould_ref": self.mould_ref})
        frappe.db.delete("Console Mould Specification", {"name": self.spec_name})
        frappe.db.commit()

    def test_resolves_by_spp_ref_not_compound_code(self):
        frappe.get_doc(
            {
                "doctype": "Console Mould Specification",
                "name": self.spec_name,
                "naming_id": self.spec_name,
                "mould_ref": self.mould_ref,
                "compound_code": self.compound,
                "spp_ref": self.produced_item,
                "ops_name": self.spec_name,
                "is_active": 1,
                "cure_time": 120,
                "noof_cavities": "144",
            }
        ).insert(ignore_permissions=True)

        spec = _resolve_work_planning_mould_spec(self.mould_ref, self.produced_item)

        self.assertTrue(spec)
        self.assertEqual(spec.name, self.spec_name)
        self.assertEqual(spec.ops_name, self.spec_name)
        self.assertEqual(spec.spp_ref, self.produced_item)
