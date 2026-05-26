/// <reference types="cypress" />

const allowRealSubmit = Cypress.env('allowRealWorkPlanningSubmit') === true ||
  Cypress.env('allowRealWorkPlanningSubmit') === 'true'

const knownLot = Cypress.env('workPlanningKnownLot') || '26E26X01'
const knownItem = Cypress.env('workPlanningKnownItem') || 'T4012 TI'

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

describe('Work Planning - pipeline diagnostics', { retries: 0 }, () => {
  beforeEach(() => {
    login()
  })

  it('loads Work Planning and exposes draft/new plan controls', () => {
    openProcess('WORK_PLANNING', 'Work Planning')
    cy.contains(/Saved Draft Plans|New Plan|Edit Plan/i, { timeout: 30000 }).should('be.visible')
  })

  it('confirms local staging has a usable work plan lot for downstream BBI/MPE tests', () => {
    cy.visit(appUrl())
    frappeCall('shree_polymer_console.shree_polymer_console.api.validate_lot_number', {
      lot_no: knownLot,
    }).then((res) => {
      const result = res.message || res
      expect(result.ok, result.message || result.error).to.eq(true)
      expect(result.lot_no).to.eq(knownLot)
      expect(result.production_item).to.eq(knownItem)
      expect(result.job_card).to.be.a('string')
      expect(result.mould_reference).to.be.a('string')
    })
  })

  it('keeps real Work Planning submit disabled unless explicitly enabled', function () {
    if (!allowRealSubmit) {
      cy.log('Skipped: set CYPRESS_allowRealWorkPlanningSubmit=true to create a real staging work plan.')
      this.skip()
    }

    openProcess('WORK_PLANNING', 'Work Planning')
    cy.contains('New Plan', { timeout: 20000 }).should('exist')
  })
})
