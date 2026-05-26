/// <reference types="cypress" />

const allowRealSubmit = Cypress.env('allowRealBlankingDCSubmit') === true ||
  Cypress.env('allowRealBlankingDCSubmit') === 'true'

const operatorId = Cypress.env('blankingOperator') || 'HR-EMP-00482'
const itemToProduce = Cypress.env('blankingItemToProduce') || 'T5035'
const clipBarcode = Cypress.env('blankingClipBarcode') || '4JCMB8GS'
const binBarcode = Cypress.env('blankingBinBarcode') || 'BLB 005'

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

describe('Blanking DC - pipeline diagnostics', { retries: 0 }, () => {
  beforeEach(() => {
    login()
  })

  it('loads the Blanking DC UI from the process registry', () => {
    openProcess('BLANKING_DC_ENTRY', 'Blanking DC Entry')
    cy.contains('Select operator...', { timeout: 20000 }).should('be.visible')
    cy.contains('Select item...', { timeout: 20000 }).should('be.visible')
    cy.contains('Scan Sequence').should('be.visible')
    cy.contains('No Bins Mapped').should('be.visible')
  })

  it('validates a real sheeting clip and blanking bin prerequisite', () => {
    cy.visit(appUrl())

    frappeCall('shree_polymer_console.shree_polymer_console.api.validate_blanking_clip_barcode', {
      barcode: clipBarcode,
      item_to_produce: itemToProduce,
    }).then((res) => {
      const result = res.message || res
      expect(result.ok, result.error || result.message).to.eq(true)
      expect(result.sheeting_clip).to.be.a('string')
      expect(result.compound).to.be.a('string')
      expect(Number(result.qty)).to.be.greaterThan(0)
    })

    frappeCall('shree_polymer_console.shree_polymer_console.api.validate_blanking_bin_barcode', {
      barcode: binBarcode,
    }).then((res) => {
      const result = res.message || res
      expect(result.ok, result.error || result.message).to.eq(true)
      expect(result.bin_code).to.eq(binBarcode)
      expect(Number(result.bin_weight)).to.be.greaterThan(0)
    })
  })

  it('keeps real Blanking DC submit disabled unless explicitly enabled', function () {
    if (!allowRealSubmit) {
      cy.log('Skipped: set CYPRESS_allowRealBlankingDCSubmit=true after selecting a dedicated staging clip/bin.')
      this.skip()
    }

    openProcess('BLANKING_DC_ENTRY', 'Blanking DC Entry')
    cy.contains('button', /Commit Transaction|Submit|Confirm/i).should('exist')
  })
})

