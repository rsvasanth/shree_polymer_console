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

describe('Blanking DC Entry - Comprehensive E2E UI Test', () => {
  beforeEach(() => {
    // Intercept available employees (required_role=Blanker)
    cy.intercept('GET', '**/api/method/shree_polymer_console.shree_polymer_console.api.get_available_employees*', {
      body: {
        message: [
          { name: 'HR-EMP-00482', employee_name: 'John Doe (HR-EMP-00482)' },
          { name: 'HR-EMP-00123', employee_name: 'Jane Smith (HR-EMP-00123)' }
        ]
      }
    }).as('getEmployees')

    // Intercept available items
    cy.intercept('GET', '**/api/method/shree_polymer_console.shree_polymer_console.api.get_available_items*', {
      body: {
        message: [
          { name: 'T5035', item_code: 'T5035' },
          { name: 'T5040', item_code: 'T5040' }
        ]
      }
    }).as('getItems')

    // Intercept validate clip barcode
    cy.intercept('POST', '**/api/method/shree_polymer_console.shree_polymer_console.api.validate_blanking_clip_barcode', {
      body: {
        message: {
          ok: true,
          sheeting_clip: '4JCMB8GS',
          compound: 'Trial C_60F04',
          qty: 15.5,
          spp_batch_number: 'C_26D28X6'
        }
      }
    }).as('validateClip')

    // Intercept validate bin barcode
    cy.intercept('POST', '**/api/method/shree_polymer_console.shree_polymer_console.api.validate_blanking_bin_barcode', {
      body: {
        message: {
          ok: true,
          bin_code: 'BLB 005',
          bin_weight: 2.5
        }
      }
    }).as('validateBin')

    // Intercept initialize submission
    cy.intercept('POST', '**/api/method/shree_polymer_console.shree_polymer_console.api.initialize_submission', {
      body: {
        message: {
          status: 'Success',
          reference_id: 'BDC-1716800000000',
          target_logs: [
            { target: 'Legacy Bridge', log_name: 'CS-LOG-00001' },
            { target: 'Ops App', log_name: 'CS-LOG-00002' }
          ]
        }
      }
    }).as('initSubmission')

    // Intercept execute submission step
    cy.intercept('POST', '**/api/method/shree_polymer_console.shree_polymer_console.api.execute_submission_step', {
      body: {
        message: {
          status: 'Success'
        }
      }
    }).as('executeStep')

    login()
  })

  it('performs a complete interactive Blanking DC transaction flow via the UI', () => {
    // 1. Navigate to Blanking DC Entry screen
    openProcess('BLANKING_DC_ENTRY', 'Blanking DC Entry')
    cy.wait(['@getEmployees', '@getItems'])

    // 2. Select Operator from searchable dropdown
    cy.contains('button[role="combobox"]', 'Select operator...').click()
    cy.contains('John Doe (HR-EMP-00482)').click()

    // 3. Select Item to Produce from searchable dropdown
    cy.contains('button[role="combobox"]', 'Select item...').click()
    cy.contains('T5035').click()

    // 4. Scan Sheeting Clip Barcode
    cy.get('input[placeholder="Scan clip barcode..."]').type('4JCMB8GS')
    cy.get('input[placeholder="Scan clip barcode..."]').parents('form').submit()
    cy.wait('@validateClip')

    // Verify clip details card is rendered
    cy.contains('4JCMB8GS').should('be.visible')
    cy.contains('Trial C_60F04 • 15.5 Kgs').should('be.visible')

    // 5. Scan Blanking Bin Barcode
    cy.get('input[placeholder="Scan bin barcode..."]').type('BLB 005')
    cy.get('input[placeholder="Scan bin barcode..."]').parents('form').submit()
    cy.wait('@validateBin')

    // Verify bin details card is rendered
    cy.contains('BLB 005').should('be.visible')
    cy.contains('Tare Wt: 2.5 Kgs').should('be.visible')

    // 6. Enter Gross Weight
    cy.get('input[placeholder="0.00"]').type('12.5')

    // Verify net weight calculation is displayed (12.5 - 2.5 = 10.00 Kgs)
    cy.contains('10.00 Kgs').should('be.visible')

    // 7. Click Add to Draft
    cy.contains('button', 'Add').click()

    // Verify the draft item is added to the Draft table
    cy.contains('Draft Payload').should('be.visible')
    cy.contains('BLB 005').should('be.visible')
    cy.contains('Trial C_60F04').should('be.visible')
    cy.contains('10.00 KGS').should('be.visible')

    // 8. Commit the transaction
    cy.contains('button', 'Commit Transaction').click()
    cy.wait('@initSubmission')
    cy.wait(['@executeStep', '@executeStep'])

    // 9. Verify success dialog
    cy.contains('Manifest Committed').should('be.visible')
    cy.contains('Material transfer successfully queued').should('be.visible')

    // 10. Return to Desk
    cy.contains('button', 'Return to Desk').click()
    cy.contains('Command Center').should('be.visible')
  })
})
