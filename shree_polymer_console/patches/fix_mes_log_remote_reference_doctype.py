"""Fix the 'View in MES Log' link on the Console transactions/history page.

Console Transaction Log rows stored remote_reference_doctype = "Shree Polymer
MES Log", which is not a real doctype — the Ops doctype is "MES Transaction
Log". The History page builds the remote URL as
{site_url}/app/{slugified-doctype}/{name}, so the wrong name produced a 404.

Backfill existing rows to the correct doctype name so old logs' links work.
New rows are written correctly by the code fix in api.py.
"""

import frappe


def execute():
    frappe.db.sql(
        """UPDATE `tabConsole Transaction Log`
           SET remote_reference_doctype = 'MES Transaction Log'
           WHERE remote_reference_doctype = 'Shree Polymer MES Log'"""
    )
    frappe.db.commit()
