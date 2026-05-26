/// <reference types="cypress" />

const allowRealSubmit = Cypress.env('allowRealCompoundDeviationSubmit') === true ||
  Cypress.env('allowRealCompoundDeviationSubmit') === 'true'

const approverId = Cypress.env('deviationApprover') || 'HR-EMP-00599'
const itemCode = Cypress.env('deviationItem') || 'C_EH0039'
const batchNo = Cypress.env('deviationBatch') || 'C_EH0039/26/05/12/001'
const mixBarcode = Cypress.env('deviationMixBarcode') || 'C_26E12X1'
const transferQty = Number(Cypress.env('deviationQty') || 0.005)
const reason = Cypress.env('deviationReason') || 'Cypress dry run deviation approval'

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
    process_code: 'COMPOUND_DEVIATION',
    process_type: 'COMPOUND_DEVIATION',
    entry_role: 'Quality Manager',
    reference_id: referenceId,
  },
  compound_ref: itemCode,
  item_code: itemCode,
  batch_no: batchNo,
  qty: transferQty,
  transfer_qty: transferQty,
  sample_size: transferQty,
  from_warehouse: 'Compound Inspection - SPP',
  to_warehouse: 'Compound - SPP',
  operator_id: approverId,
  operator_name: approverId,
  status: 'Accepted',
  compound_inspection_data: {
    posting_date: '2026-05-26',
    posting_time: '09:30',
    scan_compound: mixBarcode,
    mix_barcode: mixBarcode,
    spp_batch_no: mixBarcode,
    stock_id: batchNo,
    item_code: itemCode,
    compound_ref: itemCode,
    batch_no: batchNo,
    batch_qty: transferQty,
    transfer_qty: transferQty,
    operator_id: approverId,
    quality_approver_id: approverId,
    status: 'Accepted',
    remarks: reason,
  },
  compound_deviation_data: {
    deviation_reason: reason,
    status: 'Accepted',
    approver_id: approverId,
    approver_name: approverId,
    destination_warehouse: 'Compound - SPP',
  },
  quality_inspection_data: {
    report_date: '2026-05-26',
    report_time: '09:30',
    item_code: itemCode,
    batch_no: batchNo,
    deviation_reason: reason,
    status: 'Accepted',
    readings: [],
  },
  stock_entry_data: {
    posting_date: '2026-05-26',
    posting_time: '09:30',
    purpose: 'Material Transfer',
    items: [{
      item_code: itemCode,
      qty: transferQty,
      batch_no: batchNo,
      s_warehouse: 'Compound Inspection - SPP',
      t_warehouse: 'Compound - SPP',
    }],
  },
})

describe('Compound Deviation - pipeline coverage', { retries: 0 }, () => {
  beforeEach(() => {
    login()
  })

  it('loads the Compound Deviation UI and pending queue safely', () => {
    openProcess('COMPOUND_DEVIATION', 'Compound Deviation')
    cy.contains('Pending Deviations', { timeout: 30000 }).should('be.visible')
    cy.get('body').should(($body) => {
      const text = $body.text()
      expect(
        text.includes('No pending rejected compounds found.') ||
        text.includes('Select a Compound') ||
        text.includes('Resolve Deviation')
      ).to.eq(true)
    })
  })

  it('checks the rejected deviation queue API shape without submitting', () => {
    cy.visit(appUrl())
    frappeCall('shree_polymer_console.shree_polymer_console.api.get_rejected_compound_inspections', {})
      .then((res) => {
        const result = res.message || res
        expect(result.status).to.eq('Success')
        expect(result.data).to.be.an('array')
        result.data.forEach((row) => {
          expect(row).to.have.property('item_code')
          expect(row).to.have.property('batch_no')
          expect(row).to.have.property('status', 'Rejected')
          expect(row).to.have.property('available_qty')
        })
      })
  })

  it('builds the Ops preview payload for accepted deviation without submitting', () => {
    cy.visit(appUrl())
    const referenceId = `CY-DEV-DRY-${Date.now()}`

    frappeCall('shree_polymer_console.shree_polymer_console.api.get_final_payload', {
      payload: buildPayload(referenceId),
    }).then((res) => {
      const payload = res.message || res
      expect(payload.context.metadata.process_code).to.eq('COMPOUND_DEVIATION')
      expect(payload.sequence.map((step) => step.step_id)).to.include.members([
        'create_quality_inspection',
        'deviation_material_transfer',
      ])

      const transferStep = payload.sequence.find((step) => step.step_id === 'deviation_material_transfer')
      expect(transferStep.params.items[0]).to.include({
        item_code: itemCode,
        batch_no: batchNo,
        s_warehouse: 'Compound Inspection - SPP',
        t_warehouse: 'Compound - SPP',
      })
    })
  })

  it('initializes a real Compound Deviation only when explicitly enabled', function () {
    if (!allowRealSubmit) {
      cy.log('Skipped: set CYPRESS_allowRealCompoundDeviationSubmit=true to create real staging logs.')
      this.skip()
    }

    cy.visit(appUrl())
    const referenceId = `CY-DEV-REAL-${Date.now()}`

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
        Array(res.message.length).fill('COMPOUND_DEVIATION')
      )
    })
  })
})

