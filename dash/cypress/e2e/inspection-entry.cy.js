/// <reference types="cypress" />

const allowRealSubmit = Cypress.env('allowRealInspectionSubmit') === true ||
  Cypress.env('allowRealInspectionSubmit') === 'true'

const knownLot = Cypress.env('inspectionLot') || '26E26X01'
const inspectorId = Cypress.env('inspectionOperator') || 'HR-EMP-00482'

const appUrl = (path = '') => `${Cypress.config('baseUrl').replace(/\/$/, '')}${path}`

const frappeCall = (method, args = {}) => {
  return cy.window().then((win) => {
    return win.fetch(`/api/method/${method}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Frappe-CSRF-Token': win.frappe?.csrf_token || '',
      },
      body: JSON.stringify(args),
    }).then((response) => response.json())
  })
}

const login = () => {
  cy.login()
  cy.location('pathname', { timeout: 20000 }).should('not.eq', '/login')
}

const openProcess = (processCode) => {
  cy.visit(appUrl())
  cy.contains('Command Center', { timeout: 30000 }).should('be.visible')
  cy.window().then((win) => {
    win.dispatchEvent(new win.CustomEvent('navigate', {
      detail: { page: 'process', processCode },
    }))
  })
}

describe('Inspection Entry - pipeline diagnostics', { retries: 0 }, () => {
  beforeEach(() => {
    login()
  })

  ;['LINE_INSPECTION', 'PATROL_INSPECTION', 'LOT_INSPECTION'].forEach((processCode) => {
    it(`loads ${processCode} inspection UI`, () => {
      openProcess(processCode)
      cy.contains(/Inspection/i, { timeout: 30000 }).should('be.visible')
      cy.contains('Scan Employee ID', { timeout: 20000 }).should('be.visible')
      cy.get('input[placeholder*="employee ID"]').clear().type(`${inspectorId}{enter}`)
      cy.contains('Scan Lot Number', { timeout: 30000 }).should('be.visible')
      cy.get('input[placeholder*="lot number"]').should('be.visible')
    })
  })

  it('validates the lot context shared by Inspection Entry and MPE', () => {
    cy.visit(appUrl())
    frappeCall('shree_polymer_console.shree_polymer_console.api.validate_lot_number', {
      lot_no: knownLot,
    }).then((res) => {
      const result = res.message || res
      expect(result.ok, result.message || result.error).to.eq(true)
      expect(result.lot_no).to.eq(knownLot)
      expect(result.production_item).to.be.a('string')
      expect(result.workstation).to.be.a('string')
      expect(result.mould_reference).to.be.a('string')
    })
  })

  it('keeps real Inspection Entry submit disabled unless explicitly enabled', function () {
    if (!allowRealSubmit) {
      cy.log('Skipped: set CYPRESS_allowRealInspectionSubmit=true after lot has production/inspection context.')
      this.skip()
    }

    openProcess('LINE_INSPECTION')
    cy.contains('button', /Submit|Inspection/i).should('exist')
  })
})
