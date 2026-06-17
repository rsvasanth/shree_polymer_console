# Copyright (c) 2026, Shree Polymer Products and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document


class ConsoleProductMouldDefinition(Document):
    """Per-product (optionally per-mould) ordered list of finishing operations.

    The BOM lists every operation a product *could* go through; this definition
    is the actual subset performed to convert it from P (semi-finished) to F
    (finished). At PDIR, dummy job cards are passed for any BOM operation NOT
    listed here so the Work Order can close.

    Keying: primary key is `product`. A row with `mould` blank is the default
    for ALL moulds of that product; a row with a specific `mould` overrides the
    default for just that mould. Resolution prefers the mould-specific row.
    """

    def validate(self):
        self._guard_unique_product_mould()
        self._guard_no_terminal_steps()

    def _guard_unique_product_mould(self):
        """At most one definition per (product, mould) — including the
        product-level default (mould blank)."""
        existing = frappe.db.get_value(
            "Console Product Mould Definition",
            {
                "product": self.product,
                "mould": self.mould or "",
                "name": ["!=", self.name],
            },
            "name",
        )
        if existing:
            scope = f"mould {self.mould}" if self.mould else "all moulds (default)"
            frappe.throw(
                f"A Product Mould Definition already exists for product "
                f"{self.product} / {scope}: {existing}"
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


def resolve_definition(product, mould=None):
    """Return the effective Product Mould Definition for a (product, mould).

    Prefers a mould-specific row; falls back to the product-level default
    (mould blank). Returns the document name or None.
    """
    if not product:
        return None

    if mould:
        specific = frappe.db.get_value(
            "Console Product Mould Definition",
            {"product": product, "mould": mould, "is_active": 1},
            "name",
        )
        if specific:
            return specific

    return frappe.db.get_value(
        "Console Product Mould Definition",
        {"product": product, "mould": ["in", ["", None]], "is_active": 1},
        "name",
    )


@frappe.whitelist()
def get_finishing_operations(product, mould=None):
    """Dash helper: resolve the definition and return its ordered operation list
    plus the customer-inspection gate config.

    Returns {ok, definition, operations: [...], requires_customer_inspection,
    customer, customer_qc_template} or {ok: False, error}.
    """
    name = resolve_definition(product, mould)
    if not name:
        return {
            "ok": False,
            "error": f"No Product Mould Definition for product {product}"
            + (f" / mould {mould}" if mould else ""),
        }

    doc = frappe.get_doc("Console Product Mould Definition", name)
    return {
        "ok": True,
        "definition": doc.name,
        "operations": [
            {"operation": r.operation, "is_mandatory": r.is_mandatory, "notes": r.notes}
            for r in doc.operations
        ],
        "requires_customer_inspection": doc.requires_customer_inspection,
        "customer": doc.customer,
        "customer_qc_template": doc.customer_qc_template,
    }
