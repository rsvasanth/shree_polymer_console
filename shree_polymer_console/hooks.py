app_name = "shree_polymer_console"
app_title = "Shree Polymer Console"
app_publisher = "Shree Polymer"
app_description = "Console application for Shree Polymer"
app_email = "rsvasanth@gmail.com"
app_license = "mit"

# Apps
# ------------------

# required_apps = []

# Each item in the list will be shown as an app in the apps page
# add_to_apps_screen = [
# 	{
# 		"name": "shree_polymer_console",
# 		"logo": "/assets/shree_polymer_console/logo.png",
# 		"title": "Shree Polymer Console",
# 		"route": "/shree_polymer_console",
# 		"has_permission": "shree_polymer_console.api.permission.has_app_permission"
# 	}
# ]

# Includes in <head>
# ------------------

# include js, css files in header of desk.html
# app_include_css = "/assets/shree_polymer_console/css/shree_polymer_console.css"
# app_include_js = "/assets/shree_polymer_console/js/shree_polymer_console.js"

# include js, css files in header of web template
# web_include_css = "/assets/shree_polymer_console/css/shree_polymer_console.css"
# web_include_js = "/assets/shree_polymer_console/js/shree_polymer_console.js"

# include custom scss in every website theme (without file extension ".scss")
# website_theme_scss = "shree_polymer_console/public/scss/website"

# include js, css files in header of web form
# webform_include_js = {"doctype": "public/js/doctype.js"}
# webform_include_css = {"doctype": "public/css/doctype.css"}

# include js in page
# page_js = {"page" : "public/js/file.js"}

# include js in doctype views
# doctype_js = {"doctype" : "public/js/doctype.js"}
# doctype_list_js = {"doctype" : "public/js/doctype_list.js"}
# doctype_tree_js = {"doctype" : "public/js/doctype_tree.js"}
# doctype_calendar_js = {"doctype" : "public/js/doctype_calendar.js"}

# Svg Icons
# ------------------
# include app icons in desk
# app_include_icons = "shree_polymer_console/public/icons.svg"

# Home Pages
# ----------

# application home page (will override Website Settings)
# home_page = "login"

# website user home page (by Role)
# role_home_page = {
# 	"Role": "home_page"
# }

# Generators
# ----------

# automatically create page for each record of this doctype
# website_generators = ["Web Page"]

# Jinja
# ----------

# add methods and filters to jinja environment
# jinja = {
# 	"methods": "shree_polymer_console.utils.jinja_methods",
# 	"filters": "shree_polymer_console.utils.jinja_filters"
# }

# Installation
# ------------

# before_install = "shree_polymer_console.install.before_install"
# after_install = "shree_polymer_console.install.after_install"

after_migrate = [
    "shree_polymer_console.shree_polymer_console.seed_sync_configs.initialize_sync_configs",
    "shree_polymer_console.shree_polymer_console.seed_compound_inspection.seed_compound_inspection_template",
    "shree_polymer_console.shree_polymer_console.seed_compound_inspection.seed_compound_inspection_legacy_mapping",
    "shree_polymer_console.shree_polymer_console.create_exception_log.create_exception_log_doctype",
    "shree_polymer_console.shree_polymer_console.seed_compound_deviation.seed_compound_deviation_template",
    "shree_polymer_console.shree_polymer_console.seed_compound_deviation.seed_compound_deviation_legacy_mapping",
]

# Uninstallation
# ------------

# before_uninstall = "shree_polymer_console.uninstall.before_uninstall"
# after_uninstall = "shree_polymer_console.uninstall.after_uninstall"

# Integration Setup
# ------------------
# To set up dependencies/integrations with other apps
# Name of the app being installed is passed as an argument

# before_app_install = "shree_polymer_console.utils.before_app_install"
# after_app_install = "shree_polymer_console.utils.after_app_install"

# Integration Cleanup
# -------------------
# To clean up dependencies/integrations with other apps
# Name of the app being uninstalled is passed as an argument

# before_app_uninstall = "shree_polymer_console.utils.before_app_uninstall"
# after_app_uninstall = "shree_polymer_console.utils.after_app_uninstall"

# Desk Notifications
# ------------------
# See frappe.core.notifications.get_notification_config

# notification_config = "shree_polymer_console.notifications.get_notification_config"

# Permissions
# -----------
# Permissions evaluated in scripted ways

# permission_query_conditions = {
# 	"Event": "frappe.desk.doctype.event.event.get_permission_query_conditions",
# }
#
# has_permission = {
# 	"Event": "frappe.desk.doctype.event.event.has_permission",
# }

# DocType Class
# ---------------
# Override standard doctype classes

# override_doctype_class = {
# 	"ToDo": "custom_app.overrides.CustomToDo"
# }

# Document Events
# ---------------
# Hook on document methods and events

# doc_events = {
# 	"*": {
# 		"on_update": "method",
# 		"on_cancel": "method",
# 		"on_trash": "method"
# 	}
# }

# Scheduled Tasks
# ---------------

scheduler_events = {
    "hourly": [
        "shree_polymer_console.shree_polymer_console.sync_handler.scheduled_master_sync"
    ],
    "cron": {
        # High-frequency Master Data sync & Health Check (15 seconds)
        "*/15 * * * * *": [
            "shree_polymer_console.shree_polymer_console.sync_handler.scheduled_master_sync",
            "shree_polymer_console.shree_polymer_console.sync_handler.check_connection_health",
            "shree_polymer_console.shree_polymer_console.api.retry_pending_transactions"
        ],
        # Delta stock sync every 30 seconds
        "*/30 * * * * *": [
            "shree_polymer_console.shree_polymer_console.stock_sync.sync_stock_deltas"
        ],
        # Full snapshot sync every 30 minutes (safety net)
        "*/30 * * * *": [
            "shree_polymer_console.shree_polymer_console.stock_sync.sync_stock_snapshot"
        ]
    }
}

# Testing
# -------

# before_tests = "shree_polymer_console.install.before_tests"

# Overriding Methods
# ------------------------------
#
# override_whitelisted_methods = {
# 	"frappe.desk.doctype.event.event.get_events": "shree_polymer_console.event.get_events"
# }
#
# each overriding function accepts a `data` argument;
# generated from the base implementation of the doctype dashboard,
# along with any modifications made in other Frappe apps
# override_doctype_dashboards = {
# 	"Task": "shree_polymer_console.task.get_dashboard_data"
# }

# exempt linked doctypes from being automatically cancelled
#
# auto_cancel_exempted_doctypes = ["Auto Repeat"]

# Ignore links to specified DocTypes when deleting documents
# -----------------------------------------------------------

# ignore_links_on_delete = ["Communication", "ToDo"]

# Request Events
# ----------------
# before_request = ["shree_polymer_console.utils.before_request"]
# after_request = ["shree_polymer_console.utils.after_request"]

# Job Events
# ----------
# before_job = ["shree_polymer_console.utils.before_job"]
# after_job = ["shree_polymer_console.utils.after_job"]

# User Data Protection
# --------------------

# user_data_fields = [
# 	{
# 		"doctype": "{doctype_1}",
# 		"filter_by": "{filter_by}",
# 		"redact_fields": ["{field_1}", "{field_2}"],
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_2}",
# 		"filter_by": "{filter_by}",
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_3}",
# 		"strict": False,
# 	},
# 	{
# 		"doctype": "{doctype_4}"
# 	}
# ]

# Authentication and authorization
# --------------------------------

# auth_hooks = [
# 	"shree_polymer_console.auth.validate"
# ]

# Automatically update python controller files with type annotations for this app.
# export_python_type_annotations = True

# default_log_clearing_doctypes = {
# 	"Logging DocType Name": 30  # days to retain logs
# }


website_route_rules = [{'from_route': '/dashboard/<path:app_path>', 'to_route': 'dashboard'},]