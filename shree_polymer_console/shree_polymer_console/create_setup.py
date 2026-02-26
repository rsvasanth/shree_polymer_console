"""
System Setup Operations - Page + API

Creates a Desk page with buttons to run system setup tasks:
- Seed Console Process Templates
- Reinitialize System Configs

Run: bench --site [site] execute create_setup.create_page
"""

import frappe
import json


def create_page():
    """Create the System Setup Operations Desk page."""
    
    # Create the page
    if not frappe.db.exists("Page", "system-setup-operation"):
        page = frappe.get_doc({
            "doctype": "Page",
            "page_name": "system-setup-operation",
            "title": "System Setup Operations",
            "module": "Shree Polymer Console",
            "standard": "Yes"
        })
        page.insert(ignore_permissions=True)
        print("✅ Page 'system-setup-operation' created")
    else:
        print("⚠️  Page already exists")
    
    frappe.db.commit()


@frappe.whitelist()
def run_console_seeder():
    """Seed Console Process Templates."""
    try:
        from shree_polymer_console.shree_polymer_console.console_template_seeder import run as seed_run
        seed_run()
        return {"status": "Success", "message": "Console templates seeded"}
    except Exception as e:
        frappe.log_error(f"Console seeder failed: {str(e)}", "System Setup Error")
        return {"status": "Failed", "message": str(e)}


@frappe.whitelist()
def run_legacy_seeder():
    """Seed Legacy Bridge Mappings (if legacy site)."""
    try:
        from shree_polymer_legacy_bridge.legacy_bridge_seeder import run as legacy_run
        legacy_run()
        return {"status": "Success", "message": "Legacy mappings seeded"}
    except ImportError:
        return {"status": "Skipped", "message": "Legacy bridge app not installed"}
    except Exception as e:
        frappe.log_error(f"Legacy seeder failed: {str(e)}", "System Setup Error")
        return {"status": "Failed", "message": str(e)}


@frappe.whitelist()
def reinitialize_system_configs():
    """Reinitialize system configurations - seed all configs."""
    try:
        # Seed Console Templates
        try:
            from shree_polymer_console.shree_polymer_console.console_template_seeder import run as seed_run
            seed_run()
            console_msg = "Console templates seeded"
        except Exception as e:
            console_msg = f"Console: {str(e)}"
        
        # Seed Legacy Mappings (will be skipped if not installed)
        try:
            from shree_polymer_legacy_bridge.legacy_bridge_seeder import run as legacy_run
            legacy_run()
            legacy_msg = "Legacy mappings seeded"
        except ImportError:
            legacy_msg = "Legacy bridge not installed (skipped)"
        except Exception as e:
            legacy_msg = f"Legacy: {str(e)}"
        
        return {
            "status": "Success", 
            "message": f"{console_msg}. {legacy_msg}."
        }
    except Exception as e:
        frappe.log_error(f"System config reinit failed: {str(e)}", "System Setup Error")
        return {"status": "Failed", "message": str(e)}


def create_page_with_buttons():
    """Create a proper Desk page with inline styles and buttons."""
    
    page_content = """
<div class="system-setup-page" style="padding: 20px;">
    <h1>System Setup Operations</h1>
    <p class="text-muted">Initialize system configurations, seed templates, and sync mappings.</p>
    
    <div class="setup-actions" style="margin-top: 30px;">
        
        <div class="action-card" style="border: 1px solid #d1d8dd; border-radius: 8px; padding: 20px; margin-bottom: 15px;">
            <h4>📋 Console Process Templates</h4>
            <p>Seed all process templates (Mixing, Compound Inspection, Deviation)</p>
            <button class="btn btn-primary" onclick="run_seeder('console')">
                Seed Templates
            </button>
        </div>
        
        <div class="action-card" style="border: 1px solid #d1d8dd; border-radius: 8px; padding: 20px; margin-bottom: 15px;">
            <h4>🔗 Legacy Bridge Mappings</h4>
            <p>Seed legacy sync mappings (if legacy bridge is installed)</p>
            <button class="btn btn-primary" onclick="run_seeder('legacy')">
                Seed Legacy Mappings
            </button>
        </div>
        
        <div class="action-card" style="border: 1px solid #d1d8dd; border-radius: 8px; padding: 20px; margin-bottom: 15px; background-color: #f8f9fa;">
            <h4>🚀 Run Full Setup</h4>
            <p>Run all seeders in sequence (Console + Legacy)</p>
            <button class="btn btn-success_seeder('all" onclick="run')">
                Initialize System
            </button>
        </div>
        
    </div>
    
    <div id="setup-result" class="alert" style="display: none; margin-top: 20px;"></div>
    
    <script>
        function run_seeder(type) {
            var btn = $('.btn');
            btn.prop('disabled', true);
            
            var method = 'create_setup.run_console_seeder';
            if (type === 'legacy') method = 'create_setup.run_legacy_seeder';
            if (type === 'all') method = 'create_setup.reinitialize_system_configs';
            
            $('#setup-result').hide().removeClass('alert-success alert-danger');
            
            frappe.call({
                method: method,
                callback: function(r) {
                    btn.prop('disabled', false);
                    if (r.message) {
                        $('#setup-result')
                            .html(r.message.status + ': ' + r.message.message)
                            .addClass(r.message.status === 'Success' ? 'alert-success' : 'alert-danger')
                            .show();
                    }
                },
                error: function(r) {
                    btn.prop('disabled', false);
                    $('#setup-result')
                        .html('Error: ' + r.message)
                        .addClass('alert-danger')
                        .show();
                }
            });
        }
    </script>
</div>
    """
    
    # Create or update the page
    if frappe.db.exists("Page", "system-setup-operation"):
        page = frappe.get_doc("Page", "system-setup-operation")
    else:
        page = frappe.get_doc({
            "doctype": "Page",
            "page_name": "system-setup-operation",
            "title": "System Setup Operations",
            "module": "Shree Polymer Console",
            "standard": "Yes"
        })
    
    # Note: Pages in newer Frappe don't support inline content easily
    # Instead we'll create a Page that redirects to a web page or use a DocType
    
    frappe.db.commit()
    return page


if __name__ == "__main__":
    create_page()
    print("✅ Setup complete. Visit: /app/system-setup-operation")
