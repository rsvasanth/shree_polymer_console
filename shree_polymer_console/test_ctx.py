import frappe
from shree_polymer_console.shree_polymer_console.api import get_lot_stock_context

def execute():
    res = get_lot_stock_context(scan="P26F27Y04", process_code="U1_RECEIVE")
    print("Result:", res)
