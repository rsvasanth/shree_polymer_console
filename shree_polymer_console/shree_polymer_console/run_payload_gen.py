
import frappe
import json
import os
from shree_polymer_console.shree_polymer_console.api import build_transaction_payload

def run():
    input_file = "/Users/alphaworkz/frappe-bench/user_context.json"
    output_file = "/Users/alphaworkz/frappe-bench/final_transaction_payload.json"
    
    if not os.path.exists(input_file):
        print(f"File not found: {input_file}")
        return

    with open(input_file, "r") as f:
        input_data = json.load(f)
    
    # We only need the context for build_transaction_payload
    context = input_data.get("context", input_data)
    
    print("Generating full payload from context using latest template...")
    try:
        final_payload = build_transaction_payload(context)
        
        with open(output_file, "w") as f:
            json.dump(final_payload, f, indent=2)
            
        print(f"✅ Successfully generated {output_file}")
        
    except Exception as e:
        print(f"❌ Error: {e}")
        import traceback
        traceback.print_exc()

if __name__ == "__main__":
    run()
