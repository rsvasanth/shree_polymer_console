# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document


class ConsoleProductMouldDefinition(Document):
    """Per-mould definition — the evolution (superset) of Mould Specification.

    Carries every moulding parameter Mould Specification holds (cavities, cure
    time, piece/blank weights, blank specifications) PLUS the ordered finishing
    operations (P -> F route).

    Operations vocabulary is constrained to the F-item's active BOM operations.
    The F-item is resolved by reverse-BOM lookup of this PMD's product (spp_ref):
    find a Console BOM where the BOM's parent item starts with 'F' AND has a
    BOM Item row whose item_code matches spp_ref. The customer-inspection gate
    lives PER OPERATION (on the child row), not on the parent — different ops
    can require different customer templates, or none.

    Keyed by mould (one definition per mould), exactly like Mould Specification.
    The finishing flow scans a batch, resolves the mould it was produced from,
    and reads this definition for the operation route + per-op customer gate.

    Cut-over note: this supersedes Console Mould Specification. The weight and
    mould-resolution consumers (MPE shell weight, Nos<->Kg conversion, inspection
    piece-weight, available-moulds, work-planning mould id, JC label snapshot)
    now read this doctype exclusively — Console Mould Specification is retired
    from all business logic. Remaining: retire the Ops->Console Mould Spec mirror
    + seeders, and add `compound` to the PMD sync for the JC label.
    """

    def validate(self):
        # This doctype is a passive MIRROR of the Ops Product Mould Definition
        # (written by the Ops->Console master sync). Ops already enforced the
        # business rules at the source, and Console's dependent data (the F-item
        # BOM) may not be synced yet — so re-validating here would let one PMD's
        # frappe.throw abort the ENTIRE master sync. Skip the business guards for
        # synced writes; keep them for manual creation/edits on Console.
        if self.flags.get("from_sync"):
            return
        self._guard_unique_mould()
        self._guard_no_terminal_steps()
        self._guard_operations_against_f_bom()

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

    def _guard_operations_against_f_bom(self):
        """Each operations row must reference an operation present in the F-item's
        active BOM (the operation field is Data — the constraint is enforced here)."""
        if not (self.operations and self.spp_ref):
            return
        f_item = resolve_f_item_via_bom(self.spp_ref)
        if not f_item:
            # Treat the missing F-BOM as a soft warning, not a hard block, when there
            # are no operations to validate. With operations present, refuse.
            frappe.throw(
                f"Cannot validate operations: no F-item BOM found for product "
                f"{self.spp_ref}. Expected an active Console BOM where the parent "
                f"item starts with 'F' and has {self.spp_ref} as a BOM Item."
            )
        allowed = set(f_bom_operations(f_item))
        if not allowed:
            frappe.throw(
                f"F-item BOM for {f_item} has no operations defined; cannot "
                f"validate this PMD's operations."
            )
        for row in self.operations:
            op = (row.operation or "").strip()
            if not op:
                continue
            if op not in allowed:
                frappe.throw(
                    f"Operation '{op}' is not in the F-item BOM for {f_item}. "
                    f"Allowed: {', '.join(sorted(allowed))}."
                )


# ---------------------------------------------------------------------------
# F-item + F-BOM resolution helpers (option A: reverse-BOM lookup of T-item)
# ---------------------------------------------------------------------------

def resolve_f_item_via_bom(t_item):
    """Reverse-BOM lookup: given a T-item (PMD.spp_ref), find the F-item.

    A Console BOM where the parent `item` starts with 'F' AND has a child
    Console BOM Item row with item_code == t_item, restricted to active BOMs.
    Returns the F-item code or None.
    """
    if not t_item:
        return None
    rows = frappe.db.sql(
        """SELECT B.item AS f_item
           FROM `tabConsole BOM` B
           JOIN `tabConsole BOM Item` BI ON BI.parent = B.name
           WHERE BI.item_code = %s
             AND COALESCE(B.is_active_bom, 0) = 1
             AND B.item LIKE 'F%%'
           ORDER BY B.modified DESC
           LIMIT 1""",
        (t_item,),
        as_dict=True,
    )
    return rows[0].f_item if rows else None


def f_bom_operations(f_item):
    """Distinct active operations recorded on the F-item's Console BOM rows.

    Console BOM stores the operation as a flat Data field at parent level (one
    Console BOM row per item/operation combo), so 'all operations for an F-item'
    = the distinct operation values across that F-item's active BOM rows.
    """
    if not f_item:
        return []
    rows = frappe.db.sql(
        """SELECT DISTINCT operation
           FROM `tabConsole BOM`
           WHERE item = %s
             AND COALESCE(is_active_bom, 0) = 1
             AND operation IS NOT NULL
             AND operation != ''""",
        (f_item,),
        as_dict=True,
    )
    return [r["operation"] for r in rows]


# ---------------------------------------------------------------------------
# Resolver + Dash helper
# ---------------------------------------------------------------------------

def resolve_definition(mould_ref):
    """Return the active Product Mould Definition for a mould, or None.

    Callers pass the mould under two naming forms:
      - the Ops Asset ID that keys PMD.mould_ref   (e.g. "ACC-ASS-2023-00007")
      - the human mould name stored in PMD.mould_item_name (e.g. "TI-4012-A"),
        which is what Console MPE.mould_reference / the finishing screens carry
        (live: Product Pickup on lot 26G17Z10-3 sent "TI-4012-A" and got
        "No Product Mould Definition for mould TI-4012-A" while PMD 6972
        existed with mould_ref=ACC-ASS-2023-00007, mould_item_name=TI-4012-A).
    Try both, then a base-name prefix match (mould names may carry a spec
    suffix: 'MLD-5044-E' vs 'MLD-5044-E-T5044' — the piece-kg resolver trap).
    """
    if not mould_ref:
        return None
    filters_chain = [
        {"mould_ref": mould_ref, "is_active": 1},
        {"mould_item_name": mould_ref, "is_active": 1},
        {"mould_item_name": ["like", f"{mould_ref}-%"], "is_active": 1},
    ]
    for filters in filters_chain:
        name = frappe.db.get_value(
            "Console Product Mould Definition", filters, "name",
            order_by="modified desc",
        )
        if name:
            return name
    return None


@frappe.whitelist()
def get_finishing_operations(mould_ref):
    """Dash helper: resolve the definition for a mould and return its ordered
    operation list. The customer-inspection gate is now PER OPERATION (the child
    row carries `requires_customer_inspection` + `qc_template`).

    Returns {ok, definition, product, f_item, operations: [{operation, is_mandatory,
    notes, requires_customer_inspection, qc_template}, ...]} or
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
        "f_item": resolve_f_item_via_bom(doc.spp_ref),
        "operations": [
            {
                "operation": r.operation,
                "is_mandatory": r.is_mandatory,
                "notes": r.notes,
                "requires_customer_inspection": r.requires_customer_inspection,
                "qc_template": r.qc_template,
            }
            for r in doc.operations
        ],
    }


@frappe.whitelist()
def get_f_bom_operations_for_mould(mould_ref):
    """Dash picker source: the operations the picker should offer for a PMD.

    Resolves mould -> PMD -> product -> F-item -> F-BOM operations.
    Returns {ok, f_item, operations: [...]}.
    """
    name = resolve_definition(mould_ref)
    if not name:
        return {"ok": False, "error": f"No PMD for mould {mould_ref}"}
    spp = frappe.db.get_value("Console Product Mould Definition", name, "spp_ref")
    f_item = resolve_f_item_via_bom(spp)
    if not f_item:
        return {"ok": False, "error": f"No F-item BOM found for product {spp}"}
    return {"ok": True, "f_item": f_item, "operations": f_bom_operations(f_item)}
