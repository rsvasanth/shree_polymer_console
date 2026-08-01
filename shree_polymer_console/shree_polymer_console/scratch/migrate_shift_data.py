import sys
import frappe
from frappe.utils import flt, getdate
from datetime import timedelta

def format_time(t):
    if not t:
        return None
    if isinstance(t, str):
        return t
    if isinstance(t, timedelta):
        total_seconds = int(t.total_seconds())
        hours = total_seconds // 3600
        minutes = (total_seconds % 3600) // 60
        seconds = total_seconds % 60
        return f"{hours:02d}:{minutes:02d}:{seconds:02d}"
    return str(t)

def migrate():
    # 1. Connect to spp15.local to fetch legacy records
    print("Connecting to spp15.local to fetch legacy shift & employee records...")
    frappe.init(site="spp15.local")
    frappe.connect()

    # Fetch Shift Types
    shift_types = frappe.get_all("Shift Type", fields=["*"])
    print(f"Fetched {len(shift_types)} Shift Types from spp15.local.")

    # Fetch Shift Assignments
    shift_assignments = frappe.get_all("Shift Assignment", fields=["*"])
    print(f"Fetched {len(shift_assignments)} Shift Assignments from spp15.local.")

    # Fetch Shift Requests
    shift_requests = frappe.get_all("Shift Request", fields=["*"])
    print(f"Fetched {len(shift_requests)} Shift Requests from spp15.local.")

    # Fetch referenced Employees
    employees = set()
    for sa in shift_assignments:
        if sa.get("employee"):
            employees.add(sa["employee"])
    for sr in shift_requests:
        if sr.get("employee"):
            employees.add(sr["employee"])

    employee_docs = {}
    for emp_id in employees:
        if frappe.db.exists("Employee", emp_id):
            employee_docs[emp_id] = frappe.get_doc("Employee", emp_id).as_dict()
    print(f"Fetched details for {len(employee_docs)} referenced Employees.")

    # Disconnect from legacy
    frappe.destroy()

    # 2. Connect to 25spp.local (Ops) to insert/update records
    print("\nConnecting to 25spp.local to migrate records...")
    frappe.init(site="25spp.local")
    frappe.connect()

    # Migrate referenced Employees first
    for emp_id, emp_data in employee_docs.items():
        if not frappe.db.exists("Employee", emp_id):
            print(f"Migrating Employee {emp_id} ({emp_data.get('employee_name')})...")
            
            # Map branch
            branch = emp_data.get("branch")
            if branch and not frappe.db.exists("Branch", branch):
                print(f"  Branch '{branch}' missing in 25spp.local. Creating it...")
                br_doc = frappe.get_doc({"doctype": "Branch", "branch": branch})
                br_doc.flags.ignore_validate = True
                br_doc.flags.ignore_mandatory = True
                br_doc.insert(ignore_permissions=True)
            
            # Map designation
            designation = emp_data.get("designation")
            if designation and not frappe.db.exists("Designation", designation):
                print(f"  Designation '{designation}' missing in 25spp.local. Creating it...")
                dg_doc = frappe.get_doc({"doctype": "Designation", "designation_name": designation})
                dg_doc.flags.ignore_validate = True
                dg_doc.flags.ignore_mandatory = True
                dg_doc.insert(ignore_permissions=True)

            # Map employment type
            emp_type = emp_data.get("employment_type")
            if emp_type and not frappe.db.exists("Employment Type", emp_type):
                print(f"  Employment Type '{emp_type}' missing. Creating it...")
                et_doc = frappe.get_doc({"doctype": "Employment Type", "employee_type_name": emp_type})
                et_doc.flags.ignore_validate = True
                et_doc.flags.ignore_mandatory = True
                et_doc.insert(ignore_permissions=True)

            # Clean and prepare the dict
            new_emp = frappe.new_doc("Employee")
            new_emp.update(emp_data)
            new_emp.company = "Shree Polymer Products"
            # Remove fields that might cause issue on insert
            for key in ["name", "lft", "rgt", "old_parent", "creation", "modified", "modified_by", "owner"]:
                new_emp.set(key, None)
            new_emp.name = emp_id
            
            new_emp.flags.ignore_validate = True
            new_emp.flags.ignore_mandatory = True
            new_emp.insert(ignore_permissions=True, ignore_links=True)
            print(f"  ✅ Employee {emp_id} successfully migrated.")
        else:
            print(f"Employee {emp_id} already exists in 25spp.local.")

    # Migrate Shift Types
    for st in shift_types:
        st_name = st["name"]
        print(f"Migrating Shift Type '{st_name}'...")
        
        # Map shift series
        name_lower = st_name.lower()
        if "8 hours - 1" in name_lower or "8 hours-1" in name_lower:
            series = "A"
        elif "8 hours - 2" in name_lower or "8 hours-2" in name_lower or "8 hours  - 2" in name_lower:
            series = "B"
        elif "8 hours - 3" in name_lower or "8 hours-3" in name_lower:
            series = "C"
        elif "12 hours - 1" in name_lower:
            series = "A"
        elif "12 hours - 2" in name_lower:
            series = "B"
        else:
            series = "GS"

        # Check holiday list and set to None if missing on 25spp.local
        holiday_list = st.get("holiday_list")
        if holiday_list and not frappe.db.exists("Holiday List", holiday_list):
            holiday_list = None

        start_time_str = format_time(st.get("start_time"))
        end_time_str = format_time(st.get("end_time"))

        if not frappe.db.exists("Shift Type", st_name):
            new_st = frappe.new_doc("Shift Type")
            new_st.update(st)
            for key in ["name", "creation", "modified", "modified_by", "owner"]:
                new_st.set(key, None)
            new_st.name = st_name
            new_st.shift_series = series
            new_st.holiday_list = holiday_list
            new_st.start_time = start_time_str
            new_st.end_time = end_time_str
            new_st.flags.ignore_validate = True
            new_st.flags.ignore_mandatory = True
            new_st.insert(ignore_permissions=True, ignore_links=True)
            print(f"  ✅ Created Shift Type '{st_name}' with series '{series}'")
        else:
            # Update existing
            existing_st = frappe.get_doc("Shift Type", st_name)
            existing_st.shift_series = series
            existing_st.holiday_list = holiday_list
            existing_st.start_time = start_time_str
            existing_st.end_time = end_time_str
            existing_st.flags.ignore_validate = True
            existing_st.flags.ignore_mandatory = True
            existing_st.save(ignore_permissions=True)
            print(f"  ✅ Updated existing Shift Type '{st_name}' with series '{series}'")

    # Migrate Shift Assignments
    for sa in shift_assignments:
        sa_name = sa["name"]
        if not frappe.db.exists("Shift Assignment", sa_name):
            print(f"Migrating Shift Assignment '{sa_name}'...")
            original_docstatus = sa.get("docstatus", 0)
            
            new_sa = frappe.new_doc("Shift Assignment")
            new_sa.update(sa)
            for key in ["name", "creation", "modified", "modified_by", "owner"]:
                new_sa.set(key, None)
            new_sa.name = sa_name
            new_sa.company = "Shree Polymer Products"
            new_sa.docstatus = 0 # Force draft during insert
            
            new_sa.flags.ignore_validate = True
            new_sa.flags.ignore_mandatory = True
            new_sa.insert(ignore_permissions=True, ignore_links=True)
            
            if original_docstatus != 0:
                frappe.db.set_value("Shift Assignment", sa_name, "docstatus", original_docstatus)
            print(f"  ✅ Created Shift Assignment '{sa_name}' (docstatus: {original_docstatus})")
        else:
            print(f"Shift Assignment '{sa_name}' already exists.")

    # Migrate Shift Requests
    for sr in shift_requests:
        sr_name = sr["name"]
        if not frappe.db.exists("Shift Request", sr_name):
            print(f"Migrating Shift Request '{sr_name}'...")
            original_docstatus = sr.get("docstatus", 0)
            
            new_sr = frappe.new_doc("Shift Request")
            new_sr.update(sr)
            for key in ["name", "creation", "modified", "modified_by", "owner"]:
                new_sr.set(key, None)
            new_sr.name = sr_name
            new_sr.company = "Shree Polymer Products"
            new_sr.approver = sr.get("approver") or "Administrator"
            new_sr.docstatus = 0 # Force draft during insert
            
            new_sr.flags.ignore_validate = True
            new_sr.flags.ignore_mandatory = True
            new_sr.insert(ignore_permissions=True, ignore_links=True)
            
            if original_docstatus != 0:
                frappe.db.set_value("Shift Request", sr_name, "docstatus", original_docstatus)
            print(f"  ✅ Created Shift Request '{sr_name}' (docstatus: {original_docstatus})")
        else:
            print(f"Shift Request '{sr_name}' already exists.")

    frappe.db.commit()
    frappe.destroy()
    print("\n✅ Migration to 25spp.local (Ops) completed successfully!")

if __name__ == "__main__":
    migrate()
