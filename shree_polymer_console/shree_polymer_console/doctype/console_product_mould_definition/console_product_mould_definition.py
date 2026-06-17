# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document


class ConsoleProductMouldDefinition(Document):
    """Per-mould definition — the evolution (superset) of Mould Specification.

    Carries every moulding parameter Mould Specification holds (cavities, cure
    time, piece/blank weights, blank specifications) PLUS the ordered finishing
    operations (P -> F route) and a pre-pickup customer-inspection gate.

    Keyed by mould (one definition per mould), exactly like Mould Specification.
    The finishing flow scans a batch, resolves the mould it was produced from,
    and reads this definition for the operation route + customer gate.

    Cut-over note: this supersedes Console Mould Specification, but the existing
    consumers (MPE shell weight, Nos<->Kg conversion, inspection piece-weight)
    still read Mould Specification for now. Repointing them is a separate step.
    """

    def validate(self):
        self._guard_unique_mould()
        self._guard_no_terminal_steps()

    def _guard_unique_mould(self):
        """At most one definition per mould."""
        if not self.mould_ref:
            return
        existing = frappe.db.get_value(
            "Console Product Mould Definition",
            {"mould_ref": self.mould_ref, "name": ["!=", self.name]},
            "name",
        )
        if existing:
            frappe.throw(
                f"A Product Mould Definition already exists for mould "
                f"{self.mould_ref}: {existing}"
            )

    def _guard_no_terminal_steps(self):
        """Final Visual Inspection and PDIR are fixed terminal steps appended by
        the finishing flow — they must never be listed as variable operations."""
        terminal = {"final visual inspection", "pdir"}
        for row in (self.operations or []):
            if (row.operation or "").strip().lower() in terminal:
                frappe.throw(
                    f"'{row.operation}' is a fixed terminal step and must not be "
                    f"listed in the operations table — it is appended automatically."
                )


def resolve_definition(mould_ref):
    """Return the active Product Mould Definition for a mould, or None."""
    if not mould_ref:
        return None
    return frappe.db.get_value(
        "Console Product Mould Definition",
        {"mould_ref": mould_ref, "is_active": 1},
        "name",
    )


@frappe.whitelist()
def get_finishing_operations(mould_ref):
    """Dash helper: resolve the definition for a mould and return its ordered
    operation list plus the customer-inspection gate config.

    Returns {ok, definition, product, operations: [...],
    requires_customer_inspection, customer, customer_qc_template} or
    {ok: False, error}.
    """
    name = resolve_definition(mould_ref)
    if not name:
        return {"ok": False, "error": f"No Product Mould Definition for mould {mould_ref}"}

    doc = frappe.get_doc("Console Product Mould Definition", name)
    return {
        "ok": True,
        "definition": doc.name,
        "product": doc.spp_ref,
        "operations": [
            {"operation": r.operation, "is_mandatory": r.is_mandatory, "notes": r.notes}
            for r in doc.operations
        ],
        "requires_customer_inspection": doc.requires_customer_inspection,
        "customer": doc.customer,
        "customer_qc_template": doc.customer_qc_template,
    }
