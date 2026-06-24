"""
Console Process Template Seeder
Seeds the exact production template data for Mixing, Inspection, and Deviation.

Last synced from sppconsole.local: 2026-04-13
"""

import frappe
import json

def run():
    print("🔧 Setting up Console Process Templates (with Dev Data Sync)...")
    seed_roles()

    templates_data = {
      "MASTER_BATCH_MIXING": {
        "process_code": "MASTER_BATCH_MIXING",
        "template_name": "Master Batch Mixing",
        "process_category": "Mixing",
        "sequence": 20,
        "description": "Primary raw material mixing and master batch creation",
        "icon": "factory",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "naming_series_prefix": "MFG-WO-",
        "component_name": "MasterBatchMixingEntry",
        "entry_role": "Mixing Operator",
        "output_doctypes": "Work Order, Job Card, Stock Entry",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "U3-Store - SPP INDIA",
            "ops_warehouse": "Mixing - SPP"
          },
          {
            "purpose": "Target",
            "condition": "is_master_batch",
            "ops_warehouse": "Mixing - SPP",
            "legacy_warehouse": "U3-Store - SPP INDIA"
          },
          {
            "purpose": "Target",
            "condition": "not is_master_batch",
            "ops_warehouse": "Mixing - SPP",
            "legacy_warehouse": "U3-Store - SPP INDIA"
          },
          {
            "purpose": "WIP",
            "legacy_warehouse": "U3-WIP - SPP INDIA",
            "ops_warehouse": "Packet - SPP"
          }
        ],
        "actions": [
          {
            "action_id": "create_work_order",
            "action_type": "create_doc",
            "target_doctype": "Work Order",
            "payload_template": json.dumps({
              "doctype": "Work Order",
              "company": "{{config.company}}",
              "naming_series": "WO-MIX-.YYYY.-",
              "production_item": "{{work_order_data.item_to_manufacture}}",
              "qty": "{{work_order_data.qty_to_manufacture}}",
              "bom_no": "{{work_order_data.bom_no}}",
              "planned_start_date": "{{work_order_data.planned_start_date}}",
              "referenceid": "{{work_order_data.referenceid}}",
              "source_warehouse": "{{config.ops_source_warehouse}}",
              "wip_warehouse": "{{config.ops_wip_warehouse}}",
              "fg_warehouse": "{{config.ops_target_warehouse}}",
              "use_multi_level_bom": 0,
              "__run_methods": ["set_work_order_operations"],
              "__submit": True
            }),
            "error_handling": "Halt"
          },
          {
            "action_id": "fetch_job_card",
            "action_type": "get_doc",
            "target_doctype": "Job Card",
            "payload_template": json.dumps({
              "filters": {"work_order": "{{create_work_order.name}}"}
            }),
            "depends_on": "create_work_order",
            "error_handling": "Halt"
          },
          {
            "action_id": "update_job_card",
            "action_type": "update_doc",
            "target_doctype": "Job Card",
            "payload_template": json.dumps({
              "name": "{{fetch_job_card.name}}",
              "values": {
                "time_logs": [
                  {
                    "employee": "{{job_card_data.employee_code}}",
                    "completed_qty": "{{job_card_data.completed_qty}}",
                    "from_time": "{{job_card_data.start_time}}",
                    "to_time": "{{job_card_data.end_time}}"
                  }
                ],
                "employee": [
                  {"employee": "{{job_card_data.employee_code}}", "completed_qty": "{{job_card_data.completed_qty}}"}
                ]
              },
              "__run_methods": ["validate"],
              "__submit": True
            }),
            "depends_on": "fetch_job_card",
            "error_handling": "Halt"
          },
          {
            "action_id": "ops_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops'",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "company": "{{config.company}}",
              "stock_entry_type": "Manufacture",
              "purpose": "Manufacture",
              "naming_series": "STE-MIX-.YYYY.-.#####",
              "work_order": "{{create_work_order.name}}",
              "fg_completed_qty": "{{stock_entry_data.fg_qty}}",
              "posting_date": "{{stock_entry_data.posting_date}}",
              "posting_time": "{{stock_entry_data.posting_time}}",
              "items": "{{stock_entry_data.items}}",
              "__set_missing_values": True,
              "__submit": True
            }),
            "depends_on": "update_job_card",
            "error_handling": "Halt"
          },
          {
            "action_id": "legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
               "process_type": "MASTER_BATCH_MIXING",
               "reference_id": "{{reference_id}}"
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Date", "method": "get_current_date", "validations": "{\"can_be_past\": true, \"max_days_past\": 1, \"editable\": true}", "output_mapping": "posting_date, start_date", "settings": "{\"default\": \"today\", \"required\": true}"},
          {"idx": 2, "label": "Time", "method": "get_current_time", "validations": "{\"cannot_be_future\": true, \"editable\": true}", "output_mapping": "posting_time, start_time", "settings": "{\"default\": \"now\", \"required\": true}"},
          {"idx": 3, "label": "Operator", "method": "validate_operator_role", "validations": "{\"required_role\": \"Mixing Operator\", \"check_active\": true}", "output_mapping": "employee_code", "settings": "{\"input_type\": \"scan_or_enter\", \"field_type\": \"employee_id\"}"},
          {"idx": 4, "label": "Produced Item", "method": "get_available_items", "validations": "{\"item_groups\": [\"Master Batch\"], \"only_active\": true}", "output_mapping": "produced_item", "settings": "{\"input_type\": \"select\", \"required\": true}"},
          {"idx": 5, "label": "BOM Lookup", "method": "get_bom_for_produced_item", "validations": "{\"require_active_bom\": true}", "output_mapping": "bom", "settings": "{\"auto_trigger\": true, \"depends_on\": \"produced_item\"}"},
          {"idx": 6, "label": "Consumption Items Display", "output_mapping": "[bom_items]", "reference_data": "{\"source\": \"Consumption Stock Table\", \"fields\": [\"Batch No\", \"Mix Barcode\", \"Stock Qty\"], \"warehouse\": \"Source Warehouse\"}", "settings": "{\"display_only\": true, \"show_table\": true}"},
          {"idx": 7, "label": "Scan Consumption Mix Barcode", "method": "validate_rm_barcode", "validations": "{\"check_availability\": true, \"match_bom_requirements\": true, \"warehouse\": \"Consumption Stock Table\"}", "output_mapping": "consumption_items[item_code, batch_no, mixbarcode, qty]", "settings": "{\"input_type\": \"scan_or_enter_barcode\", \"repeat\": true, \"validation_endpoint\": \"validate_rm_barcode\"}"},
          {"idx": 8, "label": "Produced Qty", "output_mapping": "produced_qty", "settings": "{\"input_type\": \"number\", \"unit\": \"Weight\", \"required\": true}"},
          {"idx": 9, "label": "Mixing Complete", "output_mapping": "-", "settings": "{\"trigger_button\": true, \"action\": \"proceed_to_end_time\"}"},
          {"idx": 10, "label": "End Date", "method": "get_current_date", "validations": "{\"can_be_past\": true, \"max_days_past\": 1, \"editable\": true}", "output_mapping": "stop_date", "settings": "{\"default\": \"today\", \"auto_capture\": true}"},
          {"idx": 11, "label": "End Time", "method": "get_current_time", "validations": "{\"cannot_be_future\": true, \"editable\": true}", "output_mapping": "stop_time", "settings": "{\"default\": \"now\", \"auto_capture\": true}"},
          {"idx": 12, "label": "Duration Calculation", "output_mapping": "duration", "reference_data": "stop_date/time - start_date/time", "settings": "{\"auto_calculate\": true, \"display_only\": true}"},
          {"idx": 13, "label": "Workstation", "output_mapping": "Workstation (Operations)", "settings": "{\"config_key\": \"default_mixing_workstation\", \"default\": \"Mixing Station\"}"},
          {"idx": 14, "label": "Operation", "output_mapping": "Operation (Operations)", "reference_data": "from BOM", "settings": "{\"auto_populate\": true, \"from_bom\": true}"}
        ]
      },
      "FINAL_BATCH_MIXING": {
        "process_code": "FINAL_BATCH_MIXING",
        "template_name": "Final Batch Mixing",
        "process_category": "Mixing",
        "sequence": 30,
        "description": "Final stage mixing with accelerators and curatives",
        "icon": "package-check",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "naming_series_prefix": "MFG-WO-",
        "component_name": "FinalBatchMixingEntry",
        "entry_role": "Mixing Operator",
        "output_doctypes": "Work Order, Job Card, Stock Entry",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "U3-Store - SPP INDIA",
            "ops_warehouse": "Mixing - SPP"
          },
          {
            "purpose": "Target",
            "condition": "is_master_batch",
            "ops_warehouse": "Mixing - SPP",
            "legacy_warehouse": "U3-Store - SPP INDIA"
          },
          {
            "purpose": "Target",
            "condition": "not is_master_batch",
            "ops_warehouse": "Compound Inspection - SPP",
            "legacy_warehouse": "U3-Store - SPP INDIA"
          },
          {
            "purpose": "WIP",
            "legacy_warehouse": "U3-WIP - SPP INDIA",
            "ops_warehouse": "Packet - SPP"
          }
        ],
        "actions": [
          {
            "action_id": "create_work_order",
            "action_type": "create_doc",
            "target_doctype": "Work Order",
            "payload_template": json.dumps({
              "doctype": "Work Order",
              "company": "{{config.company}}",
              "naming_series": "WO-MIX-.YYYY.-",
              "production_item": "{{work_order_data.item_to_manufacture}}",
              "qty": "{{work_order_data.qty_to_manufacture}}",
              "bom_no": "{{work_order_data.bom_no}}",
              "planned_start_date": "{{work_order_data.planned_start_date}}",
              "referenceid": "{{work_order_data.referenceid}}",
              "source_warehouse": "{{config.ops_source_warehouse}}",
              "wip_warehouse": "{{config.ops_wip_warehouse}}",
              "fg_warehouse": "{{config.ops_target_warehouse}}",
              "use_multi_level_bom": 0,
              "__run_methods": ["set_work_order_operations"],
              "__submit": True
            }),
            "error_handling": "Halt"
          },
          {
            "action_id": "fetch_job_card",
            "action_type": "get_doc",
            "target_doctype": "Job Card",
            "payload_template": json.dumps({
              "filters": {"work_order": "{{create_work_order.name}}"}
            }),
            "depends_on": "create_work_order",
            "error_handling": "Halt"
          },
          {
            "action_id": "update_job_card",
            "action_type": "update_doc",
            "target_doctype": "Job Card",
            "payload_template": json.dumps({
              "name": "{{fetch_job_card.name}}",
              "values": {
                "time_logs": [
                  {
                    "employee": "{{job_card_data.employee_code}}",
                    "completed_qty": "{{job_card_data.completed_qty}}",
                    "from_time": "{{job_card_data.start_time}}",
                    "to_time": "{{job_card_data.end_time}}"
                  }
                ],
                "employee": [
                  {"employee": "{{job_card_data.employee_code}}", "completed_qty": "{{job_card_data.completed_qty}}"}
                ]
              },
              "__run_methods": ["validate"],
              "__submit": True
            }),
            "depends_on": "fetch_job_card",
            "error_handling": "Halt"
          },
          {
            "action_id": "ops_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops'",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "company": "{{config.company}}",
              "stock_entry_type": "Manufacture",
              "purpose": "Manufacture",
              "naming_series": "STE-MIX-.YYYY.-.#####",
              "work_order": "{{create_work_order.name}}",
              "fg_completed_qty": "{{stock_entry_data.fg_qty}}",
              "posting_date": "{{stock_entry_data.posting_date}}",
              "posting_time": "{{stock_entry_data.posting_time}}",
              "items": "{{stock_entry_data.items}}",
              "__set_missing_values": True,
              "__submit": True
            }),
            "depends_on": "update_job_card",
            "error_handling": "Halt"
          },
          {
            "action_id": "legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
               "process_type": "FINAL_BATCH_MIXING",
               "reference_id": "{{reference_id}}"
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Date", "method": "get_current_date", "validations": "{\"can_be_past\": true, \"max_days_past\": 1, \"editable\": true}", "output_mapping": "posting_date, start_date", "settings": "{\"default\": \"today\", \"required\": true}"},
          {"idx": 2, "label": "Time", "method": "get_current_time", "validations": "{\"cannot_be_future\": true, \"editable\": true}", "output_mapping": "posting_time, start_time", "settings": "{\"default\": \"now\", \"required\": true}"},
          {"idx": 3, "label": "Operator", "method": "validate_operator_role", "validations": "{\"required_role\": \"Mixing Operator\", \"check_active\": true}", "output_mapping": "employee_code", "settings": "{\"input_type\": \"scan_or_enter\", \"field_type\": \"employee_id\"}"},
          {"idx": 4, "label": "Produced Item", "method": "get_available_items", "validations": "{\"item_groups\": [\"Compound\"], \"only_active\": true}", "output_mapping": "produced_item", "settings": "{\"input_type\": \"select\", \"required\": true}"},
          {"idx": 5, "label": "BOM Lookup", "method": "get_bom_for_produced_item", "validations": "{\"require_active_bom\": true}", "output_mapping": "bom", "settings": "{\"auto_trigger\": true, \"depends_on\": \"produced_item\"}"},
          {"idx": 6, "label": "Consumption Items Display", "output_mapping": "[bom_items]", "reference_data": "{\"source\": \"Consumption Stock Table\", \"fields\": [\"Batch No\", \"Mix Barcode\", \"Stock Qty\"], \"warehouse\": \"Source Warehouse\"}", "settings": "{\"display_only\": true, \"show_table\": true}"},
          {"idx": 7, "label": "Scan Consumption Mix Barcode", "method": "validate_rm_barcode", "validations": "{\"check_availability\": true, \"match_bom_requirements\": true, \"warehouse\": \"Consumption Stock Table\"}", "output_mapping": "consumption_items[item_code, batch_no, mixbarcode, qty]", "settings": "{\"input_type\": \"scan_or_enter_barcode\", \"repeat\": true, \"validation_endpoint\": \"validate_rm_barcode\"}"},
          {"idx": 8, "label": "Produced Qty", "output_mapping": "produced_qty", "settings": "{\"input_type\": \"number\", \"unit\": \"Weight\", \"required\": true}"},
          {"idx": 9, "label": "Mixing Complete", "output_mapping": "-", "settings": "{\"trigger_button\": true, \"action\": \"proceed_to_end_time\"}"},
          {"idx": 10, "label": "End Date", "method": "get_current_date", "validations": "{\"can_be_past\": true, \"max_days_past\": 1, \"editable\": true}", "output_mapping": "stop_date", "settings": "{\"default\": \"today\", \"auto_capture\": true}"},
          {"idx": 11, "label": "End Time", "method": "get_current_time", "validations": "{\"cannot_be_future\": true, \"editable\": true}", "output_mapping": "stop_time", "settings": "{\"default\": \"now\", \"auto_capture\": true}"},
          {"idx": 12, "label": "Duration Calculation", "output_mapping": "duration", "reference_data": "stop_date/time - start_date/time", "settings": "{\"auto_calculate\": true, \"display_only\": true}"},
          {"idx": 13, "label": "Workstation", "output_mapping": "Workstation (Operations)", "settings": "{\"config_key\": \"default_mixing_workstation\", \"default\": \"Mixing Station\"}"},
          {"idx": 14, "label": "Operation", "output_mapping": "Operation (Operations)", "reference_data": "from BOM", "settings": "{\"auto_populate\": true, \"from_bom\": true}"}
        ]
      },

      "COMPOUND_INSPECTION": {
        "process_code": "COMPOUND_INSPECTION",
        "template_name": "Compound Inspection",
        "process_category": "Quality",
        "sequence": 70,
        "description": "Visual and physical testing of mixed compound batches",
        "icon": "clipboard-check",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "CompoundInspectionEntry",
        "output_doctypes": "Stock Entry, Quality Inspection",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "Compound Inspection - SPP INDIA",
            "ops_warehouse": "Compound Inspection - SPP"
          },
          {
            "purpose": "Target",
            "condition": "status == 'Accepted'",
            "ops_warehouse": "Compound - SPP",
            "legacy_warehouse": "U3-Store - SPP INDIA"
          },
          {
            "purpose": "Target",
            "condition": "status == 'Rejected'",
            "ops_warehouse": "F1 - Scrap - SPP",
            "legacy_warehouse": "U3-Scrap - SPP INDIA"
          },
          {
            "purpose": "WIP",
            "legacy_warehouse": "U3-WIP - SPP INDIA",
            "ops_warehouse": "Work In Progress - SPP"
          }
        ],
        "actions": [
          {
            "action_id": "create_quality_inspection",
            "action_type": "create_doc",
            "target_doctype": "Quality Inspection",
            "payload_template": json.dumps({
              "doctype": "Quality Inspection",
              "inspection_type": "In Process",
              "item_code": "{{compound_ref}}",
              "batch_no": "{{batch_no}}",
              "sample_size": "{{sample_weight}}",
              "inspected_by": "{{inspected_by}}",
              "status": "{{status}}",
              "reference_type": "Stock Entry",
              "reference_name": "{{quality_inspection_data.stock_entry_ref}}",
              "__submit": True,
              "readings": "{{quality_inspection_data.readings}}",
              "__attachments": "{{quality_inspection_data.__attachments}}"
            }),
            "error_handling": "Halt"
          },
          {
            "action_id": "ops_transfer_to_store",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "status == 'Accepted' and target_system == 'Ops'",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "company": "{{config.company}}",
              "stock_entry_type": "Material Transfer",
              "from_warehouse": "{{config.ops_source_warehouse}}",
              "to_warehouse": "{{config.ops_target_warehouse}}",
              "__submit": True,
              "items": [
                {
                  "item_code": "{{compound_ref}}",
                  "batch_no": "{{batch_no}}",
                  "spp_batch_number": "{{compound_inspection_data.mix_barcode}}",
                  "use_serial_batch_fields": 1,
                  "qty": "{{transfer_qty}}",
                  "s_warehouse": "{{config.ops_source_warehouse}}",
                  "t_warehouse": "{{config.ops_target_warehouse}}"
                },
                {
                  "item_code": "{{compound_ref}}",
                  "batch_no": "{{batch_no}}",
                  "spp_batch_number": "{{compound_inspection_data.mix_barcode}}",
                  "use_serial_batch_fields": 1,
                  "qty": "{{sample_scrap_qty}}",
                  "s_warehouse": "{{config.ops_source_warehouse}}",
                  "t_warehouse": "F1 - Scrap - SPP"
                }
              ]
            }),
            "error_handling": "Halt"
          },
          {
            "action_id": "legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
               "process_type": "COMPOUND_INSPECTION",
               "reference_id": "{{reference_id}}"
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Employee ID", "method": "validate_operator_role", "validations": "designation IN ['R&D Assistant', 'Lab Assistant']", "is_primary_input": 1, "output_mapping": "operator_id,operator_name"},
          {"idx": 2, "label": "Posting Date", "validations": "posting_date <= today AND posting_date >= today-1", "output_mapping": "posting_date"},
          {"idx": 3, "label": "Scan Compound Barcode", "method": "validate_compound_barcode", "validations": "warehouse == 'Compound Inspection - SPP INDIA'", "is_primary_input": 1, "output_mapping": "item_code,compound_ref,batch_no,qty,stock_id,dc_receipt_id,warehouse,parameters,qc_template"},
          {"idx": 4, "label": "Sample Weight (gms)", "validations": "sample_weight > 0 AND sample_weight <= 100", "output_mapping": "sample_weight"},
          {"idx": 5, "label": "Cavity No.", "validations": "cavity_no > 0", "output_mapping": "cavity_no"},
          {"idx": 6, "label": "Aging Check", "method": "check_compound_aging", "output_mapping": "no_enough_aging"},
          {"idx": 7, "label": "Scan Maturation Approver", "method": "validate_operator_role", "validations": "CONDITION:no_enough_aging == 1", "output_mapping": "approver_id,approver_name"},
          {"idx": 8, "label": "Enter Observed QC Values", "output_mapping": "hardness_obs,sg_obs,ts2_obs,tc90_obs,oor_hardness,oor_sg,oor_ts2,oor_tc90,param_readings,status"},
          {"idx": 9, "label": "Scan Quality Approver", "method": "validate_operator_role", "validations": "CONDITION:no_enough_hardness OR no_enough_sg OR no_enough_ts2 OR no_enough_tc90", "output_mapping": "quality_approver_id,quality_approver_name,q_hardness_observed,q_sg_observed,q_ts2_observed,q_tc_90_observed"},
          {"idx": 10, "label": "Submit", "output_mapping": ""}
        ],
        # ── Phase 2: Unified Console Inspection config ──────────────────
        "is_inspection_type": 1,
        "inspection_family": "Compound",
        "legacy_target_doctype": "Compound Inspection",
        "ops_target_doctype": "Quality Inspection",
        "validation_dispatch_method": "validate_compound_inspection_business_rules",
        "ui_component_name": "CompoundInspectionEntry",
        "inspection_reading_specs": [
          {"specification": "Hardness",         "reading_type": "Measurement", "numeric": 1, "default_min": 60,  "default_max": 64,   "default_unit": "Shore A", "required": 1, "sequence": 1},
          {"specification": "Specific Gravity", "reading_type": "Measurement", "numeric": 1, "default_min": 1.4, "default_max": 1.45, "default_unit": "g/cm³",   "required": 1, "sequence": 2},
          {"specification": "TS2",              "reading_type": "Measurement", "numeric": 1, "default_min": 0.6, "default_max": 4,    "default_unit": "min",     "required": 1, "sequence": 3},
          {"specification": "TC 90",            "reading_type": "Measurement", "numeric": 1, "default_min": 4,   "default_max": 8,    "default_unit": "min",     "required": 1, "sequence": 4}
        ]
      },

      "COMPOUND_DEVIATION": {
        "process_code": "COMPOUND_DEVIATION",
        "template_name": "Compound Deviation",
        "process_category": "Quality",
        "sequence": 80,
        "description": "Handle rejected compound batches - transfer to scrap or accept with QM approval",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "CompoundDeviationEntry",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          # Source: where rejected compound currently sits on both Ops and Legacy
          {
            "purpose": "Source",
            "ops_warehouse": "Compound Inspection - SPP",
            "legacy_warehouse": "U3-Store - SPP INDIA"
          },
          # Target (Accepted): compound released back to production store
          {
            "purpose": "Target",
            "ops_warehouse": "Compound - SPP",
            "legacy_warehouse": "U3-Store - SPP INDIA"
          },
          # Scrap (Rejected): compound written off to scrap
          # Frontend uses purpose === 'Scrap' to resolve opsScrapWarehouse
          {
            "purpose": "Scrap",
            "ops_warehouse": "F1 - Scrap - SPP",
            "legacy_warehouse": "U3-Scrap - SPP INDIA"
          },
          {
            "purpose": "WIP",
            "ops_warehouse": "Work In Progress - SPP"
          }
        ],
        "actions": [
          {
            "action_id": "create_quality_inspection",
            "action_type": "create_doc",
            "target_doctype": "Quality Inspection",
            "payload_template": json.dumps({
              "doctype": "Quality Inspection",
              "inspection_type": "In Process",
              "item_code": "{{compound_ref}}",
              "batch_no": "{{batch_no}}",
              "sample_size": "{{qty}}",
              "inspected_by": "{{operator_id}}",
              "status": "{{status}}",
              "deviation_reason": "{{deviation_reason}}",
              "reference_type": "{{quality_inspection_data.reference_type}}",
              "reference_name": "{{quality_inspection_data.reference_name}}",
              "__submit": True,
              "readings": "{{quality_inspection_data.readings}}",
              "__attachments": "{{quality_inspection_data.__attachments}}"
            }),
            "error_handling": "Halt"
          },
          {
            "action_id": "deviation_material_transfer",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "status != 'Rework'",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "company": "{{config.company}}",
              "stock_entry_type": "Material Transfer",
              "from_warehouse": "{{config.ops_source_warehouse}}",
              "to_warehouse": "{{config.ops_target_warehouse}}",
              "__submit": True,
              "items": [
                {
                  "item_code": "{{compound_ref}}",
                  "batch_no": "{{batch_no}}",
                  "qty": "{{qty}}",
                  "s_warehouse": "{{config.ops_source_warehouse}}",
                  "t_warehouse": "{{config.ops_target_warehouse}}"
                }
              ]
            }),
            "error_handling": "Halt"
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Employee ID", "method": "validate_operator_role", "validations": "designation IN ['R&D Assistant', 'Lab Assistant', 'Quality Inspector']", "is_primary_input": 1, "output_mapping": "operator_id,operator_name"},
          # output_mapping includes mix_barcode + spp_batch_no so Bridge can resolve Legacy batch
          {"idx": 2, "label": "Scan Compound Barcode", "method": "validate_compound_barcode", "validations": "warehouse == 'Compound Inspection - SPP INDIA'", "output_mapping": "item_code,compound_ref,batch_no,qty,stock_id,dc_receipt_id,warehouse,mix_barcode,spp_batch_no"},
          {"idx": 3, "label": "Enter Reason", "validations": "deviation_reason != ''", "output_mapping": "deviation_reason"},
          {"idx": 4, "label": "Scan Approver", "method": "validate_operator_role", "validations": "designation IN ['Quality Inspector', 'Quality Manager']", "output_mapping": "approver_id,approver_name"},
          {"idx": 5, "label": "Submit Deviation", "validations": "status IN ['Accepted', 'Rejected']", "output_mapping": "status"}
        ],
        # ── Phase 2: Unified Console Inspection config ──────────────────
        # Compound Deviation IS a Compound Inspection on Legacy — same
        # legacy_target_doctype, same family, same readings, same Bridge
        # populate function (delegates via _resolve_compound_identity).
        # Differs only in validation rules (deviation_reason mandatory,
        # source_inspection ref to Rejected CI) and UI component.
        "is_inspection_type": 1,
        "inspection_family": "Compound",
        "legacy_target_doctype": "Compound Inspection",
        "ops_target_doctype": "Quality Inspection",
        "validation_dispatch_method": "validate_compound_deviation_business_rules",
        "ui_component_name": "CompoundDeviationEntry",
        "inspection_reading_specs": [
          {"specification": "Hardness",         "reading_type": "Measurement", "numeric": 1, "default_min": 60,  "default_max": 64,   "default_unit": "Shore A", "required": 1, "sequence": 1},
          {"specification": "Specific Gravity", "reading_type": "Measurement", "numeric": 1, "default_min": 1.4, "default_max": 1.45, "default_unit": "g/cm³",   "required": 1, "sequence": 2},
          {"specification": "TS2",              "reading_type": "Measurement", "numeric": 1, "default_min": 0.6, "default_max": 4,    "default_unit": "min",     "required": 1, "sequence": 3},
          {"specification": "TC 90",            "reading_type": "Measurement", "numeric": 1, "default_min": 4,   "default_max": 8,    "default_unit": "min",     "required": 1, "sequence": 4}
        ]
      },

      # ════════════════════════════════════════════════════════════════════════
      # PRODUCTION FAMILY — Inspection Entry (Line / Patrol / Lot)
      # Routes through create_local_inspection() → Console Inspection doctype
      # Legacy Bridge doctype: Inspection Entry (INSPECTION_ENTRY)
      # ════════════════════════════════════════════════════════════════════════

      "LINE_INSPECTION": {
        "process_code": "LINE_INSPECTION",
        "template_name": "Line Inspection",
        "process_category": "Quality",
        "sequence": 71,
        "description": "In-process inspection at production line — defect count and disposition",
        "icon": "activity",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "InspectionEntryEntry",
        "entry_role": "Quality Inspector",
        "output_doctypes": "Console Inspection",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "Moulding Unit - SPP INDIA",
            "ops_warehouse": "F1 - Moulded - SPP"
          },
          {
            "purpose": "Target",
            "condition": "status == 'Accepted'",
            "ops_warehouse": "F1 - Moulded - SPP",
            "legacy_warehouse": "Moulding Unit - SPP INDIA"
          },
          {
            "purpose": "Scrap",
            "condition": "status == 'Rejected'",
            "ops_warehouse": "F1 - Scrap - SPP",
            "legacy_warehouse": "U3-Scrap - SPP INDIA"
          }
        ],
        "actions": [
          {
            "action_id": "legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "process_type": "INSPECTION_ENTRY",
              "reference_id": "{{reference_id}}"
            })
          },
          {
            # In-process rejection: create the rejection Stock Entry as a DRAFT
            # (legacy make_stock_entry). No batch yet — T<lot> is created by the
            # MPE and stamped onto this draft at Lot inspection. step_id matches
            # what apply_bridge_result captures into stock_entry_reference.
            "action_id": "ops_rejection_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_line_rejection or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Material Transfer",
              "purpose": "Material Transfer",
              "company": "{{config.company}}",
              "items": "{{line_rejection_se.items}}",
              "__submit": False
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Employee ID", "method": "validate_operator_role", "validations": "required_role IN ['Quality Inspector', 'Quality Manager']", "is_primary_input": 1, "output_mapping": "operator_id,operator_name"},
          {"idx": 2, "label": "Scan Lot Number", "method": "validate_lot_number", "validations": "{\"required\": true}", "is_primary_input": 1, "output_mapping": "lot_no,job_card,item_code,production_item,mould,press"},
          {"idx": 3, "label": "Inspection Type", "output_mapping": "inspection_type", "settings": "{\"input_type\": \"select\", \"options\": [{\"label\": \"Line Inspection\", \"value\": \"LINE_INSPECTION\"}], \"required\": true}"},
          {"idx": 4, "label": "Enter Defects", "output_mapping": "items", "settings": "{\"input_type\": \"table\", \"columns\": [{\"field\": \"defect_type\", \"label\": \"Defect Type\"}, {\"field\": \"rejected_nos\", \"label\": \"Rejected Nos\"}, {\"field\": \"rejected_kg\", \"label\": \"Rejected Kg\"}]}"},
          {"idx": 5, "label": "Submit Inspection", "output_mapping": "status", "settings": "{\"trigger_button\": true}"}
        ],
        # ── Phase 4: Production family inspection config ──────────────────
        "is_inspection_type": 1,
        "inspection_family": "Production",
        "legacy_target_doctype": "Inspection Entry",
        "ops_target_doctype": "Console SPP QC Inspection",
        "validation_dispatch_method": "validate_production_inspection_business_rules",
        "ui_component_name": "InspectionEntryEntry"
      },

      "PATROL_INSPECTION": {
        "process_code": "PATROL_INSPECTION",
        "template_name": "Patrol Inspection",
        "process_category": "Quality",
        "sequence": 72,
        "description": "Periodic patrol inspection during production run — random sampling defect check",
        "icon": "clock",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "InspectionEntryEntry",
        "entry_role": "Quality Inspector",
        "output_doctypes": "Console Inspection",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "Moulding Unit - SPP INDIA",
            "ops_warehouse": "F1 - Moulded - SPP"
          },
          {
            "purpose": "Target",
            "condition": "status == 'Accepted'",
            "ops_warehouse": "F1 - Moulded - SPP",
            "legacy_warehouse": "Moulding Unit - SPP INDIA"
          },
          {
            "purpose": "Scrap",
            "condition": "status == 'Rejected'",
            "ops_warehouse": "F1 - Scrap - SPP",
            "legacy_warehouse": "U3-Scrap - SPP INDIA"
          }
        ],
        "actions": [
          {
            "action_id": "legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "process_type": "INSPECTION_ENTRY",
              "reference_id": "{{reference_id}}"
            })
          },
          {
            # In-process rejection DRAFT (legacy make_stock_entry) — no batch yet;
            # the Lot inspection backfills T<lot> and submits it.
            "action_id": "ops_rejection_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_patrol_rejection or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Material Transfer",
              "purpose": "Material Transfer",
              "company": "{{config.company}}",
              "items": "{{patrol_rejection_se.items}}",
              "__submit": False
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Employee ID", "method": "validate_operator_role", "validations": "required_role IN ['Quality Inspector', 'Quality Manager']", "is_primary_input": 1, "output_mapping": "operator_id,operator_name"},
          {"idx": 2, "label": "Scan Lot Number", "method": "validate_lot_number", "validations": "{\"required\": true}", "is_primary_input": 1, "output_mapping": "lot_no,job_card,item_code,production_item,mould,press"},
          {"idx": 3, "label": "Inspection Type", "output_mapping": "inspection_type", "settings": "{\"input_type\": \"select\", \"options\": [{\"label\": \"Patrol Inspection\", \"value\": \"PATROL_INSPECTION\"}], \"required\": true}"},
          {"idx": 4, "label": "Enter Defects", "output_mapping": "items", "settings": "{\"input_type\": \"table\", \"columns\": [{\"field\": \"defect_type\", \"label\": \"Defect Type\"}, {\"field\": \"rejected_nos\", \"label\": \"Rejected Nos\"}, {\"field\": \"rejected_kg\", \"label\": \"Rejected Kg\"}]}"},
          {"idx": 5, "label": "Submit Inspection", "output_mapping": "status", "settings": "{\"trigger_button\": true}"}
        ],
        "is_inspection_type": 1,
        "inspection_family": "Production",
        "legacy_target_doctype": "Inspection Entry",
        "ops_target_doctype": "Console SPP QC Inspection",
        "validation_dispatch_method": "validate_production_inspection_business_rules",
        "ui_component_name": "InspectionEntryEntry"
      },

      "LOT_INSPECTION": {
        "process_code": "LOT_INSPECTION",
        "template_name": "Lot Inspection",
        "process_category": "Quality",
        "sequence": 73,
        "description": "Final lot acceptance inspection — full batch defect sampling and disposition",
        "icon": "package-check",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "InspectionEntryEntry",
        "entry_role": "Quality Inspector",
        "output_doctypes": "Console Inspection",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "Moulding Unit - SPP INDIA",
            "ops_warehouse": "F1 - Moulded - SPP"
          },
          {
            "purpose": "Target",
            "condition": "status == 'Accepted'",
            "ops_warehouse": "F1 - Moulded - SPP",
            "legacy_warehouse": "Moulding Unit - SPP INDIA"
          },
          {
            "purpose": "Scrap",
            "condition": "status == 'Rejected'",
            "ops_warehouse": "F1 - Scrap - SPP",
            "legacy_warehouse": "U3-Scrap - SPP INDIA"
          }
        ],
        "actions": [
          {
            "action_id": "legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "process_type": "INSPECTION_ENTRY",
              "reference_id": "{{reference_id}}"
            })
          },
          {
            # Backfill T<lot> onto the waiting LINE draft rejection SE and submit
            # it (legacy submit_inspection_stock_entry_immediately). The draft's
            # name + batched rows come from _normalise_lot_inspection_payload.
            "action_id": "ops_submit_line_draft",
            "action_type": "update_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_line_draft or 0) > 0",
            "payload_template": json.dumps({
              "name": "{{line_rejection_update.name}}",
              "values": "{{line_rejection_update.values}}",
              "__submit": True
            })
          },
          {
            # Same for the PATROL draft.
            "action_id": "ops_submit_patrol_draft",
            "action_type": "update_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_patrol_draft or 0) > 0",
            "payload_template": json.dumps({
              "name": "{{patrol_rejection_update.name}}",
              "values": "{{patrol_rejection_update.values}}",
              "__submit": True
            })
          },
          {
            # The Lot inspection's OWN rejection. Batch T<lot> exists now, so this
            # is created + submitted directly. Item rows carry their own
            # F1-Moulded -> F1-Rejection warehouses (set by the normaliser).
            "action_id": "ops_rejection_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_lot_rejection or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Material Transfer",
              "purpose": "Material Transfer",
              "company": "{{config.company}}",
              "items": "{{lot_rejection_se.items}}",
              "__submit": True
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Employee ID", "method": "validate_operator_role", "validations": "required_role IN ['Quality Inspector', 'Quality Manager']", "is_primary_input": 1, "output_mapping": "operator_id,operator_name"},
          {"idx": 2, "label": "Scan Lot Number", "method": "validate_lot_number", "validations": "{\"required\": true}", "is_primary_input": 1, "output_mapping": "lot_no,job_card,item_code,production_item,mould,press"},
          {"idx": 3, "label": "Inspection Type", "output_mapping": "inspection_type", "settings": "{\"input_type\": \"select\", \"options\": [{\"label\": \"Lot Inspection\", \"value\": \"LOT_INSPECTION\"}], \"required\": true}"},
          {"idx": 4, "label": "Enter Defects", "output_mapping": "items", "settings": "{\"input_type\": \"table\", \"columns\": [{\"field\": \"defect_type\", \"label\": \"Defect Type\"}, {\"field\": \"rejected_nos\", \"label\": \"Rejected Nos\"}, {\"field\": \"rejected_kg\", \"label\": \"Rejected Kg\"}]}"},
          {"idx": 5, "label": "Submit Inspection", "output_mapping": "status", "settings": "{\"trigger_button\": true}"}
        ],
        "is_inspection_type": 1,
        "inspection_family": "Production",
        "legacy_target_doctype": "Inspection Entry",
        "ops_target_doctype": "Console SPP QC Inspection",
        "validation_dispatch_method": "validate_production_inspection_business_rules",
        "ui_component_name": "InspectionEntryEntry"
      },

      "INCOMING_INSPECTION": {
        "process_code": "INCOMING_INSPECTION",
        "template_name": "Incoming Inspection",
        "process_category": "Quality",
        "sequence": 74,
        "description": "Inspection on deflashed material received back from vendor — defect count and rejection routing",
        "icon": "package-check",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "InspectionEntryEntry",
        "entry_role": "Quality Inspector",
        "output_doctypes": "Console SPP QC Inspection",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "U2-Store - SPP INDIA",
            "ops_warehouse": "Unit-2 Store - SPP"
          },
          {
            "purpose": "Target",
            "condition": "status == 'Accepted'",
            "ops_warehouse": "Unit-2 Store - SPP",
            "legacy_warehouse": "U2-Store - SPP INDIA"
          },
          {
            "purpose": "Scrap",
            "condition": "status == 'Rejected'",
            "ops_warehouse": "F1 - Rejection - SPP",
            "legacy_warehouse": "Moulding Rejection  - SPP INDIA"
          }
        ],
        "actions": [
          {
            "action_id": "legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "process_type": "INSPECTION_ENTRY",
              "reference_id": "{{reference_id}}"
            })
          },
          {
            "action_id": "ops_rejection_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_incoming_rejection or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Material Transfer",
              "purpose": "Material Transfer",
              "company": "{{config.company}}",
              "from_warehouse": "Unit-2 Store - SPP",
              "to_warehouse": "F1 - Rejection - SPP",
              "items": "{{incoming_rejection_se.items}}",
              "__submit": True
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Employee ID", "method": "validate_operator_role", "validations": "required_role IN ['Quality Inspector', 'Quality Manager']", "is_primary_input": 1, "output_mapping": "operator_id,operator_name"},
          {"idx": 2, "label": "Scan Lot Number", "method": "validate_lot_number", "validations": "{\"required\": true}", "is_primary_input": 1, "output_mapping": "lot_no,job_card,item_code,production_item,mould,press"},
          {"idx": 3, "label": "Inspection Type", "output_mapping": "inspection_type", "settings": "{\"input_type\": \"select\", \"options\": [{\"label\": \"Incoming Inspection\", \"value\": \"INCOMING_INSPECTION\"}], \"required\": true}"},
          {"idx": 4, "label": "Enter Defects", "output_mapping": "items", "settings": "{\"input_type\": \"table\", \"columns\": [{\"field\": \"defect_type\", \"label\": \"Defect Type\"}, {\"field\": \"rejected_nos\", \"label\": \"Rejected Nos\"}, {\"field\": \"rejected_kg\", \"label\": \"Rejected Kg\"}]}"},
          {"idx": 5, "label": "Submit Inspection", "output_mapping": "status", "settings": "{\"trigger_button\": true}"}
        ],
        "is_inspection_type": 1,
        "inspection_family": "Production",
        "legacy_target_doctype": "Inspection Entry",
        "ops_target_doctype": "Console SPP QC Inspection",
        "validation_dispatch_method": "validate_production_inspection_business_rules",
        "ui_component_name": "InspectionEntryEntry"
      },

      "SHEETING_PROCESS": {
        "process_code": "SHEETING_PROCESS",
        "template_name": "Sheeting Process",
        "process_category": "Production",
        "sequence": 40,
        "description": "Transfer compound to sheeting warehouse with clipping",
        "icon": "layers",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "SheetingProcessEntry",
        "entry_role": "Mill Operator",
        "output_doctypes": "Stock Entry",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "Compound - SPP",
            "ops_warehouse": "Compound - SPP"
          },
          {
            "purpose": "Target",
            "legacy_warehouse": "Sheeting Warehouse - SPP INDIA",
            "ops_warehouse": "Sheeting - SPP"
          }
        ],
        "actions": [
          {
            "action_id": "ops_sheeting_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops'",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "company": "{{config.company}}",
              "stock_entry_type": "Repack",
              "purpose": "Repack",
              "naming_series": "STE-SHT-.YYYY.-.#####",
              "posting_date": "{{stock_entry_data.posting_date}}",
              "posting_time": "{{stock_entry_data.posting_time}}",
              "from_warehouse": "{{stock_entry_data.from_warehouse}}",
              "to_warehouse": "{{stock_entry_data.to_warehouse}}",
              "is_sheeting": 1,
              "items": "{{stock_entry_data.items}}",
              "sheeting_clip": "{{tagged_clips}}",
              "__set_missing_values": True,
              "__submit": True
            }),
            "error_handling": "Halt"
          },
          {
            "action_id": "legacy_material_transfer",
            "action_type": "call_method",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "method": "shree_polymer_legacy_bridge.sync_api.sync_process_transaction",
              "kwargs": {
                "process_type": "SHEETING_PROCESS",
                "reference_id": "{{metadata.reference_id}}",
                "payload": {
                    "operator": "{{legacy_payload.operator}}",
                    "items": "{{legacy_payload.items}}",
                    "sheeting_clip": "{{tagged_clips}}"
                }
              }
            }),
            "error_handling": "Halt"
          }
        ],
        "steps": [
          {"idx": 1, "label": "Date", "method": "get_current_date", "validations": "{\"can_be_past\": true, \"max_days_past\": 1, \"editable\": true}", "output_mapping": "posting_date", "settings": "{\"default\": \"today\", \"required\": true}"},
          {"idx": 2, "label": "Time", "method": "get_current_time", "validations": "{\"cannot_be_future\": true, \"editable\": true}", "output_mapping": "posting_time", "settings": "{\"default\": \"now\", \"required\": true}"},
          {"idx": 3, "label": "Operator", "method": "validate_operator_role", "validations": "{\"required_role\": \"Mill Operator\", \"check_active\": true}", "output_mapping": "employee_code", "settings": "{\"input_type\": \"scan_or_enter\", \"field_type\": \"employee_id\"}"},
          {"idx": 4, "label": "Scan Compound Barcode", "method": "validate_compound_barcode", "validations": "{\"warehouse\": \"Compound - SPP\"}", "output_mapping": "source_item,source_batch,source_qty", "settings": "{\"input_type\": \"scan_or_enter_barcode\", \"required\": true}"},
          {"idx": 5, "label": "Select Sheeting Clips", "method": "get_available_clips", "validations": "{\"is_retired\": 0}", "output_mapping": "sheeting_clips", "settings": "{\"input_type\": \"multi_select\", \"required\": true, \"max_selection\": 10}"},
          {"idx": 6, "label": "Sheeting Weight", "output_mapping": "target_qty", "settings": "{\"input_type\": \"number\", \"unit\": \"Weight\", \"required\": true}"},
          {"idx": 7, "label": "Submit Sheeting", "output_mapping": "-", "settings": "{\"trigger_button\": true}"}
        ]
      },
      "CLIPPING_RELEASE": {
        "process_code": "CLIPPING_RELEASE",
        "template_name": "Clipping Release",
        "process_category": "Production",
        "sequence": 45,
        "description": "Release empty sheeting clips in bulk",
        "icon": "rotate-ccw",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "BulkClipReleaseEntry",
        "entry_role": "Mill Operator",
        "sync_strategy": "Both (Parallel)",
        "actions": [
          {
            "action_id": "bulk_release_clips",
            "action_type": "retire_mappings",
            "payload_template": json.dumps({
              "barcodes": "{{scanned_barcodes}}"
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Clips", "method": "Multi-scan barcodes", "output_mapping": "scanned_barcodes", "settings": "{\"input_type\": \"barcode_list\"}"},
          {"idx": 2, "label": "Confirm Release", "method": "Click button", "settings": "{\"trigger\": \"submit\"}"}
        ]
      },
      "CUT_BIT_TRANSFER": {
        "process_code": "CUT_BIT_TRANSFER",
        "template_name": "Cutbit transfer",
        "description": "Transfer remnant material to cut bit warehouse",
        "icon": "scissors",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "CutBitTransferEntry",
        "entry_role": "Blanker",
        "output_doctypes": "Stock Entry",
        "sync_strategy": "Both (Parallel)",
        "actions": [
          {
            "action_id": "ops_cutbit_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops'",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "purpose": "Repack",
              "stock_entry_type": "Repack",
              "company": "{{config.company}}",
              "posting_date": "{{stock_entry_data.posting_date}}",
              "posting_time": "{{stock_entry_data.posting_time}}",
              "items": "{{stock_entry_data.items}}",
              "__submit": True
            })
          },
          {
            "action_id": "legacy_cutbit_transfer",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
               "process_type": "CUT_BIT_TRANSFER",
               "reference_id": "{{reference_id}}"
            })
          }
        ],
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "Sheeting Warehouse - SPP INDIA",
            "ops_warehouse": "Sheeting - SPP"
          },
          {
            "purpose": "Source",
            "legacy_warehouse": "Blanking Warehouse - SPP INDIA",
            "ops_warehouse": "PreForming - SPP"
          },
          {
            "purpose": "Target",
            "legacy_warehouse": "Cutbit Warehouse - SPP INDIA",
            "ops_warehouse": "Cutbit - SPP"
          }
        ],
        "steps": [
          {"idx": 1, "label": "Employee", "method": "Scan Employee code", "output_mapping": "employee", "reference_data": "Employee List", "settings": "{\"input_type\": \"scan\", \"description\": \"Scan Employee ID\"}"},
          {"idx": 2, "label": "Scan clip", "method": "Scan Clip", "output_mapping": "item_code, batch_no, qty, item_name, spp_batch_no, qty_uom", "reference_data": "Item clip mapping"},
          {"idx": 3, "label": "Cutbit Qty", "method": "Manual Entry / ETransfer", "output_mapping": "transfer_qty", "validations": "weight < batch weight", "reference_data": "SPP Batch Balance Report", "settings": "{\"input_type\": \"number\"}"},
          {"idx": 4, "label": "Save and Submit", "method": "Click button", "output_mapping": "t_warehouse = \"Cutbit warehouse\"", "settings": "{\"trigger\": \"submit\"}"}
        ]
      },
      "BLANKING_DC_ENTRY": {
        "process_code": "BLANKING_DC_ENTRY",
        "template_name": "Blanking DC Entry",
        "description": "Record compound-filled blanking bins and move bin assets",
        "icon": "box",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "BlankingDCEntry",
        "entry_role": "Blanker",
        "output_doctypes": "Asset Movement",
        "sync_strategy": "Both (Parallel)",
        "custom_config": json.dumps({
          "item_groups": ["Mat"],
          "asset_source_location": "Blanking",
          "asset_target_location": "Moulding"
        }),
        "actions": [
          {
            "action_id": "ops_blanking_asset_movement",
            "action_type": "create_doc",
            "target_doctype": "Asset Movement",
            "condition": "target_system == 'Ops'",
            "payload_template": json.dumps({
              "doctype": "Asset Movement",
              "company": "{{config.company}}",
              "purpose": "Transfer",
              "transaction_date": "{{asset_movement_data.transaction_date}}",
              "reference_doctype": "Console Blanking DC Entry",
              "reference_name": "{{reference_id}}",
              "assets": "{{asset_movement_data.assets}}",
              "__submit": True
            })
          },
          {
            "action_id": "legacy_blanking_dc",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
               "process_type": "BLANKING_DC_ENTRY",
               "reference_id": "{{reference_id}}"
            })
          }
        ],
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "Sheeting Warehouse - SPP INDIA",
            "ops_warehouse": "Sheeting - SPP"
          },
          {
            "purpose": "Target",
            "legacy_warehouse": "Blanking Warehouse - SPP INDIA",
            "ops_warehouse": "PreForming - SPP"
          }
        ],
        "steps": [
          {"idx": 1, "label": "Employee", "method": "Scan Employee code", "output_mapping": "employee", "reference_data": "Employee List", "settings": "{\"input_type\": \"scan\", \"description\": \"Scan Employee ID\"}"},
          {"idx": 2, "label": "Item To Produce", "method": "Select Item", "output_mapping": "item_to_produce", "settings": "{\"input_type\": \"select\"}"},
          {"idx": 3, "label": "Scan clip", "method": "Scan Clip", "output_mapping": "sheeting_clip, compound, spp_batch_number, qty"},
          {"idx": 4, "label": "Scan bin", "method": "Scan Bin", "output_mapping": "bin_code, bin_weight"},
          {"idx": 5, "label": "Bin Gross Weight", "method": "Manual Entry", "output_mapping": "gross_weight", "settings": "{\"input_type\": \"number\"}"},
          {"idx": 6, "label": "Save and Submit", "method": "Click button", "settings": "{\"trigger\": \"submit\"}"}
        ]
      },
      "BLANK_BIN_ISSUE": {
        "process_code": "BLANK_BIN_ISSUE",
        "template_name": "Blank Bin Issue",
        "description": "Issue compound from blanking bins to press operations",
        "icon": "package",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "BlankBinIssueEntry",
        "entry_role": "Blanker",
        "output_doctypes": "Console Blank Bin Issue",
        "sync_strategy": "Both (Parallel)",
        "actions": [
          {
            "action_id": "legacy_blank_bin_issue",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "process_type": "BLANK_BIN_ISSUE",
              "reference_id": "{{reference_id}}"
            })
          }
        ],
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "Blanking Warehouse - SPP INDIA",
            "ops_warehouse": "PreForming - SPP"
          }
        ],
        "steps": [
          {"idx": 1, "label": "Employee", "method": "Scan Employee code", "output_mapping": "operator_id", "reference_data": "Employee List", "settings": "{\"input_type\": \"scan\"}"},
          {"idx": 2, "label": "Scan Production Lot", "method": "Scan Barcode", "output_mapping": "scan_production_lot", "settings": "{\"input_type\": \"scan\"}"},
          {"idx": 3, "label": "Scan Bin", "method": "Scan Bin", "output_mapping": "scan_bin, compound, spp_batch_number", "settings": "{\"input_type\": \"scan\"}"},
          {"idx": 4, "label": "Item Rows", "method": "Add Item Rows", "output_mapping": "items", "settings": "{\"input_type\": \"table\"}"},
          {"idx": 5, "label": "Save and Submit", "method": "Click button", "settings": "{\"trigger\": \"submit\"}"}
        ]
      },
      "BLANK_BIN_INWARD": {
        "process_code": "BLANK_BIN_INWARD",
        "template_name": "Blank Bin Inward Entry",
        "description": "Inward filled blanking bins to Moulding Unit or Cut-Bit warehouse",
        "icon": "arrow-down-circle",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "BlankBinInwardEntry",
        "entry_role": "Material Handler",
        "output_doctypes": "Console Blank Bin Inward Entry",
        "sync_strategy": "Both (Parallel)",
        "actions": [
          {
            "action_id": "ops_asset_movement",
            "action_type": "create_doc",
            "target_doctype": "Asset Movement",
            "condition": "target_system == 'Ops' and not move_to_cut_bit_warehouse",
            "payload_template": json.dumps({
              "doctype": "Asset Movement",
              "company": "{{config.company}}",
              "purpose": "Transfer",
              "reference_doctype": "Console Blank Bin Inward Entry",
              "reference_name": "{{reference_id}}",
              "assets": [{"asset": "{{bin_code}}", "source_location": "{{config.ops_source_warehouse}}", "target_location": "{{config.ops_target_warehouse}}"}],
              "__submit": True
            })
          },
          {
            "action_id": "ops_cut_bit_repack",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and move_to_cut_bit_warehouse",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Repack",
              "company": "{{config.company}}",
              "purpose": "Repack",
              "items": [
                 {
                   "item_code": "{{item}}",
                   "qty": "{{net_weight_kgs}}",
                   "s_warehouse": "{{config.ops_source_warehouse}}",
                   "batch_no": "{{spp_batch_number}}"
                 },
                 {
                   "item_code": "{{item}}",
                   "qty": "{{net_weight_kgs}}",
                   "t_warehouse": "{{config.ops_target_warehouse}}",
                   "batch_no": "{{cut_bit_batch}}",
                   "is_finished_item": 1
                 }
              ],
              "__submit": True
            })
          },
          {
            "action_id": "legacy_blank_bin_inward",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "process_type": "BLANK_BIN_INWARD",
              "reference_id": "{{reference_id}}"
            })
          }
        ],
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "Blanking Warehouse - SPP INDIA",
            "ops_warehouse": "PreForming - SPP"
          },
          {
            "purpose": "Target",
            "condition": "move_to_cut_bit_warehouse",
            "legacy_warehouse": "Cut-Bit Warehouse - SPP INDIA",
            "ops_warehouse": "Cutbit - SPP"
          },
          {
            "purpose": "Target",
            "condition": "not move_to_cut_bit_warehouse",
            "legacy_warehouse": "Moulding Unit - SPP INDIA",
            "ops_warehouse": "F1 - Moulded - SPP"
          }
        ],
        "steps": [
          {"idx": 1, "label": "Employee", "method": "Scan Employee code", "output_mapping": "operator_id", "reference_data": "Employee List", "settings": "{\"input_type\": \"scan\"}"},
          {"idx": 2, "label": "Scan Bin", "method": "Scan Barcode", "output_mapping": "bin_code, item, spp_batch_number, net_weight_kgs", "settings": "{\"input_type\": \"scan\"}"},
          {"idx": 3, "label": "Toggle Path", "method": "Toggle", "output_mapping": "move_to_cut_bit_warehouse", "settings": "{\"options\": [{\"label\": \"Bin Movement\", \"value\": 0}, {\"label\": \"Cut-Bit Repack\", \"value\": 1}]}"},
          {"idx": 4, "label": "Confirm Weight", "method": "Enter Weight", "output_mapping": "net_weight_kgs", "settings": "{\"input_type\": \"number\"}"},
          {"idx": 5, "label": "Save and Submit", "method": "Click button", "settings": "{\"trigger\": \"submit\"}"}
        ]
      },
      "MOULDING_PRODUCTION_ENTRY": {
        "process_code": "MOULDING_PRODUCTION_ENTRY",
        "template_name": "Moulding Production Entry",
        "process_category": "Production",
        "sequence": 45,
        "description": "Terminal production booking — creates Stock Entry, updates Job Card and Work Order, cascades to Inspection Entry batch updates",
        "icon": "factory",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "MouldingProductionEntry",
        "entry_role": "Moulding Operator",
        "output_doctypes": "Stock Entry, Job Card, Work Order, Console Moulding Production Entry",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {"purpose": "Source", "ops_warehouse": "Sheeting - SPP", "legacy_warehouse": "Sheeting Warehouse - SPP INDIA"},
          {"purpose": "WIP", "ops_warehouse": "Unit-2 Store - SPP", "legacy_warehouse": "U2-Store - SPP INDIA"},
          {"purpose": "Target", "ops_warehouse": "F1 - Moulded - SPP", "legacy_warehouse": "Moulding Unit - SPP INDIA"},
          {"purpose": "Scrap", "ops_warehouse": "F1 - Scrap - SPP", "legacy_warehouse": "U3-Scrap - SPP INDIA"}
        ],
        "actions": [
          {
            "action_id": "mpe_legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "process_type": "MOULDING_PRODUCTION_ENTRY",
              "reference_id": "{{reference_id}}"
            })
          },
          {
            "action_id": "ops_moulding_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (fg_completed_qty or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Manufacture",
              "purpose": "Manufacture",
              "company": "{{config.company}}",
              "from_warehouse": "{{manufacture_se.source_warehouse}}",
              "to_warehouse": "{{manufacture_se.fg_warehouse}}",
              "fg_completed_qty": "{{manufacture_se.fg_completed_qty}}",
              "items": "{{manufacture_se.items}}",
              "__submit": True
            })
          },
          {
            # Backfill T<lot> onto the waiting LINE draft rejection SE and submit it
            # the moment the moulding batch exists (legacy
            # submit_inspection_stock_entries_from_moulding). Ordered AFTER
            # ops_moulding_stock_entry so T<lot> exists; Ops update_doc is idempotent
            # if the Lot inspection later re-submits the same SE.
            "action_id": "ops_submit_line_draft",
            "action_type": "update_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_line_draft or 0) > 0",
            "payload_template": json.dumps({
              "name": "{{line_rejection_update.name}}",
              "values": "{{line_rejection_update.values}}",
              "__submit": True
            })
          },
          {
            # Same for the PATROL draft.
            "action_id": "ops_submit_patrol_draft",
            "action_type": "update_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_patrol_draft or 0) > 0",
            "payload_template": json.dumps({
              "name": "{{patrol_rejection_update.name}}",
              "values": "{{patrol_rejection_update.values}}",
              "__submit": True
            })
          },
          {
            "action_id": "ops_moulding_bin_return",
            "action_type": "create_doc",
            "target_doctype": "Asset Movement",
            "condition": "target_system == 'Ops' and (has_empty_bins or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Asset Movement",
              "purpose": "Transfer",
              "company": "{{config.company}}",
              "transaction_date": "{{moulding_asset_movement.transaction_date}}",
              "assets": "{{moulding_asset_movement.assets}}",
              "__submit": True
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Lot Scan", "method": "Scan Barcode", "output_mapping": "scan_lot_number", "settings": "{\"input_type\": \"scan\"}"},
          {"idx": 2, "label": "Job Card", "method": "Scan Barcode", "output_mapping": "job_card", "settings": "{\"input_type\": \"scan\"}"},
          {"idx": 3, "label": "Weight Entry", "method": "Enter Weight", "output_mapping": "weight, number_of_lifts", "settings": "{\"input_type\": \"number\"}"},
          {"idx": 4, "label": "Curing Time", "method": "Enter Curing Time", "output_mapping": "curing_time", "settings": "{\"input_type\": \"number\"}"},
          {"idx": 5, "label": "Save and Submit", "method": "Click button", "settings": "{\"trigger\": \"submit\"}"}
        ]
      },
      "SUB_LOT_PROCESS": {
        "process_code": "SUB_LOT_PROCESS",
        "template_name": "Sub Lot Process",
        "process_category": "Finishing",
        "sequence": 55,
        "description": "Split moulded production lots into finishing sub-lots and trigger Smart Screen sub-lot business logic",
        "icon": "split",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "SubLotProcessEntry",
        "entry_role": "Finishing Operator",
        "output_doctypes": "Sub Lot Process, Sub Lot Entry, Work Order, Job Card",
        "sync_strategy": "New ERP Only",
        "warehouses": [
          {
            "purpose": "Source",
            "ops_warehouse": "Unit-2 Store - SPP",
            "legacy_warehouse": "U2-Store - SPP INDIA"
          },
          {
            "purpose": "Target",
            "ops_warehouse": "Unit-2 Store - SPP",
            "legacy_warehouse": "U2-Store - SPP INDIA"
          }
        ],
        "actions": [
          {
            "action_id": "ops_sub_lot_repack",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_sub_lot or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Repack",
              "purpose": "Repack",
              "company": "{{config.company}}",
              "items": "{{sub_lot_se.items}}",
              "__submit": True
            }),
            "error_handling": "Halt"
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Source Lot", "settings": "{\"input_type\": \"scan\"}", "output_mapping": "barcode,batch_no,item_code,warehouse,available_quantity"},
          {"idx": 2, "label": "Sub Lot Quantity", "settings": "{\"input_type\": \"number\"}", "output_mapping": "sublot_qty"},
          {"idx": 3, "label": "Finishing Operations", "settings": "{\"input_type\": \"multi_select\"}", "output_mapping": "operations"},
          {"idx": 4, "label": "Submit", "settings": "{\"trigger\": \"submit\"}"}
        ]
      },
      # ════════════════════════════════════════════════════════════════════════
      # DEFLASH_DISPATCH / DEFLASH_RECEIVING — replace the legacy DEFLASHING
      # stub. Mirror the legacy Deflashing Despatch Entry (DDE) / Deflashing
      # Receipt Entry (DRE) scan flow, with the full DDE/DRE legacy
      # validation running via call_method on the Legacy side.
      # ════════════════════════════════════════════════════════════════════════
      "DEFLASH_DISPATCH": {
        "process_code": "DEFLASH_DISPATCH",
        "template_name": "Deflash Dispatch Entry",
        "process_category": "Production",
        "sequence": 60,
        "description": "Dispatch lots to deflashing vendor — moves stock from U2-Store to vendor warehouse",
        "icon": "package-x",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "DeflashDispatchEntry",
        "entry_role": "Deflashing Operator",
        "output_doctypes": "Console Deflash Dispatch Entry, Stock Entry",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "U2-Store - SPP INDIA",
            "ops_warehouse": "Unit-2 Store - SPP"
          },
          {
            "purpose": "Target",
            "legacy_warehouse": "{{vendor_warehouse}}",
            "ops_warehouse": "Deflashing Vendors - SPP"
          }
        ],
        "actions": [
          {
            "action_id": "ops_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_dispatch_items or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Material Transfer",
              "purpose": "Material Transfer",
              "company": "{{config.company}}",
              "from_warehouse": "{{deflash_dispatch_se.source_warehouse}}",
              "to_warehouse": "{{deflash_dispatch_se.vendor_warehouse}}",
              "items": "{{deflash_dispatch_se.items}}",
              "__submit": True
            })
          },
          {
            "action_id": "legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "process_type": "DEFLASH_DISPATCH",
              "reference_id": "{{reference_id}}"
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Employee ID", "method": "validate_operator_role", "validations": "required_role IN ['Deflashing Operator', 'Production Supervisor']", "is_primary_input": 1, "output_mapping": "operator_id,operator_name"},
          {"idx": 2, "label": "Scan Deflashing Vendor", "settings": "{\"input_type\": \"scan\", \"required\": true}", "is_primary_input": 1, "output_mapping": "vendor_warehouse_id,vendor_warehouse"},
          {"idx": 3, "label": "Scan Lot Number", "method": "validate_lot_number", "validations": "{\"required\": true}", "is_primary_input": 1, "output_mapping": "lot_number,batch_no,spp_batch_no,item,job_card,source_warehouse,qty"},
          {"idx": 4, "label": "Confirm & Dispatch", "settings": "{\"trigger_button\": true}"}
        ]
      },

      "DEFLASH_RECEIVING": {
        "process_code": "DEFLASH_RECEIVING",
        "template_name": "Deflash Receiving Entry",
        "process_category": "Production",
        "sequence": 61,
        "description": "Receive deflashed lots back from vendor — moves stock from vendor warehouse to U2-Store with variance tracking",
        "icon": "package-check",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "DeflashReceivingEntry",
        "entry_role": "Deflashing Operator",
        "output_doctypes": "Console Deflash Receiving Entry, Stock Entry",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "{{vendor_warehouse}}",
            "ops_warehouse": "Deflashing Vendors - SPP"
          },
          {
            "purpose": "Target",
            "legacy_warehouse": "U2-Store - SPP INDIA",
            "ops_warehouse": "Unit-2 Store - SPP"
          },
          {
            "purpose": "Scrap",
            "legacy_warehouse": "U3-Scrap - SPP INDIA",
            "ops_warehouse": "F1 - Scrap - SPP"
          }
        ],
        "actions": [
          {
            "action_id": "ops_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_receipt_manufacture or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Manufacture",
              "purpose": "Manufacture",
              "company": "{{config.company}}",
              "to_warehouse": "{{deflash_receipt_se.produce_warehouse}}",
              "fg_completed_qty": "{{deflash_receipt_se.fg_completed_qty}}",
              "items": "{{deflash_receipt_se.items}}",
              "__submit": True
            })
          },
          {
            "action_id": "legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "process_type": "DEFLASH_RECEIVING",
              "reference_id": "{{reference_id}}"
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Employee ID", "method": "validate_operator_role", "validations": "required_role IN ['Deflashing Operator', 'Production Supervisor']", "is_primary_input": 1, "output_mapping": "operator_id,operator_name"},
          {"idx": 2, "label": "Scan Deflashing Vendor", "settings": "{\"input_type\": \"scan\", \"required\": true}", "is_primary_input": 1, "output_mapping": "vendor_warehouse_id,vendor_warehouse"},
          {"idx": 3, "label": "Scan Lot Number", "method": "validate_lot_number", "validations": "{\"required\": true}", "is_primary_input": 1, "output_mapping": "lot_number,batch_no,spp_batch_no,item,dispatch_reference,qty_despatched_nos"},
          {"idx": 4, "label": "Product Weight (Kg)", "settings": "{\"input_type\": \"number\", \"required\": true}", "output_mapping": "product_weight"},
          {"idx": 5, "label": "Scrap Weight (Kg)", "settings": "{\"input_type\": \"number\", \"required\": true}", "output_mapping": "scrap_weight"},
          {"idx": 6, "label": "Confirm & Receive", "settings": "{\"trigger_button\": true}"}
        ]
      },
      "QUALITY_CONTROL": {
        "process_code": "QUALITY_CONTROL",
        "template_name": "Final Quality Control",
        "process_category": "Quality",
        "sequence": 80,
        "description": "Visual and dimensional inspection protocols",
        "icon": "shield-check",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "QualityControlEntry",
        "entry_role": "Quality Inspector",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {
            "purpose": "Source",
            "legacy_warehouse": "U1-Store - SPP INDIA",
            "ops_warehouse": "Unit-2 Store - SPP"
          },
          {
            "purpose": "Target",
            "condition": "status == 'Accepted'",
            "ops_warehouse": "Finished Goods - SPP",
            "legacy_warehouse": "Finished Goods - SPP INDIA"
          },
          {
            "purpose": "Scrap",
            "condition": "status == 'Rejected'",
            "ops_warehouse": "F1 - Rejection - SPP",
            "legacy_warehouse": "U3-Rejection - SPP INDIA"
          }
        ],
        "actions": [
          {
            "action_id": "legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "process_type": "INSPECTION_ENTRY",
              "reference_id": "{{reference_id}}"
            })
          },
          {
            "action_id": "ops_acceptance_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_final_acceptance or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Material Transfer",
              "purpose": "Material Transfer",
              "company": "{{config.company}}",
              "from_warehouse": "Unit-2 Store - SPP",
              "to_warehouse": "Finished Goods - SPP",
              "items": "{{final_visual_accept_se.items}}",
              "__submit": True
            })
          },
          {
            "action_id": "ops_rejection_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_final_rejection or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Material Transfer",
              "purpose": "Material Transfer",
              "company": "{{config.company}}",
              "from_warehouse": "Unit-2 Store - SPP",
              "to_warehouse": "F1 - Rejection - SPP",
              "items": "{{final_visual_se.items}}",
              "__submit": True
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Lot", "settings": "{\"input_type\": \"scan\"}"},
          {"idx": 2, "label": "Defect Matrix", "settings": "{\"input_type\": \"table\"}"}
        ]
      },
      # ════════════════════════════════════════════════════════════════════════
      # Packing — legacy Packing.make_repack_entry. Combine scanned finished lots
      # into one packed carton via a Repack Stock Entry; Console owns the carton
      # barcode/label, Ops only moves the stock.
      # ════════════════════════════════════════════════════════════════════════
      "PACKING": {
        "process_code": "PACKING",
        "template_name": "Packing Entry",
        "process_category": "Packing",
        "sequence": 90,
        "description": "Combine finished lots into a packed carton (Repack) and print the carton label",
        "icon": "package",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "PackingEntry",
        "entry_role": "Packing Operator",
        "output_doctypes": "Console Packing Entry, Stock Entry",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {"purpose": "Source", "ops_warehouse": "Unit-1 Store - SPP", "legacy_warehouse": "U1-Store - SPP INDIA"},
          {"purpose": "Target", "ops_warehouse": "Unit-1 Store - SPP", "legacy_warehouse": "U1-Store - SPP INDIA"}
        ],
        "actions": [
          {
            "action_id": "box_repack",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_packing or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Repack",
              "purpose": "Repack",
              "company": "{{config.company}}",
              "items": "{{packing_se.items}}",
              "__submit": True
            }),
            "error_handling": "Halt"
          },
          {
            "action_id": "legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "process_type": "PACKING",
              "reference_id": "{{reference_id}}"
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Finished Lot", "settings": "{\"input_type\": \"scan\"}", "is_primary_input": 1, "output_mapping": "batch_no,item_code,warehouse,available_quantity"},
          {"idx": 2, "label": "Customer Item", "settings": "{\"input_type\": \"select\"}", "output_mapping": "packed_item"},
          {"idx": 3, "label": "Print Carton Label", "settings": "{\"trigger\": \"button\"}"},
          {"idx": 4, "label": "Submit", "settings": "{\"trigger\": \"submit\"}"}
        ]
      },
      # ════════════════════════════════════════════════════════════════════════
      # U1_DISPATCH / U1_RECEIVE — legacy Despatch To U1 Entry. The finishing
      # pipeline runs at the other factory (Unit-1); this is the native ERPNext
      # in-transit transfer that bridges the units. Dispatch parks stock in the
      # Unit-1 Transit Store (add_to_transit=1); Receive completes the transit
      # into the Unit-1 Store.
      # ════════════════════════════════════════════════════════════════════════
      "U1_DISPATCH": {
        "process_code": "U1_DISPATCH",
        "template_name": "U1 Dispatch Entry",
        "process_category": "Logistics",
        "sequence": 100,
        "description": "Dispatch finished lots to Unit-1 — in-transit Material Transfer (Unit-2 Store → Unit-1 Transit Store)",
        "icon": "truck",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "U1DispatchEntry",
        "entry_role": "Despatch Operator",
        "output_doctypes": "Console U1 Dispatch Entry, Stock Entry",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {"purpose": "Source", "ops_warehouse": "Unit-2 Store - SPP", "legacy_warehouse": "U2-Store - SPP INDIA"},
          {"purpose": "Target", "ops_warehouse": "Unit-1 Transit Store - SPP", "legacy_warehouse": "Unit-1 Transit Store - SPP INDIA"}
        ],
        "actions": [
          {
            "action_id": "ops_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_u1_dispatch or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Material Transfer",
              "purpose": "Material Transfer",
              "add_to_transit": 1,
              "company": "{{config.company}}",
              "from_warehouse": "{{u1_dispatch_se.source_warehouse}}",
              "to_warehouse": "{{u1_dispatch_se.transit_warehouse}}",
              "vehicle_no": "{{u1_dispatch_se.vehicle_no}}",
              "items": "{{u1_dispatch_se.items}}",
              "__submit": True
            }),
            "error_handling": "Halt"
          },
          {
            "action_id": "legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "process_type": "U1_DISPATCH",
              "reference_id": "{{reference_id}}"
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Employee ID", "method": "validate_operator_role", "is_primary_input": 1, "output_mapping": "operator_id,operator_name"},
          {"idx": 2, "label": "Vehicle No", "settings": "{\"input_type\": \"text\"}", "output_mapping": "vehicle_no"},
          {"idx": 3, "label": "Scan Lot Number", "settings": "{\"input_type\": \"scan\", \"required\": true}", "is_primary_input": 1, "output_mapping": "lot_no,batch_no,spp_batch_no,item_code,warehouse,qty"},
          {"idx": 4, "label": "Confirm & Dispatch", "settings": "{\"trigger\": \"submit\"}"}
        ]
      },
      "U1_RECEIVE": {
        "process_code": "U1_RECEIVE",
        "template_name": "U1 Receive Entry",
        "process_category": "Logistics",
        "sequence": 101,
        "description": "Receive dispatched lots at Unit-1 — completes the transit (Unit-1 Transit Store → Unit-1 Store)",
        "icon": "truck",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "U1ReceiveEntry",
        "entry_role": "U1 Supervisor",
        "output_doctypes": "Console U1 Receive Entry, Stock Entry",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          {"purpose": "Source", "ops_warehouse": "Unit-1 Transit Store - SPP", "legacy_warehouse": "Unit-1 Transit Store - SPP INDIA"},
          {"purpose": "Target", "ops_warehouse": "Unit-1 Store - SPP", "legacy_warehouse": "U1-Store - SPP INDIA"}
        ],
        "actions": [
          {
            "action_id": "ops_stock_entry",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_u1_receive or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Material Transfer",
              "purpose": "Material Transfer",
              "company": "{{config.company}}",
              "from_warehouse": "{{u1_receive_se.transit_warehouse}}",
              "to_warehouse": "{{u1_receive_se.destination_warehouse}}",
              "outgoing_stock_entry": "{{u1_receive_se.outgoing_stock_entry}}",
              "items": "{{u1_receive_se.items}}",
              "__submit": True
            }),
            "error_handling": "Halt"
          },
          {
            "action_id": "legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "process_type": "U1_RECEIVE",
              "reference_id": "{{reference_id}}"
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Employee ID", "method": "validate_operator_role", "is_primary_input": 1, "output_mapping": "operator_id,operator_name"},
          {"idx": 2, "label": "Scan Lot Number", "settings": "{\"input_type\": \"scan\", \"required\": true}", "is_primary_input": 1, "output_mapping": "lot_no,batch_no,spp_batch_no,item_code,qty"},
          {"idx": 3, "label": "Confirm & Receive", "settings": "{\"trigger\": \"submit\"}"}
        ]
      },

      # ── Work Planning ─────────────────────────────────────────────────────
      "WORK_PLANNING": {
        "process_code": "WORK_PLANNING",
        "template_name": "Work Planning",
        "process_category": "Planning",
        "sequence": 10,
        "description": "Official shift production plan — creates Work Orders and Job Cards with Lot #",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "WorkPlanningEntry",
        "sync_strategy": "Both (Parallel)",
        "warehouses": [
          { "purpose": "Source", "ops_warehouse": "Sheeting - SPP", "legacy_warehouse": "Moulding Unit - SPP INDIA" },
          { "purpose": "WIP", "ops_warehouse": "Work In Progress - SPP", "legacy_warehouse": "WIP Warehouse - SPP INDIA" },
          { "purpose": "Target", "ops_warehouse": "Finished Goods - SPP", "legacy_warehouse": "Finished Goods - SPP INDIA" }
        ],
        "is_inspection_type": 0,
        "inspection_family": "Production",
        "legacy_target_doctype": "Work Planning",
        "ops_target_doctype": "Work Order",
        "validation_dispatch_method": "validate_work_planning_business_rules",
        "ui_component_name": "WorkPlanningEntry",
        "custom_config": json.dumps({
          "item_groups": ["Mat"],
          "mould_item_group": "MOULD",
          "target_qty_multiplier": 1.0
        }),
        "actions": [
          {
            "action_id": "create_work_order",
            "action_type": "create_doc",
            "target_doctype": "Work Order",
            "payload_template": json.dumps({
              "doctype": "Work Order",
              "company": "{{config.company}}",
              "naming_series": "WO-{{items.0.shift_series}}-.YYYY.-",
              "production_item": "{{item.produced_item}}",
              "qty": "{{item.planned_qty}}",
              "bom_no": "{{item.bom_no}}",
              "planned_start_date": "{{date}}",
              "referenceid": "{{item.lot_number}}",
              "source_warehouse": "{{config.ops_source_warehouse}}",
              "wip_warehouse": "{{config.ops_wip_warehouse}}",
              "fg_warehouse": "{{config.ops_target_warehouse}}",
              "use_multi_level_bom": 0,
              "__run_methods": ["set_work_order_operations"],
              "__submit": True
            }),
            "error_handling": "Halt"
          },
          {
            "action_id": "fetch_job_card",
            "action_type": "get_doc",
            "target_doctype": "Job Card",
            "payload_template": json.dumps({
              "filters": {"work_order": "{{create_work_order.name}}"}
            }),
            "depends_on": "create_work_order",
            "error_handling": "Halt"
          },
          {
            "action_id": "update_job_card",
            "action_type": "update_doc",
            "target_doctype": "Job Card",
            "payload_template": json.dumps({
              "name": "{{fetch_job_card.name}}",
              "values": {
                "batch_code": "{{item.lot_number}}",
                "custom_supervisor": "{{supervisor_id}}"
              }
              # Job Card remains in Draft status
            }),
            "depends_on": "fetch_job_card",
            "error_handling": "Halt"
          },
          {
            "action_id": "legacy_sync",
            "action_type": "call_method",
            "target_doctype": "Legacy Sync Mapping",
            "condition": "target_system == 'Legacy'",
            "payload_template": json.dumps({
              "process_type": "WORK_PLANNING",
              "reference_id": "{{reference_id}}"
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Date", "validations": "date <= today AND date >= today-1", "output_mapping": "date"},
          {"idx": 2, "label": "Shift Type", "output_mapping": "shift_type,shift_series,shift_time"},
          {"idx": 3, "label": "Scan Supervisor", "method": "validate_operator_role", "validations": "designation IN ['Moulding Supervisor', 'Shift Engineer']", "is_primary_input": 1, "output_mapping": "supervisor_id,supervisor_name"},
          {"idx": 4, "label": "Add Items", "output_mapping": "items"},
          {"idx": 5, "label": "Submit", "output_mapping": ""}
        ]
      },

      # -----------------------------------------------------------------------
      # FINISHING_PICKUP — issue P-material into finishing (Product Pickup screen)
      # -----------------------------------------------------------------------
      "FINISHING_PICKUP": {
        "process_code": "FINISHING_PICKUP",
        "template_name": "Product Pickup",
        "process_category": "Finishing",
        "sequence": 80,
        "description": "Issue P-material from F1-Store into F1-Finishing, tagged to the operation + employee. First pickup moves stock; later pickups only re-tag the operation.",
        "icon": "package-open",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "FinishingPickupEntry",
        "entry_role": "Finishing Operator",
        "output_doctypes": "Stock Entry, Console Finishing Pickup Entry",
        "sync_strategy": "New ERP Only",
        "warehouses": [
          {"purpose": "Source", "ops_warehouse": "F1 - Store - SPP", "legacy_warehouse": "F1-Store - SPP INDIA"},
          {"purpose": "Target", "ops_warehouse": "F1 - Finishing - SPP", "legacy_warehouse": "F1-Finishing - SPP INDIA"}
        ],
        "actions": [
          {
            "action_id": "ops_finishing_pickup_se",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_finishing_pickup or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Material Transfer",
              "purpose": "Material Transfer",
              "company": "{{config.company}}",
              "items": "{{finishing_pickup_se.items}}",
              "__submit": True
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Batch", "is_primary_input": 1, "output_mapping": "scan_lot_number,lot_number,batch_no,mould,item"},
          {"idx": 2, "label": "Issued To (Employee)", "output_mapping": "operator_id,operator_name"},
          {"idx": 3, "label": "Operation", "output_mapping": "operation"},
          {"idx": 4, "label": "Weight", "output_mapping": "product_weight"},
          {"idx": 5, "label": "Submit", "output_mapping": ""}
        ]
      },

      # -----------------------------------------------------------------------
      # FINISHING_PROCESS — record completion of one finishing operation
      # -----------------------------------------------------------------------
      "FINISHING_PROCESS": {
        "process_code": "FINISHING_PROCESS",
        "template_name": "Material Processing",
        "process_category": "Finishing",
        "sequence": 81,
        "description": "Record completion of a finishing operation: post-op weight, rejection (-> F1-Rejection), and Return-Without-Processing (-> new sub-lot back to the prior operation). Good portion stays in F1-Finishing (reconciled at PDIR).",
        "icon": "scissors",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "FinishingProcessEntry",
        "entry_role": "Finishing Operator",
        "output_doctypes": "Stock Entry, Console Finishing Process Entry",
        "sync_strategy": "New ERP Only",
        "warehouses": [
          {"purpose": "Source", "ops_warehouse": "F1 - Finishing - SPP", "legacy_warehouse": "F1-Finishing - SPP INDIA"},
          {"purpose": "Target", "ops_warehouse": "F1 - Finishing - SPP", "legacy_warehouse": "F1-Finishing - SPP INDIA"},
          {"purpose": "Scrap", "ops_warehouse": "F1 - Rejection - SPP", "legacy_warehouse": "U3-Rejection - SPP INDIA"}
        ],
        "actions": [
          {
            "action_id": "ops_finishing_rejection_se",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_finishing_rejection or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Material Transfer",
              "purpose": "Material Transfer",
              "company": "{{config.company}}",
              "items": "{{finishing_rejection_se.items}}",
              "__submit": True
            })
          },
          {
            "action_id": "ops_finishing_return_se",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_finishing_return or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Repack",
              "purpose": "Repack",
              "company": "{{config.company}}",
              "items": "{{finishing_return_se.items}}",
              "__submit": True
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Batch", "is_primary_input": 1, "output_mapping": "scan_lot_number,lot_number,operation"},
          {"idx": 2, "label": "Scan Employee", "output_mapping": "operator_id"},
          {"idx": 3, "label": "Processed Weight", "output_mapping": "processed_weight"},
          {"idx": 4, "label": "Rejection / Return", "output_mapping": "rejected_weight,returned_weight"},
          {"idx": 5, "label": "Submit", "output_mapping": ""}
        ]
      },

      # -----------------------------------------------------------------------
      # CUSTOMER_INSPECTION — pre-pickup gate (Console-local, no stock)
      # -----------------------------------------------------------------------
      "CUSTOMER_INSPECTION": {
        "process_code": "CUSTOMER_INSPECTION",
        "template_name": "Customer Inspection",
        "process_category": "Finishing",
        "sequence": 79,
        "description": "Customer pre-pickup inspection against the customer-defined SPP QC template. A Pass clears the gate so the lot can be issued into finishing. Console-local — no stock movement.",
        "icon": "shield-check",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "CustomerInspectionEntry",
        "entry_role": "Quality Inspector",
        "output_doctypes": "Console Customer Inspection Entry",
        "sync_strategy": "New ERP Only",
        "actions": [],
        "steps": [
          {"idx": 1, "label": "Scan Batch", "is_primary_input": 1, "output_mapping": "scan_lot_number,lot_number"},
          {"idx": 2, "label": "Inspect (Customer Template)", "output_mapping": "result,notes"},
          {"idx": 3, "label": "Submit", "output_mapping": ""}
        ]
      },

      # -----------------------------------------------------------------------
      # PDIR_ENTRY — the ONLY P->F manufacture in finishing (terminal)
      # -----------------------------------------------------------------------
      "PDIR_ENTRY": {
        "process_code": "PDIR_ENTRY",
        "template_name": "PDIR (Finishing)",
        "process_category": "Finishing",
        "sequence": 83,
        "description": "Pre-Dispatch Inspection Report — terminal finishing step. P->F Manufacture: good qty F1-Inspection -> F1-Store (becomes F<lot>); rejected qty stays P -> F1-Rejection. Gated on Final Visual complete.",
        "icon": "badge-check",
        "is_active": 1,
        "company": "Shree Polymer Products",
        "component_name": "PDIREntry",
        "entry_role": "Quality Inspector",
        "output_doctypes": "Stock Entry, Console PDIR Entry",
        "sync_strategy": "New ERP Only",
        "warehouses": [
          {"purpose": "Source", "ops_warehouse": "F1 - Inspection - SPP", "legacy_warehouse": "F1-Inspection - SPP INDIA"},
          {"purpose": "Target", "ops_warehouse": "F1 - Store - SPP", "legacy_warehouse": "F1-Store - SPP INDIA"},
          {"purpose": "Scrap", "ops_warehouse": "F1 - Rejection - SPP", "legacy_warehouse": "U3-Rejection - SPP INDIA"}
        ],
        "actions": [
          {
            "action_id": "ops_pdir_reject_se",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_pdir_reject or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry", "stock_entry_type": "Material Transfer", "purpose": "Material Transfer",
              "company": "{{config.company}}", "items": "{{pdir_reject_se.items}}", "__submit": True
            })
          },
          {
            "action_id": "ops_pdir_manufacture",
            "action_type": "call_function",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_pdir_manufacture or 0) > 0",
            "payload_template": json.dumps({
              "method": "shree_polymer_ops.finishing.pdir_manufacture",
              "args": {
                "item": "{{pdir_manufacture.item}}",
                "good_qty": "{{pdir_manufacture.good_qty}}",
                "lot": "{{pdir_manufacture.lot}}",
                "p_batch": "{{pdir_manufacture.p_batch}}",
                "f_batch": "{{pdir_manufacture.f_batch}}",
                "source_warehouse": "{{pdir_manufacture.source_warehouse}}",
                "fg_warehouse": "{{pdir_manufacture.fg_warehouse}}",
                "company": "{{config.company}}"
              }
            })
          }
        ],
        "steps": [
          {"idx": 1, "label": "Scan Batch", "is_primary_input": 1, "output_mapping": "scan_lot_number,lot_number"},
          {"idx": 2, "label": "Inspected Weight", "output_mapping": "inspected_weight"},
          {"idx": 3, "label": "Rejection", "output_mapping": "rejected_weight,rejection_reason"},
          {"idx": 4, "label": "Submit", "output_mapping": ""}
        ]
      },

      # -----------------------------------------------------------------------
      # WEIGHT_MISMATCH_RECONCILE — adjusts batch qty on Ops via Stock Reconciliation
      # -----------------------------------------------------------------------
      "WEIGHT_MISMATCH_RECONCILE": {
        "process_code": "WEIGHT_MISMATCH_RECONCILE",
        "template_name": "Weight Mismatch Reconcile",
        "process_name": "Weight Mismatch Reconcile",
        "sync_strategy": "New ERP Only",
        "actions": [
          {
            "action_id": "ops_stock_reconciliation",
            "action_type": "create_doc",
            "target_doctype": "Stock Reconciliation",
            "condition": "target_system == 'Ops' and (has_wmt_reconcile or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Reconciliation",
              "purpose": "Stock Reconciliation",
              "company": "{{config.company}}",
              "items": "{{wmt_reconcile_se.items}}",
              "__submit": True
            })
          }
        ]
      },

      # -----------------------------------------------------------------------
      # WEIGHT_MISMATCH_TRANSFER — moves difference weight to Scrap/Rejection on Ops
      # -----------------------------------------------------------------------
      "WEIGHT_MISMATCH_TRANSFER": {
        "process_code": "WEIGHT_MISMATCH_TRANSFER",
        "template_name": "Weight Mismatch Transfer",
        "process_name": "Weight Mismatch Transfer",
        "sync_strategy": "New ERP Only",
        "actions": [
          {
            "action_id": "ops_weight_transfer",
            "action_type": "create_doc",
            "target_doctype": "Stock Entry",
            "condition": "target_system == 'Ops' and (has_wmt_transfer or 0) > 0",
            "payload_template": json.dumps({
              "doctype": "Stock Entry",
              "stock_entry_type": "Material Transfer",
              "purpose": "Material Transfer",
              "company": "{{config.company}}",
              "items": "{{wmt_transfer_se.items}}",
              "__submit": True
            })
          }
        ]
      }
    }

    for code, data in templates_data.items():
        upsert_template(code, data)

    # Seed Sync Configurations
    try:
        from shree_polymer_console.shree_polymer_console.config_seeder import run as config_run
        config_run()
    except Exception as e:
        print(f"  ⚠️  Failed to seed sync configs: {str(e)}")

    try:
        seed_material_issue_slip()
    except Exception as e:
        print(f"  ⚠️  Failed to seed Material Issue Slip print format: {str(e)}")

    frappe.db.commit()
    print("✅ Console templates setup complete!")


_MATERIAL_ISSUE_SLIP_HTML = """
<div style="font-family: monospace; width: 300px; padding: 8px;">
  <h3 style="text-align:center; margin:4px 0;">MATERIAL ISSUE SLIP</h3>
  <hr/>
  <table style="width:100%; font-size:12px;">
    <tr><td><b>Slip</b></td><td style="text-align:right;">{{ doc.name }}</td></tr>
    <tr><td><b>Date</b></td><td style="text-align:right;">{{ doc.get("entry_date") }}</td></tr>
    <tr><td><b>Item</b></td><td style="text-align:right;">{{ doc.get("item") }}</td></tr>
    <tr><td><b>Batch</b></td><td style="text-align:right;">{{ doc.get("batch_no") }}</td></tr>
    <tr><td><b>Operation</b></td><td style="text-align:right;">{{ doc.get("operation") }}</td></tr>
    <tr><td><b>Issued To</b></td><td style="text-align:right;">{{ doc.get("operator_id") }}</td></tr>
    <tr><td><b>Weight (Kg)</b></td>
        <td style="text-align:right;"><b>{{ doc.get("processed_weight") or doc.get("product_weight") }}</b></td></tr>
  </table>
  <hr/>
  <p style="text-align:center; font-size:10px;">Scan batch on return to Material Processing</p>
</div>
"""


def seed_material_issue_slip():
    """Material Issue Slip print format — usable from both Product Pickup and
    Material Processing (latest weight). Re-seeded on every migrate."""
    for dt in ("Console Finishing Pickup Entry", "Console Finishing Process Entry"):
        if not frappe.db.exists("DocType", dt):
            continue
        name = f"Material Issue Slip - {dt.split()[-2]}"  # ...Pickup / ...Process
        data = {
            "doctype": "Print Format",
            "name": name,
            "doc_type": dt,
            "standard": "No",
            "custom_format": 1,
            "print_format_type": "Jinja",
            "html": _MATERIAL_ISSUE_SLIP_HTML,
        }
        if frappe.db.exists("Print Format", name):
            pf = frappe.get_doc("Print Format", name)
            pf.update(data)
            pf.save(ignore_permissions=True)
        else:
            frappe.get_doc(data).insert(ignore_permissions=True)
    print("  ✅ Material Issue Slip print format seeded")

def upsert_template(code, data):
    """Create or update a Console Process Template with full data."""
    actions = data.get("actions", [])
    steps = data.get("steps", [])
    warehouses = data.get("warehouses", [])
    # Phase 2: inspection types declare their expected readings
    inspection_reading_specs = data.get("inspection_reading_specs", [])

    template_fields = {k: v for k, v in data.items() if k not in ["actions", "steps", "warehouses", "inspection_reading_specs"]}

    if frappe.db.exists("Console Process Template", code):
        doc = frappe.get_doc("Console Process Template", code)
        doc.update(template_fields)
        print(f"  ~ Updating {code}...")
    else:
        doc = frappe.new_doc("Console Process Template")
        doc.name = code
        doc.update(template_fields)
        print(f"  + Creating {code}...")

    # Update Actions
    doc.set("actions", [])
    for action in actions:
        doc.append("actions", action)

    # Update Steps
    doc.set("steps", [])
    for step in steps:
        doc.append("steps", step)

    # Update Warehouses
    doc.set("warehouses", [])
    for wh in warehouses:
        doc.append("warehouses", wh)

    # Update Inspection Reading Specs (only inspection-type templates use this)
    doc.set("inspection_reading_specs", [])
    for spec in inspection_reading_specs:
        doc.append("inspection_reading_specs", spec)

    doc.flags.ignore_links = True
    doc.save(ignore_permissions=True)
    frappe.db.commit()

def seed_roles():
    """Ensure core roles exist on the site."""
    roles = [
        "Mixing Operator",
        "R&D Assistant",
        "Lab Assistant",
        "Quality Inspector",
        "Quality Manager",
        "Blanker"
    ]
    for role in roles:
        if not frappe.db.exists("Role", role):
            frappe.get_doc({
                "doctype": "Role",
                "role_name": role,
                "desk_access": 1
            }).insert(ignore_permissions=True)
            print(f"  + Created Role: {role}")

if __name__ == "__main__":
    run()
