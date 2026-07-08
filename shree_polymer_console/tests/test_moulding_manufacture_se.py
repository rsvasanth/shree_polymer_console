"""Phase 2b — structural test for the Ops Moulding Manufacture Stock Entry.

Verifies build_transaction_payload assembles a real bin-by-bin Manufacture
Stock Entry from batch_details (one compound consume row per batch from the
single source warehouse + the moulded FG produce row), stages the balance-bin
carry-forward, and omits the SE at zero produced qty. (Actual Ops posting is
tuned with live stock.)
"""

import json

import frappe
from frappe.tests.utils import FrappeTestCase

from shree_polymer_console.shree_polymer_console.api import build_transaction_payload

_BATCH_DETAILS = [
    {"bin": "BLB -00092", "compound": "C_4910", "spp_batch_number": "26C18X23-1",
     "batch_no__": "C_4910/26/05/16/001", "qty": 4.335, "consumed__qty": 4.172,
     "balance__qty": 0.163, "is__consumed": 1},
    {"bin": "BLB -00003", "compound": "C_4910", "spp_batch_number": "26C18X23-1",
     "batch_no__": "C_4910/26/05/16/001", "qty": 4.79, "consumed__qty": 3.803,
     "balance__qty": 0.84, "is__consumed": 1, "is_balance_bin": 1},
]


def _mpe_payload(weight, with_bins=True):
    return {
        "metadata": {"process_code": "MOULDING_PRODUCTION_ENTRY"},
        "reference_id": "MPE-TEST",
        "scan_lot_number": "MPE-TEST-LOT",
        "production_item": "T5071",
        "compound": "C_4910",
        "weight": weight,
        "batch_details": json.dumps(_BATCH_DETAILS) if with_bins else "[]",
    }


class TestMouldingManufactureSE(FrappeTestCase):
    def setUp(self):
        if not frappe.db.exists("Console Process Template", "MOULDING_PRODUCTION_ENTRY"):
            self.skipTest("MOULDING_PRODUCTION_ENTRY template not seeded on this site")

    def _se_step(self, tx):
        return next((s for s in tx.get("sequence", [])
                     if s.get("step_id") == "ops_moulding_stock_entry"), None)

    def test_bin_consumption_and_fg_rows(self):
        tx = build_transaction_payload(_mpe_payload(12.568), target_system="Ops")
        step = self._se_step(tx)
        self.assertIsNotNone(step, "Manufacture SE step missing")
        p = step["params"]
        self.assertEqual(p.get("stock_entry_type"), "Manufacture")
        self.assertTrue(p.get("__submit"))
        items = p.get("items")
        self.assertEqual(len(items), 2)  # 1 aggregated consume + 1 FG

        consume = next(i for i in items if not i.get("is_finished_item"))
        self.assertEqual(consume["item_code"], "C_4910")
        self.assertEqual(consume["s_warehouse"], "Sheeting - SPP")
        self.assertEqual(consume["batch_no"], "C_4910/26/05/16/001")
        self.assertEqual(round(float(consume["qty"]), 3), 7.975)  # 4.172 + 3.803

        fg = next(i for i in items if i.get("is_finished_item"))
        self.assertEqual(fg["item_code"], "T5071")
        self.assertEqual(fg["t_warehouse"], "F1 - Moulded - SPP")
        self.assertEqual(float(fg["qty"]), 12.568)

    def test_balance_updates_staged(self):
        tx = build_transaction_payload(_mpe_payload(12.568), target_system="Ops")
        updates = {u["bin"]: u for u in tx["context"].get("bin_balance_updates")}
        self.assertEqual(len(updates), 2)
        # normal bin vs already-balance bin are distinguished
        self.assertEqual(updates["BLB -00092"]["is_balance_bin"], 0)
        self.assertEqual(updates["BLB -00003"]["is_balance_bin"], 1)
        self.assertEqual(updates["BLB -00003"]["balance_qty"], 0.84)

    def test_zero_qty_omits_se(self):
        tx = build_transaction_payload(_mpe_payload(0), target_system="Ops")
        self.assertIsNone(self._se_step(tx), "SE must not be built when produced qty is zero")

    def test_warehouses_are_template_driven(self):
        # Prove the SE warehouses come from the template warehouses[], not the
        # Python constants: repoint the template rows and the normaliser follows.
        from shree_polymer_console.shree_polymer_console.api import _normalise_moulding_production_payload
        tmpl = frappe.get_doc("Console Process Template", "MOULDING_PRODUCTION_ENTRY")
        src = next((w for w in tmpl.warehouses if w.purpose == "Source"), None)
        tgt = next((w for w in tmpl.warehouses if w.purpose == "Target"), None)
        self.assertIsNotNone(src)
        self.assertIsNotNone(tgt)
        src.db_set("ops_warehouse", "Unit-2 Store - SPP")
        tgt.db_set("ops_warehouse", "Finished Goods - SPP")
        p = _normalise_moulding_production_payload(_mpe_payload(5.0))
        se = p["manufacture_se"]
        self.assertEqual(se["source_warehouse"], "Unit-2 Store - SPP")
        self.assertEqual(se["fg_warehouse"], "Finished Goods - SPP")
        consume = next(i for i in se["items"] if not i.get("is_finished_item"))
        self.assertEqual(consume["s_warehouse"], "Unit-2 Store - SPP")

    def test_bin_lifecycle_fires_on_submit_not_create(self):
        frappe.db.delete("Console Item Bin Mapping", {"blanking__bin": "BLB-SUBTEST"})
        frappe.get_doc({"doctype": "Console Item Bin Mapping", "blanking__bin": "BLB-SUBTEST",
                        "spp_batch_number": "SB", "compound": "C_X", "mat": "T_X",
                        "qty": 4.0, "is_retired": 0}).insert(ignore_permissions=True, ignore_links=True)

        snap = {"context": {"bin_balance_updates": [
            {"bin": "BLB-SUBTEST", "spp_batch_number": "SB", "balance_qty": 0, "is_balance_bin": 0}]}}
        mpe = frappe.new_doc("Console Moulding Production Entry")
        mpe.flags.from_local_cache = True
        mpe.update({"scan_lot_number": "SUB-LOT", "reference_id": "SUB-REF", "weight": 1,
                    "moulding_date": frappe.utils.nowdate(), "job_card": "X", "compound": "C",
                    "number_of_lifts": 1, "operator": "X", "payload_snapshot": json.dumps(snap)})
        mpe.insert(ignore_permissions=True, ignore_links=True)

        # create did NOT retire (no premature bin write)
        self.assertEqual(frappe.db.get_value("Console Item Bin Mapping",
                         {"blanking__bin": "BLB-SUBTEST"}, "is_retired"), 0)

        mpe.flags.from_local_cache = True
        mpe.flags.ignore_links = True
        mpe.flags.ignore_mandatory = True
        mpe.submit()

        # submit-success DID retire (legacy on_submit parity)
        self.assertEqual(frappe.db.get_value("Console Item Bin Mapping",
                         {"blanking__bin": "BLB-SUBTEST"}, "is_retired"), 1)
        frappe.db.delete("Console Item Bin Mapping", {"blanking__bin": "BLB-SUBTEST"})

    def test_empty_bin_asset_movement_excludes_balance_bins(self):
        bd = [
            {"bin": "BLB-A", "compound": "C", "spp_batch_number": "SB", "batch_no__": "B1",
             "consumed__qty": 4.0, "is__consumed": 1},
            {"bin": "BLB-B", "compound": "C", "spp_batch_number": "SB", "batch_no__": "B1",
             "consumed__qty": 3.0, "is__consumed": 1},
            {"bin": "BLB-BAL", "compound": "C", "spp_batch_number": "SB", "batch_no__": "B1",
             "consumed__qty": 2.0, "balance__qty": 1.0, "is__consumed": 1, "is_balance_bin": 1},
        ]
        raw = {"metadata": {"process_code": "MOULDING_PRODUCTION_ENTRY"}, "reference_id": "MPE-AM",
               "scan_lot_number": "MPE-AM-LOT", "production_item": "T-X", "compound": "C",
               "weight": 10.0, "moulding_date": frappe.utils.nowdate(),
               "batch_details": json.dumps(bd)}
        tx = build_transaction_payload(raw, target_system="Ops")
        step = next((s for s in tx.get("sequence", [])
                     if s.get("step_id") == "ops_moulding_bin_return"), None)
        self.assertIsNotNone(step, "bin-return Asset Movement step missing")
        assets = step["params"]["assets"]
        # normal bins move home; the balance bin stays put
        self.assertEqual({a["asset"] for a in assets}, {"BLB-A", "BLB-B"})
        self.assertEqual(assets[0]["source_location"], "Moulding")
        self.assertEqual(assets[0]["target_location"], "Blanking")
        self.assertTrue(step["params"]["__submit"])

    def test_purge_leakage_scrap_split(self):
        bd = [
            {"bin": "BB1", "compound": "C_X", "spp_batch_number": "SB", "batch_no__": "B1",
             "consumed__qty": 4.0, "balance__qty": 0, "is__consumed": 1},
            {"bin": "BB2", "compound": "C_X", "spp_batch_number": "SB", "batch_no__": "B2",
             "consumed__qty": 3.0, "balance__qty": 0, "is__consumed": 1},
        ]
        raw = {"metadata": {"process_code": "MOULDING_PRODUCTION_ENTRY"}, "reference_id": "MPE-PG",
               "scan_lot_number": "MPE-PG-LOT", "production_item": "T-X", "compound": "C_X",
               "weight": 10.0, "purged_compound": 1.0, "compound_leakage": 0.5,
               "batch_details": json.dumps(bd)}
        tx = build_transaction_payload(raw, target_system="Ops")
        items = tx["context"]["manufacture_se"]["items"]
        scrap = [i for i in items if i.get("is_scrap_item")]
        consume = [i for i in items if not i.get("is_finished_item") and not i.get("is_scrap_item")]
        # total purge 1.5 -> one scrap row, batched on the first consumed batch
        self.assertEqual(len(scrap), 1)
        self.assertEqual(float(scrap[0]["qty"]), 1.5)
        self.assertEqual(scrap[0]["batch_no"], "B1")
        # purge deducted first-batch-first: B1 4.0->2.5, B2 3.0 unchanged
        self.assertEqual(sorted(float(c["qty"]) for c in consume), [2.5, 3.0])

    def test_shell_detection_consume_row_and_weight_without_shell(self):
        from shree_polymer_console.shree_polymer_console.api import _moulding_shell
        # Shell is now declared on Console Product Mould Definition (mirror of
        # Ops PMD), not derived from the BOM. The stock pre-check + FIFO batch
        # pick read Console Stock Cache.
        frappe.db.delete("Console Product Mould Definition", {"mould_ref": "TEST-SHELL-MOULD"})
        frappe.db.delete("Console Product Mould Definition", {"mould_ref": "TEST-NOSHELL-MOULD"})
        frappe.db.delete("Console Stock Cache", {"item_code": "TEST-SHELL-ITEM"})

        shell_pmd = frappe.get_doc({
            "doctype": "Console Product Mould Definition",
            "mould_ref": "ACC-ASS-TEST-SHELL", "mould_item_name": "TEST-SHELL-MOULD",
            "spp_ref": "T-SHELLITEM",
            "ops_name": "TEST-SHELL-PMD",
            # Shell now lives in the Production Items + Insert Specification tables.
            "production_items": [
                {"item": "C_X", "item_group": "Compound"},
                {"item": "TEST-SHELL-ITEM", "item_group": "Shell"},
            ],
            "insert_specifications": [
                {"item_code": "TEST-SHELL-ITEM", "item_group": "Shell",
                 "weight": 20, "no_of_piece": 1},
            ],
        })
        shell_pmd.insert(ignore_permissions=True, ignore_links=True, ignore_mandatory=True)

        # Stock for the shell item — one batch with enough Nos.
        frappe.get_doc({
            "doctype": "Console Stock Cache",
            "item_code": "TEST-SHELL-ITEM", "warehouse": "Unit-2 Store - SPP",
            "batch_no": "SH-BATCH-A", "actual_qty": 200, "available_qty": 200,
        }).insert(ignore_permissions=True, ignore_links=True, ignore_mandatory=True)

        # helper: detect + qty  (10 lifts x 8 cavities = 80 nos ; 20g/1000 x 80 = 1.6 kg)
        res = _moulding_shell(None, "TEST-SHELL-MOULD", "T-SHELLITEM", 10, 8)
        self.assertEqual(res["shell_item"], "TEST-SHELL-ITEM")
        self.assertEqual(res["shell_qty_nos"], 80)
        self.assertEqual(res["shell_qty_kgs"], 1.6)
        self.assertEqual(res["shell_batch"], "SH-BATCH-A")

        # build: shell consume row present + weight_without_shell = 23 - 1.6
        raw = {"metadata": {"process_code": "MOULDING_PRODUCTION_ENTRY"}, "reference_id": "MPE-SH",
               "scan_lot_number": "MPE-SH-LOT", "mould_reference": "TEST-SHELL-MOULD",
               "production_item": "T-SHELLITEM", "compound": "C_X", "weight": 23.0,
               "number_of_lifts": 10, "no_of_running_cavities": 8}
        tx = build_transaction_payload(raw, target_system="Ops")
        ms = tx["context"]["manufacture_se"]
        shell_row = next((i for i in ms["items"] if i["item_code"] == "TEST-SHELL-ITEM"), None)
        self.assertIsNotNone(shell_row, "shell consume row missing")
        self.assertEqual(shell_row["uom"], "Nos")
        self.assertEqual(float(shell_row["qty"]), 80)
        self.assertEqual(shell_row["s_warehouse"], "Unit-2 Store - SPP")
        self.assertEqual(shell_row["batch_no"], "SH-BATCH-A")
        self.assertEqual(ms["weight_without_shell"], 21.4)

        # A mould whose PMD has no Shell-group production item -> no shell row.
        frappe.get_doc({
            "doctype": "Console Product Mould Definition",
            "mould_ref": "ACC-ASS-TEST-NOSHELL", "mould_item_name": "TEST-NOSHELL-MOULD",
            "spp_ref": "T-NOSHELL",
            "ops_name": "TEST-NOSHELL-PMD",
            "production_items": [{"item": "C_X", "item_group": "Compound"}],
        }).insert(ignore_permissions=True, ignore_links=True, ignore_mandatory=True)
        self.assertIsNone(_moulding_shell(None, "TEST-NOSHELL-MOULD", "T-NOSHELL", 10, 8))

        frappe.db.delete("Console Stock Cache", {"item_code": "TEST-SHELL-ITEM"})
        frappe.db.delete("Console Product Mould Definition", {"mould_ref": "ACC-ASS-TEST-SHELL"})
        frappe.db.delete("Console Product Mould Definition", {"mould_ref": "ACC-ASS-TEST-NOSHELL"})

    def test_line_patrol_rejection_mass_balance(self):
        lot = "MPE-LR-LOT"
        frappe.db.delete("Console SPP QC Inspection", {"lot_no": lot})
        frappe.db.delete("Console Product Mould Definition", {"mould_ref": "TEST-LR-MOULD"})

        spec = frappe.new_doc("Console Product Mould Definition")
        spec.update({"naming_id": "TEST-LR-MOULD-T5071", "mould_ref": "TEST-LR-MOULD",
                     "spp_ref": "T5071", "avg_blank_wtproduct_gms": 10, "is_active": 1})
        spec.insert(ignore_permissions=True, ignore_links=True, ignore_mandatory=True)

        for itype, ref, rej in [("Line Inspection", "LR-LN", 5), ("Patrol Inspection", "LR-PT", 3)]:
            d = frappe.new_doc("Console SPP QC Inspection")
            d.flags.from_local_cache = True
            d.update({"inspection_type": itype, "lot_no": lot, "reference_id": ref,
                      "legacy_sync_status": "Success",
                      "process_code": itype.upper().replace(" ", "_"),
                      "product_ref_no": "T5071", "inspector_code": "X",
                      "total_rejected_qty": rej})
            d.insert(ignore_permissions=True, ignore_links=True)

        raw = {"metadata": {"process_code": "MOULDING_PRODUCTION_ENTRY"}, "reference_id": "MPE-LR",
               "scan_lot_number": lot, "mould_reference": "TEST-LR-MOULD",
               "production_item": "T5071", "weight": 12.0}
        tx = build_transaction_payload(raw, target_system="Ops")
        ms = tx["context"]["manufacture_se"]
        # (5 + 3) rejected x 10/1000 = 0.08 ; fg_completed = 12.0 + 0.08
        self.assertEqual(ms["line_rejection_qty"], 0.08)
        self.assertEqual(ms["fg_completed_qty"], 12.08)
        # FG row qty stays the GOOD weight
        fg = next(i for i in ms["items"] if i.get("is_finished_item"))
        self.assertEqual(float(fg["qty"]), 12.0)

        frappe.db.delete("Console SPP QC Inspection", {"lot_no": lot})
        frappe.db.delete("Console Product Mould Definition", {"mould_ref": "TEST-LR-MOULD"})

    def test_update_bins_retire_normal_keep_balance_and_register_new(self):
        from shree_polymer_console.shree_polymer_console.api import _apply_moulding_bin_balances
        for b in ("BLB-NORMAL", "BLB-BAL", "BLB-NEWBAL"):
            frappe.db.delete("Console Item Bin Mapping", {"blanking__bin": b})

        def mk(bin_code):
            frappe.get_doc({
                "doctype": "Console Item Bin Mapping", "blanking__bin": bin_code,
                "spp_batch_number": "BT-1", "compound": "C_X", "mat": "T_X",
                "qty": 4.0, "is_retired": 0,
            }).insert(ignore_permissions=True, ignore_links=True)
        mk("BLB-NORMAL")
        mk("BLB-BAL")

        _apply_moulding_bin_balances({
            "bin_balance_updates": [
                {"bin": "BLB-NORMAL", "spp_batch_number": "BT-1", "balance_qty": 0.163, "is_balance_bin": 0},
                {"bin": "BLB-BAL", "spp_batch_number": "BT-1", "balance_qty": 0.84, "is_balance_bin": 1},
            ],
            "balance_bin_mappings": [
                {"bin": "BLB-NEWBAL", "net_weight": 1.2, "compound": "C_X",
                 "spp_batch_number": "BT-1", "mat": "T_X"},
            ],
        }, "REF")

        # normal bin retired (emptied)
        self.assertEqual(frappe.db.get_value("Console Item Bin Mapping",
                         {"blanking__bin": "BLB-NORMAL"}, "is_retired"), 1)
        # already-balance bin kept at new balance
        bal = frappe.db.get_value("Console Item Bin Mapping",
                                  {"blanking__bin": "BLB-BAL"}, ["qty", "is_retired"], as_dict=True)
        self.assertEqual(bal.qty, 0.84)
        self.assertEqual(bal.is_retired, 0)
        # newly scanned balance bin registered with its leftover
        new = frappe.db.get_value("Console Item Bin Mapping",
                                  {"blanking__bin": "BLB-NEWBAL", "is_retired": 0},
                                  ["qty", "compound"], as_dict=True)
        self.assertIsNotNone(new)
        self.assertEqual(new.qty, 1.2)

        for b in ("BLB-NORMAL", "BLB-BAL", "BLB-NEWBAL"):
            frappe.db.delete("Console Item Bin Mapping", {"blanking__bin": b})
