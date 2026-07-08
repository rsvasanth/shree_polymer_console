/// <reference types="cypress" />

const allowRealSubmit = Cypress.env('allowRealBBInwardSubmit') === true ||
  Cypress.env('allowRealBBInwardSubmit') === 'true'

const binBarcode = Cypress.env('bbiwBinBarcode') || 'BLB 005'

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

describe('Blank Bin Inward - pipeline diagnostics', { retries: 0 }, () => {
  beforeEach(() => {
    login()
  })

  it('loads the Blank Bin Inward UI', () => {
    openProcess('BLANK_BIN_INWARD', 'Blank Bin Inward Entry')
    cy.contains('Scan Filled Bin', { timeout: 20000 }).should('be.visible')
    cy.get('input[placeholder*="Scan bin barcode"]').should('be.visible')
  })

  it('documents whether a blanking bin has an active BDC mapping ready for inward', () => {
    cy.visit(appUrl())
    frappeCall('shree_polymer_console.shree_polymer_console.api.validate_blank_bin_inward_barcode', {
      barcode: binBarcode,
    }).then((res) => {
      const result = res.message || res
      expect(result, result.error || result.message).to.have.property('ok')
      if (!result.ok) {
        cy.log(`Blank Bin Inward prerequisite missing for ${binBarcode}: ${result.error || result.message}`)
      } else {
        expect(result.bin_code).to.eq(binBarcode)
        expect(Number(result.net_weight_from_bde)).to.be.greaterThan(0)
      }
    })
  })

  it('keeps real Blank Bin Inward submit disabled unless explicitly enabled', function () {
    if (!allowRealSubmit) {
      cy.log('Skipped: set CYPRESS_allowRealBBInwardSubmit=true after Blanking DC creates a bin mapping.')
      this.skip()
    }

    openProcess('BLANK_BIN_INWARD', 'Blank Bin Inward Entry')
    cy.contains('button', /Submit|Inward|Confirm/i).should('exist')
  })
})

