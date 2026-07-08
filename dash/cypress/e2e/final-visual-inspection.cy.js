/// <reference types="cypress" />

const allowRealSubmit = Cypress.env('allowRealFinalVisualSubmit') === true ||
  Cypress.env('allowRealFinalVisualSubmit') === 'true'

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

describe('Final Visual Inspection - Smart Screen workflow diagnostics', { retries: 0 }, () => {
  beforeEach(() => {
    login()
  })

  it('builds the Ops workflow payload through the allow-listed Smart Screen API', () => {
    cy.visit(appUrl())
    frappeCall('shree_polymer_console.shree_polymer_console.api.preview_transaction_payload', {
      payload: {
        reference_id: 'FVI-DRYRUN-001',
        metadata: {
          process_code: 'QUALITY_CONTROL',
          reference_id: 'FVI-DRYRUN-001',
        },
        inspection_type: 'Final Visual Inspection',
        lot_no: 'DRY-RUN-SUBLOT',
        inspector_id: 'HR-EMP-00599',
        inspected_qty: 10,
        rejected_qty: 1,
        total_rejected_qty: 1,
        rejection_items: [{ rejection_type: 'FLOW-(FL)', quantity: 1 }],
        warehouse: 'Moulding Unit - SPP',
        posting_date: '2026-05-26',
        posting_time: '21:30:00',
        item_code: 'T5035',
      },
      target_system: 'Ops',
    }).then((res) => {
      const preview = res.message || res
      expect(preview.status, preview.message).to.eq('Success')
      const payload = preview.payload
      expect(payload.sequence).to.have.length(1)
      expect(payload.sequence[0].step_id).to.eq('final_visual_workflow')
      expect(payload.sequence[0].action).to.eq('call_function')
      expect(payload.sequence[0].params.method).to.eq(
        'smart_screens.smart_screens.api.quality_inspection.complete_final_visual_inspection_workflow'
      )
      expect(payload.sequence[0].params.args.rejection_items).to.deep.eq([
        { rejection_type: 'FLOW-(FL)', quantity: 1 },
      ])
    })
  })

  it('keeps real Final Visual submit disabled unless explicitly enabled', function () {
    if (!allowRealSubmit) {
      cy.log('Skipped: set CYPRESS_allowRealFinalVisualSubmit=true only after a real submitted Sub Lot Entry exists.')
      this.skip()
    }

    throw new Error('Real Final Visual submit is intentionally not automated until the source sub-lot is supplied.')
  })
})
