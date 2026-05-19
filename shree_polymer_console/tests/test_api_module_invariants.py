"""Module-level invariants for shree_polymer_console.api.

These are static checks (no Frappe runtime needed) that fail loudly if the
api.py module reintroduces patterns we've explicitly outlawed:

1. Duplicate top-level function definitions — Python silently keeps the last
   def, making the earlier copies dead code that looks live. This file used
   to have three such pairs (apply_clip_updates / apply_bin_updates /
   apply_qi_updates); see commit history of api.py for context.
2. f-string-interpolated SQL where the interpolated fragment is anything
   other than a known-safe whitelist of identifiers/clauses. Today the only
   tolerated f-string SQL builds `WHERE {where_clause}` from a hard-coded
   allow-list of fragments in `get_inspection_review_history`.
"""

import ast
import os
import unittest

API_PY = os.path.join(
    os.path.dirname(__file__),
    "..",
    "shree_polymer_console",
    "api.py",
)


def _load_module() -> ast.Module:
    with open(API_PY, encoding="utf-8") as fh:
        return ast.parse(fh.read(), filename=API_PY)


class TestApiModuleInvariants(unittest.TestCase):
    def test_no_duplicate_top_level_defs(self):
        module = _load_module()
        names: list[str] = []
        for node in module.body:
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                names.append(node.name)

        seen: dict[str, int] = {}
        for name in names:
            seen[name] = seen.get(name, 0) + 1
        duplicates = {n: c for n, c in seen.items() if c > 1}
        self.assertFalse(
            duplicates,
            f"Duplicate top-level function definitions in api.py: {duplicates}. "
            "Python silently keeps the last def — rename, merge, or move the duplicate "
            "into a different module.",
        )

    def test_fstring_sql_is_allow_listed(self):
        """Any new f-string SQL must be explicitly whitelisted here."""
        module = _load_module()
        offenders: list[tuple[int, str]] = []
        for node in ast.walk(module):
            if not isinstance(node, ast.Call):
                continue
            func = node.func
            attr = getattr(func, "attr", None)
            if attr != "sql":
                continue
            if not node.args:
                continue
            first = node.args[0]
            if isinstance(first, ast.JoinedStr):
                offenders.append((first.lineno, ast.unparse(first)[:80]))

        # Known-safe sites (audited). Update this set ONLY after manually
        # verifying the f-string interpolates allow-listed identifiers/clauses,
        # not user-supplied values.
        ALLOWED_LINES = {88, 105}  # get_inspection_review_history: where_clause
        unauthorized = [(ln, snippet) for ln, snippet in offenders if ln not in ALLOWED_LINES]
        self.assertFalse(
            unauthorized,
            "Unauthorized f-string SQL in api.py at lines: "
            f"{unauthorized}. Use %(name)s parameter binding instead, or add the "
            "line to ALLOWED_LINES with a written justification.",
        )


if __name__ == "__main__":
    unittest.main()
