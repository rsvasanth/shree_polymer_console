/// <reference types="cypress" />

const allowRealSubmit = Cypress.env('allowRealMPESubmit') === true ||
  Cypress.env('allowRealMPESubmit') === 'true'

const knownLot = Cypress.env('mpeLot') || '26E26X01'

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

describe('Moulding Production Entry - pipeline diagnostics', { retries: 0 }, () => {
  beforeEach(() => {
    login()
  })

  it('loads the MPE lot scan UI', () => {
    openProcess('MOULDING_PRODUCTION_ENTRY', 'Moulding Production Entry')
    cy.contains('Scan Lot Barcode', { timeout: 20000 }).should('be.visible')
    cy.get('input[placeholder*="lot barcode"]').should('be.visible')
    cy.contains('Validate Lot').should('be.visible')
  })

  it('validates the lot and reports whether BBI has supplied compound context', () => {
    cy.visit(appUrl())
    frappeCall('shree_polymer_console.shree_polymer_console.api.validate_lot_number', {
      lot_no: knownLot,
    }).then((res) => {
      const result = res.message || res
      expect(result.ok, result.message || result.error).to.eq(true)
      expect(result.lot_no).to.eq(knownLot)
      expect(result.production_item).to.be.a('string')
      expect(result.workstation).to.be.a('string')

      if (!result.compound || Number(result.available_qty || 0) <= 0) {
        cy.log(`MPE not ready for real submit: complete Blank Bin Issue for lot ${knownLot} first.`)
      } else {
        expect(Number(result.available_qty)).to.be.greaterThan(0)
      }
    })
  })

  it('keeps real MPE submit disabled unless explicitly enabled', function () {
    if (!allowRealSubmit) {
      cy.log('Skipped: set CYPRESS_allowRealMPESubmit=true after BBI has issued compound to the lot.')
      this.skip()
    }

    openProcess('MOULDING_PRODUCTION_ENTRY', 'Moulding Production Entry')
    cy.get('input[placeholder*="lot barcode"]').clear().type(`${knownLot}{enter}`)
    cy.contains(/Production|Complete Blank Bin Issue/i, { timeout: 30000 }).should('be.visible')
  })
})

