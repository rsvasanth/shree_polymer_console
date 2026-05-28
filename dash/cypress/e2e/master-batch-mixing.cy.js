/// <reference types="cypress" />

const appUrl = (path = '') => `${Cypress.config('baseUrl').replace(/\/$/, '')}${path}`

const login = () => {
  cy.login()
  cy.location('pathname', { timeout: 20000 }).should('not.eq', '/login')
}

const openProcess = (processCode, title) => {
  cy.visit(appUrl())
  cy.contains('Command Center', { timeout: 30000 }).should('be.visible')
  cy.window().then((win) => {
    win.dispatchEvent(new win.CustomEvent('navigate', {
      detail: { page: 'process', processCode },
    }))
  })
  cy.contains(title, { timeout: 30000 }).should('be.visible')
}

// ==========================================
// 1. MOCK DRY RUN TEST SUITE
// ==========================================
describe('Master Batch Mixing - Mock Dry Run UI Test', () => {
  beforeEach(() => {
    // Intercept available employees (Mixing Operator)
    cy.intercept('GET', '**/api/method/shree_polymer_console.shree_polymer_console.api.get_available_employees*', {
      body: {
        message: [
          { employee_id: 'HR-EMP-00482', employee_name: 'Mixing Operator 1' }
        ]
      }
    }).as('getEmployees')

    // Intercept available produced items (Master Batch group)
    cy.intercept('GET', '**/api/method/shree_polymer_console.shree_polymer_console.api.get_available_items*', {
      body: {
        message: [
          { name: 'MB_EH0039', item_name: 'Master Batch EH0039', item_group: 'Master Batch' }
        ]
      }
    }).as('getItems')

    // Intercept fetch BOM for produced item
    cy.intercept('POST', '**/api/method/shree_polymer_console.shree_polymer_console.api.get_bom_for_produced_item', {
      body: {
        message: {
          status: 'Success',
          bom: {
            name: 'BOM-MB_EH0039-001',
            item: 'MB_EH0039',
            item_name: 'Master Batch EH0039',
            uom: 'Kg',
            workstation: 'Mixing Station',
            operation: 'Master Batch Mixing'
          },
          bom_items: [
            { item_code: 'B_EH0039', item_name: 'Base Batch EH0039', qty: 18.0, uom: 'Kg' }
          ]
        }
      }
    }).as('getBOM')

    // Intercept raw material barcode validation
    cy.intercept('POST', '**/api/method/shree_polymer_console.shree_polymer_console.api.validate_rm_barcode', {
      body: {
        message: {
          status: 'Success',
          stock: {
            item_code: 'B_EH0039',
            item_name: 'Base Batch EH0039',
            batch_no: '26D28X1002',
            spp_batch_no: '26D28X1002',
            barcode: '26D28X1002',
            mix_barcode: '26D28X1002',
            warehouse: 'Mixing - SPP',
            available_qty: 18.0,
            uom: 'Kg'
          }
        }
      }
    }).as('validateBarcode')

    // Intercept initialize submission
    cy.intercept('POST', '**/api/method/shree_polymer_console.shree_polymer_console.api.initialize_submission', {
      body: {
        message: {
          status: 'Success',
          reference_id: 'MBM-MOCK-1716800000000',
          target_logs: [
            { target: 'Ops', log_name: 'CS-LOG-00003' },
            { target: 'Legacy', log_name: 'CS-LOG-00004' }
          ]
        }
      }
    }).as('initSubmission')

    // Intercept execute submission steps (Ops & Legacy)
    cy.intercept('POST', '**/api/method/shree_polymer_console.shree_polymer_console.api.execute_submission_step', {
      body: {
        message: {
          status: 'Success',
          result: {
            status: 'Success',
            impacted_balances: [
              {
                item_code: 'MB_EH0039',
                warehouse: 'Mixing - SPP',
                batch_no: 'MB-BATCH-001',
                actual_qty: 18.0,
                stock_uom: 'Kg'
              }
            ],
            generated_barcodes: [
              {
                item_code: 'MB_EH0039',
                mix_barcode: 'MBM-MOCK-1716800000000-MB',
                spp_batch_number: 'MBM-MOCK-1716800000000-MB'
              }
            ]
          }
        }
      }
    }).as('executeStep')

    // Intercept save mixing label (printing)
    cy.intercept('POST', '**/api/method/shree_polymer_console.shree_polymer_console.api.save_mixing_label', {
      body: {
        message: {
          status: 'Success',
          barcode_image: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
        }
      }
    }).as('saveLabel')

    login()
  })

  it('performs a mock interactive Master Batch Mixing workflow (No DB Side Effects)', () => {
    openProcess('MASTER_BATCH_MIXING', 'Master Batch Mixing')
    cy.wait(['@getEmployees', '@getItems'])

    // Select Operator
    cy.contains('button[role="combobox"]', 'Select operator...').click()
    cy.contains('Mixing Operator 1').click()

    // Select Produced Item
    cy.get('#produced-item-select').click()
    cy.contains('MB_EH0039').click()
    cy.wait('@getBOM')

    // Scan Barcode
    cy.get('input[placeholder*="barcode"]').type('26D28X1002{enter}')
    cy.wait('@validateBarcode')

    // Input Qty
    cy.get('input[placeholder="0.000"]').type('18.0')

    // Complete Mixing
    cy.contains('button', 'COMPLETE MIXING').should('not.be.disabled').click()

    // Submit
    cy.contains('button', 'SUBMIT TO ERP').click()
    cy.wait('@initSubmission')
    cy.wait(['@executeStep', '@executeStep'])

    // Verify dialog
    cy.contains('Transaction Successful').should('be.visible')
    cy.contains('MB-BATCH-001').should('be.visible')

    // Close Dialog
    cy.contains('button', 'Confirm & Continue').click()
  })
})

// ==========================================
// 2. REAL DATABASE TRANSACTION TEST SUITE
// ==========================================
describe('Master Batch Mixing - Real Database E2E Integration Test', () => {
  const allowRealSubmit = Cypress.env('allowRealMasterBatchMixingSubmit') === true ||
    Cypress.env('allowRealMasterBatchMixingSubmit') === 'true'

  const operatorId = Cypress.env('mbmOperator') || 'HR-EMP-00117'
  const producedItem = Cypress.env('mbmProducedItem') || 'MB_55EC01'
  const producedQty = Number(Cypress.env('mbmProducedQty') || 18.0)
  const sourceBatch = Cypress.env('mbmSourceBatch') || '26D03X101'

  beforeEach(() => {
    login()
  })

  it('submits a real Master Batch Mixing transaction to console-dev.local and triggers spp15 / 25spp synchronization', function () {
    if (!allowRealSubmit) {
      cy.log('Skipped: Enable real E2E transactions by setting env variable allowRealMasterBatchMixingSubmit=true')
      this.skip()
    }

    openProcess('MASTER_BATCH_MIXING', 'Master Batch Mixing')

    // 1. Select Operator
    cy.contains('button[role="combobox"]', 'Select operator...').click()
    cy.contains(operatorId).click()

    // 2. Select Produced Item
    cy.get('#produced-item-select').click()
    cy.contains(producedItem).click()

    // 3. Scan real batch barcode from database
    cy.get('input[placeholder*="barcode"]').type(`${sourceBatch}{enter}`)

    // 4. Input Yield Quantity
    cy.get('input[placeholder="0.000"]').type(producedQty.toString())

    // 5. Complete Mixing
    cy.contains('button', 'COMPLETE MIXING').should('not.be.disabled').click()

    // 6. Submit to ERP Benches
    cy.contains('button', 'SUBMIT TO ERP').click()

    // Verify Success Modal appears from real API returns
    cy.contains('Transaction Successful', { timeout: 35000 }).should('be.visible')
    cy.contains('Confirm & Continue').click()
  })
})
