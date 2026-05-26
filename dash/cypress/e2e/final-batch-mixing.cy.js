/// <reference types="cypress" />

const allowRealSubmit = Cypress.env('allowRealFinalBatchMixingSubmit') === true ||
  Cypress.env('allowRealFinalBatchMixingSubmit') === 'true'

const operatorId = Cypress.env('mixingOperator') || 'HR-EMP-00482'
const producedItem = Cypress.env('fbmProducedItem') || 'C_EH0039'
const producedQty = Number(Cypress.env('fbmProducedQty') || 0.1)
const sourceItem = Cypress.env('fbmSourceItem') || 'FB_EH0039'
const sourceBatch = Cypress.env('fbmSourceBatch') || '26D28X975'
const sourceWarehouse = Cypress.env('fbmSourceWarehouse') || 'Mixing - SPP'
const sourceQty = Number(Cypress.env('fbmSourceQty') || 0.1)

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

const buildPayload = (referenceId) => ({
  reference_id: referenceId,
  metadata: {
    process_code: 'FINAL_BATCH_MIXING',
    process_type: 'Final Batch Mixing',
    produced_item: producedItem,
    item_group: 'Compound',
    reference_id: referenceId,
  },
  mix_barcode: `${referenceId}-C`,
  work_order_data: {
    item_to_manufacture: producedItem,
    qty_to_manufacture: producedQty,
    bom_no: `BOM-${producedItem}-001`,
    planned_start_date: '2026-05-26 10:00',
    referenceid: referenceId,
    operation: 'Final Batch Mixing',
  },
  job_card_data: {
    employee_code: operatorId,
    completed_qty: producedQty,
    start_time: '2026-05-26 10:00',
    end_time: '2026-05-26 10:30',
  },
  stock_entry_data: {
    fg_item: producedItem,
    fg_qty: producedQty,
    posting_date: '2026-05-26',
    posting_time: '10:30',
    consumption_items: [{
      item_code: sourceItem,
      qty: sourceQty,
      s_warehouse: sourceWarehouse,
      batch_no: sourceBatch,
    }],
    items: [
      {
        item_code: sourceItem,
        qty: sourceQty,
        s_warehouse: sourceWarehouse,
        batch_no: sourceBatch,
      },
      {
        item_code: producedItem,
        qty: producedQty,
        t_warehouse: 'Compound Inspection - SPP',
        is_finished_item: 1,
        mix_barcode: `${referenceId}-C`,
        spp_batch_number: `${referenceId}-C`,
      },
    ],
  },
})

describe('Final Batch Mixing - pipeline coverage', { retries: 0 }, () => {
  beforeEach(() => {
    login()
  })

  it('loads the Final Batch Mixing UI from the process registry', () => {
    openProcess('FINAL_BATCH_MIXING', 'Final Batch Mixing')
    cy.contains('Select operator...', { timeout: 20000 }).should('be.visible')
    cy.contains('Select produced item...', { timeout: 20000 }).should('be.visible')
    cy.contains('Ready to Start Mixing?').should('be.visible')
  })

  it('confirms the real staging FB stock anchor is available', () => {
    cy.visit(appUrl())
    frappeCall('frappe.client.get_list', {
      doctype: 'Console Stock Cache',
      filters: [
        ['item_code', '=', sourceItem],
        ['warehouse', '=', sourceWarehouse],
        ['batch_no', '=', sourceBatch],
        ['available_qty', '>', 0],
      ],
      fields: ['item_code', 'warehouse', 'batch_no', 'mix_barcode', 'spp_batch_no', 'available_qty'],
      limit_page_length: 1,
    }).then((res) => {
      expect(res.message, 'FB stock cache row').to.have.length(1)
      expect(res.message[0]).to.include({
        item_code: sourceItem,
        warehouse: sourceWarehouse,
        batch_no: sourceBatch,
      })
      expect(Number(res.message[0].available_qty)).to.be.greaterThan(0)
    })
  })

  it('builds the Ops preview payload for FBM without submitting', () => {
    cy.visit(appUrl())
    const referenceId = `CY-FBM-DRY-${Date.now()}`

    frappeCall('shree_polymer_console.shree_polymer_console.api.get_final_payload', {
      payload: buildPayload(referenceId),
    }).then((res) => {
      const payload = res.message || res
      expect(payload.context.metadata.process_code).to.eq('FINAL_BATCH_MIXING')
      expect(payload.sequence.map((step) => step.step_id)).to.include.members([
        'create_work_order',
        'fetch_job_card',
        'update_job_card',
        'ops_stock_entry',
      ])

      const stockStep = payload.sequence.find((step) => step.step_id === 'ops_stock_entry')
      expect(stockStep.params.items[0]).to.include({
        item_code: sourceItem,
        s_warehouse: sourceWarehouse,
        batch_no: sourceBatch,
      })
      expect(stockStep.params.items[1]).to.include({
        item_code: producedItem,
        t_warehouse: 'Compound Inspection - SPP',
        is_finished_item: 1,
      })
    })
  })

  it('initializes a real FBM submission only when explicitly enabled', function () {
    if (!allowRealSubmit) {
      cy.log('Skipped: set CYPRESS_allowRealFinalBatchMixingSubmit=true to create real staging logs.')
      this.skip()
    }

    cy.visit(appUrl())
    const referenceId = `CY-FBM-REAL-${Date.now()}`

    frappeCall('shree_polymer_console.shree_polymer_console.api.initialize_submission', {
      payload: buildPayload(referenceId),
    }).then((res) => {
      const result = res.message || res
      expect(result.status).to.eq('Success')
      expect(result.reference_id).to.eq(referenceId)
      expect(result.target_logs.map((row) => row.target)).to.include.members(['Ops', 'Legacy'])
    })

    frappeCall('frappe.client.get_list', {
      doctype: 'Console Transaction Log',
      filters: [['reference_id', '=', referenceId]],
      fields: ['name', 'process_code', 'target_system', 'status', 'reference_id'],
      limit_page_length: 10,
    }).then((res) => {
      expect(res.message, 'transaction logs').to.have.length.greaterThan(0)
      expect(res.message.map((row) => row.process_code)).to.deep.eq(
        Array(res.message.length).fill('FINAL_BATCH_MIXING')
      )
    })
  })
})

