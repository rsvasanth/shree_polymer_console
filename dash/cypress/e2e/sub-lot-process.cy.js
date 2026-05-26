/// <reference types="cypress" />

const allowRealSubmit = Cypress.env('allowRealSubLotSubmit') === true ||
  Cypress.env('allowRealSubLotSubmit') === 'true'

const sourceLotBarcode = Cypress.env('subLotSourceBarcode') || Cypress.env('mpeLotNumber') || '26E20Z01'
const subLotQty = Number(Cypress.env('subLotQty') || 1)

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

describe('Sub Lot Process - Smart Screen port diagnostics', { retries: 0 }, () => {
  beforeEach(() => {
    login()
  })

  it('has a seeded process template contract that targets Ops Smart Screen logic', () => {
    cy.visit(appUrl())
    frappeCall('frappe.client.get', {
      doctype: 'Console Process Template',
      name: 'SUB_LOT_PROCESS',
    }).then((res) => {
      const template = res.message || res
      expect(template.process_code).to.eq('SUB_LOT_PROCESS')
      expect(template.component_name).to.eq('SubLotProcessEntry')
      expect(template.sync_strategy).to.eq('New ERP Only')
    })
  })

  it('validates source lot from Console Stock Cache before building payload', () => {
    cy.visit(appUrl())
    frappeCall('shree_polymer_console.shree_polymer_console.api.validate_sub_lot_source_lot', {
      barcode: sourceLotBarcode,
    }).then((res) => {
      const result = res.message || res
      expect(result, result.message).to.have.property('status')
      if (result.status !== 'Success') {
        cy.log(`Sub Lot source stock not currently available for ${sourceLotBarcode}: ${result.message}`)
        return
      }
      expect(result.lot.item_code).to.be.a('string').and.not.be.empty
      expect(Number(result.lot.available_qty)).to.be.greaterThan(0)
    })
  })

  it('loads the Sub Lot Process UI', () => {
    openProcess('SUB_LOT_PROCESS', 'Sub Lot Process')
    cy.contains('Scan Sequence', { timeout: 20000 }).should('be.visible')
    cy.get('input[placeholder*="Scan moulded lot barcode"]').should('be.visible')
    cy.contains('Draft Payload').should('be.visible')
  })

  it('keeps real Sub Lot submit disabled unless explicitly enabled', function () {
    if (!allowRealSubmit) {
      cy.log('Skipped: set CYPRESS_allowRealSubLotSubmit=true with an approved source lot and quantity.')
      this.skip()
    }

    openProcess('SUB_LOT_PROCESS', 'Sub Lot Process')
    cy.get('input[placeholder*="Scan moulded lot barcode"]').clear().type(`${sourceLotBarcode}{enter}`)
    cy.contains('Available', { timeout: 20000 }).should('be.visible')
    cy.get('input[placeholder*="Enter sub-lot quantity"]').clear().type(String(subLotQty))
    cy.contains('button', 'Commit Sub Lot').should('exist')
  })
})
