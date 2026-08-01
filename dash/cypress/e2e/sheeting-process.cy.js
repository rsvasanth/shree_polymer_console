/// <reference types="cypress" />

const operatorId = Cypress.env('sheetingOperator') || 'HR-EMP-00482'
const compoundBarcode = Cypress.env('sheetingCompoundBarcode') || 'C_26D28X6'
const compoundItemCode = Cypress.env('sheetingCompoundItem') || 'Trial C_60F04'
const compoundBatchNo = Cypress.env('sheetingCompoundBatch') || 'Trial C_60F04/26/04/28/001'
const compoundQty = Number(Cypress.env('sheetingCompoundQty') || 1)
const clipBarcode = Cypress.env('sheetingClipBarcode') || 'TEST_CBT_BARCODE_LAZ9'
const clipName = Cypress.env('sheetingClipName') || 'TEST_CBT_CLIP_138'
const cutbitBarcode = Cypress.env('sheetingCutbitBarcode')
const cutbitBatchNo = Cypress.env('sheetingCutbitBatch')
const cutbitQty = Number(Cypress.env('sheetingCutbitQty') || 0.1)

const api = (method) => `/api/method/shree_polymer_console.shree_polymer_console.api.${method}`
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

const openSheeting = () => {
  cy.visit(appUrl())
  cy.contains('Command Center', { timeout: 30000 }).should('be.visible')
  cy.window().then((win) => {
    win.dispatchEvent(new win.CustomEvent('navigate', {
      detail: { page: 'process', processCode: 'SHEETING_PROCESS' },
    }))
  })
  cy.contains('Sheeting Process', { timeout: 30000 }).should('be.visible')
}

const openCutBit = () => {
  cy.visit(appUrl())
  cy.contains('Command Center', { timeout: 30000 }).should('be.visible')
  cy.window().then((win) => {
    win.dispatchEvent(new win.CustomEvent('navigate', {
      detail: { page: 'process', processCode: 'CUT_BIT_TRANSFER' },
    }))
  })
  cy.contains('Cut Bit Transfer', { timeout: 30000 }).should('be.visible')
}

const selectOperator = () => {
  cy.contains('button[role="combobox"]', 'SELECT OPERATOR', { timeout: 20000 }).click()
  cy.contains('[cmdk-item]', operatorId, { timeout: 20000 }).click()
  cy.contains(operatorId).should('be.visible')
  cy.contains('Scan Compound Batch').should('be.visible')
}

const scanHeaderBarcode = (barcode) => {
  cy.get('input[placeholder*="BATCH BARCODE"]')
    .should('be.enabled')
    .clear()
    .type(`${barcode}{enter}`)
}

const scanClipOrCutbit = (barcode) => {
  cy.get('input[placeholder*="SCAN CLIP OR CUT BIT"]')
    .should('be.enabled')
    .clear()
    .type(`${barcode}{enter}`)
}

const previewSheetingPayload = (payload) => {
  return cy.window().then((win) => {
    return win.fetch(api('preview_sheeting_process_payload'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Frappe-CSRF-Token': win.frappe?.csrf_token || '',
      },
      body: JSON.stringify({ payload }),
    }).then((response) => response.json())
  })
}

describe('Sheeting Process - staging dry run', () => {
  beforeEach(() => {
    login()
  })

  it('loads Sheeting, scans real compound stock, tags a real available clip, and does not submit', () => {
    openSheeting()
    selectOperator()

    scanHeaderBarcode(compoundBarcode)

    cy.contains('Scanned Items', { timeout: 20000 }).should('be.visible')
    cy.contains(compoundItemCode).should('be.visible')
    cy.contains(compoundBarcode).should('be.visible')
    cy.contains('Compound').should('be.visible')

    scanClipOrCutbit(clipBarcode)

    cy.contains(clipName, { timeout: 20000 }).should('be.visible')
    cy.contains('Confirm Sheeting & Transfer')
      .should('be.visible')
      .and('not.be.disabled')
  })

  it('builds a backend preview payload for real compound stock without submitting', () => {
    openSheeting()

    const payload = {
      reference_id: `CY-SHT-DRY-${Date.now()}`,
      metadata: {
        process_code: 'SHEETING_PROCESS',
        reference_id: `CY-SHT-DRY-${Date.now()}`,
        run_as: operatorId,
      },
      stock_entry_data: {
        item_code: compoundItemCode,
        batch_no: compoundBatchNo,
        spp_batch_number: compoundBarcode,
        qty: compoundQty,
        from_warehouse: 'Compound - SPP',
        to_warehouse: 'Sheeting - SPP',
      },
      items: [
        {
          item_code: compoundItemCode,
          batch_no: compoundBatchNo,
          qty: compoundQty,
          spp_batch_number: compoundBarcode,
          is_cut_bit_item: 0,
          s_warehouse: 'Compound - SPP',
        },
      ],
      tagged_clips: [
        {
          sheeting_clip: clipBarcode,
          clip_no: clipBarcode,
          qty: compoundQty,
        },
      ],
    }

    previewSheetingPayload(payload)
      .its('message.stock_entry_data.items')
      .should((items) => {
        expect(items).to.have.length(2)
        expect(items[0]).to.include({
          item_code: compoundItemCode,
          s_warehouse: 'Compound - SPP',
          batch_no: compoundBatchNo,
        })
        expect(items[1]).to.include({
          item_code: compoundItemCode,
          t_warehouse: 'Sheeting - SPP',
        })
        expect(items[1].qty).to.eq(compoundQty)
      })
  })

  it('scans real Cutbit stock back into Sheeting when a CB barcode is provided', function () {
    if (!cutbitBarcode) {
      cy.log('Skipped: set CYPRESS_sheetingCutbitBarcode when Cutbit - SPP has positive stock.')
      this.skip()
    }

    openSheeting()
    selectOperator()

    scanHeaderBarcode(compoundBarcode)
    cy.contains('Scanned Items', { timeout: 20000 }).should('be.visible')
    cy.contains(compoundItemCode).should('be.visible')

    scanClipOrCutbit(cutbitBarcode)

    cy.contains('Cut Bit', { timeout: 20000 }).should('be.visible')
    cy.contains(cutbitBarcode).should('be.visible')
    cy.contains(compoundItemCode).should('be.visible')
  })

  it('dry-runs cutbit reuse when a real Cutbit barcode is provided', function () {
    openSheeting()

    if (!cutbitBarcode || !cutbitBatchNo) {
      cy.log('Skipped: set CYPRESS_sheetingCutbitBarcode and CYPRESS_sheetingCutbitBatch when Cutbit - SPP has positive stock.')
      this.skip()
    }

    const payload = {
      reference_id: `CY-SHT-CB-DRY-${Date.now()}`,
      metadata: {
        process_code: 'SHEETING_PROCESS',
        reference_id: `CY-SHT-CB-DRY-${Date.now()}`,
        run_as: operatorId,
      },
      stock_entry_data: {
        item_code: compoundItemCode,
        batch_no: compoundBatchNo,
        spp_batch_number: compoundBarcode,
        from_warehouse: 'Compound - SPP',
        to_warehouse: 'Sheeting - SPP',
      },
      items: [
        {
          item_code: compoundItemCode,
          batch_no: compoundBatchNo,
          qty: compoundQty,
          spp_batch_number: compoundBarcode,
          is_cut_bit_item: 0,
          s_warehouse: 'Compound - SPP',
        },
        {
          item_code: compoundItemCode,
          batch_no: cutbitBatchNo,
          qty: cutbitQty,
          spp_batch_number: cutbitBarcode,
          is_cut_bit_item: 1,
          s_warehouse: 'Cutbit - SPP',
        },
      ],
      tagged_clips: [
        {
          sheeting_clip: clipBarcode,
          clip_no: clipBarcode,
          qty: compoundQty + cutbitQty,
        },
      ],
    }

    previewSheetingPayload(payload)
      .its('message.stock_entry_data.items')
      .should((items) => {
        expect(items).to.have.length(3)
        expect(items[0].s_warehouse).to.eq('Compound - SPP')
        expect(items[1].s_warehouse).to.eq('Cutbit - SPP')
        expect(items[2].t_warehouse).to.eq('Sheeting - SPP')
        expect(items[2].qty).to.eq(compoundQty + cutbitQty)
      })
  })
})
