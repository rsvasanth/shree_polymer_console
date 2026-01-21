
import frappe

def list_employees():
    employees = frappe.db.get_all("Console Employee", fields=["name", "employee_name", "user_id"])
    print(f"Console Employees Count: {len(employees)}")
    for emp in employees:
        print(f"Name: {emp.name}, Employee Name: {emp.employee_name}, User ID: {emp.user_id}")

if __name__ == "__main__":
    list_employees()
