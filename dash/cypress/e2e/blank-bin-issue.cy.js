/// <reference types="cypress" />

const allowRealSubmit = Cypress.env('allowRealBBISubmit') === true ||
  Cypress.env('allowRealBBISubmit') === 'true'

const knownLot = Cypress.env('bbiLot') || '26E26X01'
const binBarcode = Cypress.env('bbiBinBarcode') || 'BLB 005'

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

describe('Blank Bin Issue - pipeline diagnostics', { retries: 0 }, () => {
  beforeEach(() => {
    login()
  })

  it('loads the Blank Bin Issue UI', () => {
    openProcess('BLANK_BIN_ISSUE', 'Blank Bin Issue')
    cy.contains('Scan Production Lot', { timeout: 20000 }).should('be.visible')
    cy.get('input[placeholder*="Scan lot barcode"]').should('be.visible')
  })

  it('validates the production lot from Console Work Planning', () => {
    cy.visit(appUrl())
    frappeCall('shree_polymer_console.shree_polymer_console.api.validate_lot_number', {
      lot_no: knownLot,
    }).then((res) => {
      const result = res.message || res
      expect(result.ok, result.message || result.error).to.eq(true)
      expect(result.lot_no).to.eq(knownLot)
      expect(result.job_card).to.be.a('string')
      expect(result.production_item).to.be.a('string')
    })
  })

  it('validates BBI lot scan contract against the dedicated BBI scanner', () => {
    cy.visit(appUrl())
    frappeCall('shree_polymer_console.shree_polymer_console.api.validate_blank_issue_barcode', {
      scan_type: 'scan_lot_number',
      barcode: knownLot,
    }).then((res) => {
      const result = res.message || res
      expect(result.ok, result.error || result.message).to.eq(true)
      const data = result.message || result
      expect(data.lot_number || data.lot_no).to.eq(knownLot)
      expect(data.production_item).to.be.a('string')
      expect(Number(data.for_quantity)).to.be.greaterThan(0)
    })
  })

  it('documents whether a blanking bin is ready to issue to the lot', () => {
    cy.visit(appUrl())
    frappeCall('shree_polymer_console.shree_polymer_console.api.validate_blank_issue_barcode', {
      scan_type: 'scan_bin',
      barcode: binBarcode,
    }).then((res) => {
      const result = res.message || res
      expect(result, result.error || result.message).to.have.property('ok')
      if (!result.ok) {
        cy.log(`Blank Bin Issue bin prerequisite missing for ${binBarcode}: ${result.error || result.message}`)
      } else {
        expect(result.scan_bin || result.bin_code || result.name).to.exist
      }
    })
  })

  it('keeps real Blank Bin Issue submit disabled unless explicitly enabled', function () {
    if (!allowRealSubmit) {
      cy.log('Skipped: set CYPRESS_allowRealBBISubmit=true after BBI prerequisites are ready.')
      this.skip()
    }

    openProcess('BLANK_BIN_ISSUE', 'Blank Bin Issue')
    cy.contains('button', /Commit Transaction|Submit|Issue/i).should('exist')
  })
})
