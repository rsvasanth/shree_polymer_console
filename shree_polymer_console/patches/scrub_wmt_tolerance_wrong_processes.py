"""One-shot scrub: remove weight-tolerance keys from processes that should
not have them.

Earlier runs of seed_weight_mismatch_tolerance seeded tolerances on
DEFLASH_RECEIVING and U1_DISPATCH by mistake. Per the canonical business
rule, the Weight Mismatch Tracker only fires from operator-side physical
weighing, which happens on DEFLASH_DISPATCH and U1_RECEIVE only.

Since the original seeder patch is tracked as already-executed on existing
sites, a new patch entry is needed to clean those sites up automatically.

Idempotent: a no-op when the keys are already absent.
"""

from shree_polymer_console.patches.seed_weight_mismatch_tolerance import execute as _seed_execute


def execute():
    # Re-run the master tolerance patch; it now scrubs the wrong processes
    # in addition to seeding the right ones.
    _seed_execute()
