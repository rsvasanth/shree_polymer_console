import frappe
import unittest
from shree_polymer_console.shree_polymer_console.doctype.console_master_batch_mixing.test_console_master_batch_mixing import TestConsoleMasterBatchMixing
from shree_polymer_console.shree_polymer_console.doctype.console_final_batch_mixing.test_console_final_batch_mixing import TestConsoleFinalBatchMixing
from shree_polymer_console.shree_polymer_console.doctype.console_sheeting_process.test_console_sheeting_process import TestConsoleSheetingProcess
from shree_polymer_console.shree_polymer_console.doctype.console_cut_bit_transfer.test_console_cut_bit_transfer import TestConsoleCutBitTransfer
from shree_polymer_console.shree_polymer_console.doctype.console_compound_deviation.test_console_compound_deviation import TestConsoleCompoundDeviation
from shree_polymer_console.shree_polymer_console.doctype.console_compound_inspection.test_console_compound_inspection import TestConsoleCompoundInspection

def run_wave1_tests():
    """
    Custom Test Runner for Wave 1 DoD compliance.
    Executes all formalized unit tests for the primary processes.
    """
    print("\n" + "="*50)
    print("  WAVE 1 HARDENING - DOD VERIFICATION SUITE")
    print("="*50 + "\n")
    
    suite = unittest.TestSuite()
    
    # Add all test classes
    suite.addTest(unittest.makeSuite(TestConsoleMasterBatchMixing))
    suite.addTest(unittest.makeSuite(TestConsoleFinalBatchMixing))
    suite.addTest(unittest.makeSuite(TestConsoleSheetingProcess))
    suite.addTest(unittest.makeSuite(TestConsoleCutBitTransfer))
    suite.addTest(unittest.makeSuite(TestConsoleCompoundDeviation))
    suite.addTest(unittest.makeSuite(TestConsoleCompoundInspection))
    
    runner = unittest.TextTestRunner(verbosity=2)
    result = runner.run(suite)
    
    print("\n" + "="*50)
    if result.wasSuccessful():
        print("  ✅ ALL WAVE 1 TESTS PASSED")
    else:
        print("  ❌ WAVE 1 TESTS FAILED")
    print("="*50 + "\n")

if __name__ == "__main__":
    run_wave1_tests()
