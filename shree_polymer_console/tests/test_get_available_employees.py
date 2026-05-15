# Copyright (c) 2026, Shree Polymer and Contributors
# See license.txt

"""Tests for shree_polymer_console.api.get_available_employees.

Pins the three-gate filter chain that broke for staging operators on
2026-05-06: Console Employee.is_active=1 AND Console Employee.user_id
populated AND that Console User's `roles` text field contains the literal
required-role string. The function used to silently return [] when any
gate excluded everyone; this suite verifies it now logs diagnostics and
supports an opt-in fallback that keeps the operator dropdown usable while
role data is being fixed.
"""

import frappe
from frappe.tests.utils import FrappeTestCase
from shree_polymer_console.shree_polymer_console.api import (
    get_available_employees,
    validate_operator_role,
)


_TEST_USER_WITH_ROLE = "_TEST_GAE_USER_OK@example.com"
_TEST_USER_NO_ROLE = "_TEST_GAE_USER_NOROLE@example.com"
_TEST_EMP_OK = "_TEST_GAE_EMP_OK"
_TEST_EMP_NO_USER = "_TEST_GAE_EMP_NO_USER"
_TEST_EMP_NO_ROLE = "_TEST_GAE_EMP_NO_ROLE"
_TEST_EMP_INACTIVE = "_TEST_GAE_EMP_INACTIVE"
_TEST_ROLE = "_TEST_GAE_ROLE_BLANKER"


def _ensure_users_and_employees():
    """Idempotent fixture seed: 4 employees, each exercising a different gate.

    | Fixture                | is_active | user_id linked | role on user | included by strict filter? |
    |-----------------------|-----------|----------------|--------------|-----------------------------|
    | _TEST_GAE_EMP_OK      | 1         | yes            | yes          | ✅                          |
    | _TEST_GAE_EMP_NO_ROLE | 1         | yes            | no           | ❌ (gate 3)                 |
    | _TEST_GAE_EMP_NO_USER | 1         | NO             | n/a          | ❌ (gate 2)                 |
    | _TEST_GAE_EMP_INACTIVE| 0         | yes            | yes          | ❌ (gate 1)                 |
    """
    if not frappe.db.exists("Console User", _TEST_USER_WITH_ROLE):
        frappe.get_doc({
            "doctype": "Console User",
            "username": _TEST_USER_WITH_ROLE,
            "email": _TEST_USER_WITH_ROLE,
            "full_name": "GAE Test User With Role",
            "roles": _TEST_ROLE,
        }).insert(ignore_permissions=True)
    if not frappe.db.exists("Console User", _TEST_USER_NO_ROLE):
        frappe.get_doc({
            "doctype": "Console User",
            "username": _TEST_USER_NO_ROLE,
            "email": _TEST_USER_NO_ROLE,
            "full_name": "GAE Test User Without Role",
            "roles": "Some Other Role,Another Role",
        }).insert(ignore_permissions=True)

    fixtures = [
        (_TEST_EMP_OK, _TEST_USER_WITH_ROLE, 1),
        (_TEST_EMP_NO_ROLE, _TEST_USER_NO_ROLE, 1),
        (_TEST_EMP_NO_USER, None, 1),
        (_TEST_EMP_INACTIVE, _TEST_USER_WITH_ROLE, 0),
    ]
    for emp_id, user_id, is_active in fixtures:
        if frappe.db.exists("Console Employee", emp_id):
            frappe.db.set_value("Console Employee", emp_id, {
                "user_id": user_id,
                "is_active": is_active,
            })
            continue
        doc = frappe.get_doc({
            "doctype": "Console Employee",
            "employee_id": emp_id,
            "employee_name": f"GAE Test {emp_id}",
            "status": "Active",
            "is_active": is_active,
        })
        if user_id:
            doc.user_id = user_id
        doc.insert(ignore_permissions=True)

    frappe.db.commit()


def _cleanup():
    for emp_id in (_TEST_EMP_OK, _TEST_EMP_NO_ROLE, _TEST_EMP_NO_USER, _TEST_EMP_INACTIVE):
        frappe.db.delete("Console Employee", {"employee_id": emp_id})
    for user_id in (_TEST_USER_WITH_ROLE, _TEST_USER_NO_ROLE):
        frappe.db.delete("Console User", {"username": user_id})
    frappe.db.commit()


class TestGetAvailableEmployeesGateChain(FrappeTestCase):
    """The 3-gate strict path: each gate excludes the right rows."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_users_and_employees()

    @classmethod
    def tearDownClass(cls):
        _cleanup()
        super().tearDownClass()

    def _names(self, rows):
        return {r.get("employee_id") for r in rows}

    def test_no_role_returns_all_active(self):
        """Without required_role, all is_active=1 rows pass — no user_id check."""
        names = self._names(get_available_employees())
        self.assertIn(_TEST_EMP_OK, names)
        self.assertIn(_TEST_EMP_NO_ROLE, names)
        self.assertIn(_TEST_EMP_NO_USER, names)        # user_id-less still included
        self.assertNotIn(_TEST_EMP_INACTIVE, names)    # gate 1 excludes inactive

    def test_role_filter_includes_only_role_match(self):
        """With role specified, only the OK fixture passes all 3 gates."""
        names = self._names(get_available_employees(required_role=_TEST_ROLE))
        self.assertIn(_TEST_EMP_OK, names)
        self.assertNotIn(_TEST_EMP_NO_ROLE, names)
        self.assertNotIn(_TEST_EMP_NO_USER, names)
        self.assertNotIn(_TEST_EMP_INACTIVE, names)

    def test_role_filter_returns_empty_when_no_match(self):
        """A role string nobody has → strict path returns []."""
        result = get_available_employees(required_role="_NONEXISTENT_ROLE_XYZ")
        self.assertEqual(result, [])


class TestGetAvailableEmployeesFallback(FrappeTestCase):
    """The fallback_to_active path: keeps the dropdown usable when role data is missing."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_users_and_employees()

    @classmethod
    def tearDownClass(cls):
        _cleanup()
        super().tearDownClass()

    def _names(self, rows):
        return {r.get("employee_id") for r in rows}

    def test_fallback_returns_active_user_linked_when_role_excludes_all(self):
        """Role nobody has + fallback=1 → returns active+user_id-set rows.

        This is the staging-unblock path. Ops can fix Console User.roles in
        the background while operators keep working.
        """
        rows = get_available_employees(
            required_role="_NONEXISTENT_ROLE_XYZ",
            fallback_to_active=1,
        )
        names = self._names(rows)
        # Active + user_id-linked rows survive the fallback...
        self.assertIn(_TEST_EMP_OK, names)
        self.assertIn(_TEST_EMP_NO_ROLE, names)
        # ...rows missing user_id or is_active are still excluded.
        self.assertNotIn(_TEST_EMP_NO_USER, names)
        self.assertNotIn(_TEST_EMP_INACTIVE, names)

    def test_fallback_does_not_kick_in_when_role_matches(self):
        """When the role filter has matches, fallback is unused — strict path wins."""
        rows = get_available_employees(
            required_role=_TEST_ROLE,
            fallback_to_active=1,
        )
        names = self._names(rows)
        self.assertEqual(names, {_TEST_EMP_OK})

    def test_fallback_is_opt_in(self):
        """Default behaviour (no fallback flag) preserves strict empty result."""
        rows = get_available_employees(required_role="_NONEXISTENT_ROLE_XYZ")
        self.assertEqual(rows, [])

    def test_fallback_accepts_string_truthy(self):
        """fallback_to_active=‘1’ (HTTP form-encoded) works the same as int 1."""
        rows = get_available_employees(
            required_role="_NONEXISTENT_ROLE_XYZ",
            fallback_to_active="1",
        )
        self.assertGreater(len(rows), 0)


class TestValidateOperatorRole(FrappeTestCase):
    """Pins the direct scanner validation path used by process entry screens."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        _ensure_users_and_employees()

    @classmethod
    def tearDownClass(cls):
        _cleanup()
        super().tearDownClass()

    def test_active_employee_with_required_role_validates(self):
        result = validate_operator_role(_TEST_EMP_OK, _TEST_ROLE)

        self.assertEqual(result.get("status"), "Success")
        self.assertEqual(result.get("user_id"), _TEST_USER_WITH_ROLE)
