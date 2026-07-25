# Copyright (c) 2026, Shree Polymer and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class ConsoleProcessDraft(Document):
    """A per-user, per-process saved draft of an unsubmitted process entry.

    Stores the entered form state (payload_json) so an operator can save a
    half-entered or to-be-corrected entry, reopen it later, and only then
    submit it. Saving creates NO Ops/Legacy transaction — the push happens only
    on submit, after which the draft is deleted. Drafts are private to their
    owner (see the whitelisted API in api.py, which scopes every read/write to
    frappe.session.user).
    """

    pass
