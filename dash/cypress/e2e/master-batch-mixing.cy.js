/// <reference types="cypress" />

const allowRealSubmit = Cypress.env('allowRealMasterBatchMixingSubmit') === true ||
  Cypress.env('allowRealMasterBatchMixingSubmit') === 'true'

const operatorId = Cypress.env('mbmOperator') || 'HR-EMP-00482'
const producedItem = Cypress.env('mbmProducedItem') || 'MB_EH0039'
const producedQty = Number(Cypress.env('mbmProducedQty') || 18.0)
const sourceItem = Cypress.env('mbmSourceItem') || 'B_EH0039'
const sourceBatch = Cypress.env('mbmSourceBatch') || '26D28X1002'
const sourceWarehouse = Cypress.env('mbmSourceWarehouse') || 'Mixing - SPP'
const sourceQty = Number(Cypress.env('mbmSourceQty') || 18.0)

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

const buildPayload = (referenceId, bomName = `BOM-${producedItem}-001`) => ({
  reference_id: referenceId,
  metadata: {
    process_code: 'MASTER_BATCH_MIXING',
    process_type: 'Master Batch Mixing',
    produced_item: producedItem,
    item_group: 'Master Batch',
    reference_id: referenceId,
  },
  mix_barcode: `${referenceId}-MB`,
  work_order_data: {
    item_to_manufacture: producedItem,
    qty_to_manufacture: producedQty,
    bom_no: bomName,
    planned_start_date: '2026-05-26 10:00',
    referenceid: referenceId,
    operation: 'Master Batch Mixing',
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
        t_warehouse: 'Mixing - SPP',
        is_finished_item: 1,
        mix_barcode: `${referenceId}-MB`,
        spp_batch_number: `${referenceId}-MB`,
      },
    ],
  },
})

describe('Master Batch Mixing - pipeline coverage', { retries: 0 }, () => {
  beforeEach(() => {
    login()
  })

  it('loads the Master Batch Mixing UI from the process registry', () => {
    openProcess('MASTER_BATCH_MIXING', 'Master Batch Mixing')
    cy.contains('Select operator...', { timeout: 20000 }).should('be.visible')
    cy.contains('Select produced item...', { timeout: 20000 }).should('be.visible')
    cy.contains('Ready to Start Mixing?').should('be.visible')
  })

  it('confirms the real staging MBM BOM and raw material stock anchor are available', () => {
    cy.visit(appUrl())

    frappeCall('shree_polymer_console.shree_polymer_console.api.get_bom_for_produced_item', {
      item_code: producedItem,
    }).then((res) => {
      const result = res.message || res
      expect(result.status).to.eq('Success')
      expect(result.bom.item).to.eq(producedItem)
      expect(result.bom_items.map((row) => row.item_code)).to.include(sourceItem)

      frappeCall('shree_polymer_console.shree_polymer_console.api.validate_rm_barcode', {
        barcode: sourceBatch,
        bom_items: JSON.stringify(result.bom_items),
        expected_item_code: sourceItem,
      }).then((scanRes) => {
        const scan = scanRes.message || scanRes
        expect(scan.status, scan.message).to.eq('Success')
        expect(scan.stock).to.include({
          item_code: sourceItem,
          batch_no: sourceBatch,
        })
        expect(Number(scan.stock.available_qty)).to.be.greaterThan(0)
      })
    })
  })

  it('builds the Ops preview payload for MBM without submitting', () => {
    cy.visit(appUrl())
    const referenceId = `CY-MBM-DRY-${Date.now()}`

    frappeCall('shree_polymer_console.shree_polymer_console.api.get_bom_for_produced_item', {
      item_code: producedItem,
    }).then((bomRes) => {
      const bom = bomRes.message || bomRes

      frappeCall('shree_polymer_console.shree_polymer_console.api.get_final_payload', {
        payload: buildPayload(referenceId, bom.bom.name),
      }).then((res) => {
        const payload = res.message || res
        expect(payload.context.metadata.process_code).to.eq('MASTER_BATCH_MIXING')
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
          t_warehouse: 'Mixing - SPP',
          is_finished_item: 1,
        })
      })
    })
  })

  it('initializes a real MBM submission only when explicitly enabled', function () {
    if (!allowRealSubmit) {
      cy.log('Skipped: set CYPRESS_allowRealMasterBatchMixingSubmit=true to create real staging logs.')
      this.skip()
    }

    cy.visit(appUrl())
    const referenceId = `CY-MBM-REAL-${Date.now()}`

    frappeCall('shree_polymer_console.shree_polymer_console.api.get_bom_for_produced_item', {
      item_code: producedItem,
    }).then((bomRes) => {
      const bom = bomRes.message || bomRes

      frappeCall('shree_polymer_console.shree_polymer_console.api.initialize_submission', {
        payload: buildPayload(referenceId, bom.bom.name),
      }).then((res) => {
        const result = res.message || res
        expect(result.status).to.eq('Success')
        expect(result.reference_id).to.eq(referenceId)
        expect(result.target_logs.map((row) => row.target)).to.include.members(['Ops', 'Legacy'])
      })
    })

    frappeCall('frappe.client.get_list', {
      doctype: 'Console Transaction Log',
      filters: [['reference_id', '=', referenceId]],
      fields: ['name', 'process_code', 'target_system', 'status', 'reference_id'],
      limit_page_length: 10,
    }).then((res) => {
      expect(res.message, 'transaction logs').to.have.length.greaterThan(0)
      expect(res.message.map((row) => row.process_code)).to.deep.eq(
        Array(res.message.length).fill('MASTER_BATCH_MIXING')
      )
    })
  })
})
