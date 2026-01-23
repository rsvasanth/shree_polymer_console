
import frappe
import json
import os
from shree_polymer_console.shree_polymer_console.api import submit_process

def run():
    input_file = "/Users/alphaworkz/frappe-bench/user_context.json"
    
    if not os.path.exists(input_file):
        print(f"File not found: {input_file}")
        return

    with open(input_file, "r") as f:
        input_data = json.load(f)
    
    context = input_data.get("context", input_data)
    
    print("🚀 Sending full process submission to Ops...")
    try:
        result = submit_process(context)
        print("\n✅ Response from Ops:")
        print(json.dumps(result, indent=2))
        
    except Exception as e:
        print(f"❌ Error during submission: {e}")
        import traceback
        traceback.print_exc()

if __name__ == "__main__":
    run()
