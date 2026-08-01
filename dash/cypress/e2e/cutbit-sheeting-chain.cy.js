/// <reference types="cypress" />

const allowRealSubmit = Cypress.env('allowRealCutbitSubmit') === true || Cypress.env('allowRealCutbitSubmit') === 'true'

const operatorId = Cypress.env('cutbitOperator') || 'HR-EMP-00482'
const clipBarcode = Cypress.env('cutbitClipBarcode') || 'TEST_CBT_BARCODE_LAZ9'
const clipName = Cypress.env('cutbitClipName') || 'TEST_CBT_CLIP_138'
const sourceItem = Cypress.env('cutbitSourceItem') || 'C_69221'
const sourceItemName = Cypress.env('cutbitSourceItemName') || sourceItem
const sheetingBatchIdentity = Cypress.env('cutbitSheetingBatchIdentity') || '26C28X30-1'
const sourceNativeBatch = Cypress.env('cutbitSourceNativeBatch') || 'C_69221/26/03/31/002'
const freshCompoundIdentity = Cypress.env('cutbitFreshCompoundIdentity') || 'C_69221/26/04/07/002'
const freshCompoundBatch = Cypress.env('cutbitFreshCompoundBatch') || freshCompoundIdentity
const transferQty = Number(Cypress.env('cutbitTransferQty') || 0.1)
const cutbitBatchIdentity = Cypress.env('cutbitBatchIdentity') || `Cutbit_${sourceItem}`
const mappingReference = 'CY-CUTBIT-CHAIN'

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

const ensureCutbitClipMapping = () => {
  frappeCall('frappe.client.get_list', {
    doctype: 'Console Item Clip Mapping',
    filters: [
      ['sheeting_clip', '=', clipName],
      ['spp_batch_number', '=', sheetingBatchIdentity],
      ['reference_id', '=', mappingReference],
    ],
    fields: ['name'],
    limit_page_length: 1,
  }).then((res) => {
    const existing = res.message?.[0]?.name

    if (existing) {
      return frappeCall('frappe.client.set_value', {
        doctype: 'Console Item Clip Mapping',
        name: existing,
        fieldname: {
          compound: sourceItem,
          qty: transferQty,
          is_retired: 0,
          reference_id: mappingReference,
        },
      })
    }

    return frappeCall('frappe.client.insert', {
      doc: {
        doctype: 'Console Item Clip Mapping',
        sheeting_clip: clipName,
        compound: sourceItem,
        spp_batch_number: sheetingBatchIdentity,
        qty: transferQty,
        is_retired: 0,
        reference_id: mappingReference,
      },
    })
  })
}

const cleanupCutbitClipMapping = () => {
  frappeCall('frappe.client.get_list', {
    doctype: 'Console Item Clip Mapping',
    filters: [
      ['sheeting_clip', '=', clipName],
      ['reference_id', '=', mappingReference],
    ],
    fields: ['name'],
    limit_page_length: 20,
  }).then((res) => {
    ;(res.message || []).forEach((row) => {
      frappeCall('frappe.client.set_value', {
        doctype: 'Console Item Clip Mapping',
        name: row.name,
        fieldname: {
          is_retired: 1,
        },
      })
    })
  })
}

describe('Cut Bit Entry to Sheeting reuse chain - staging real submit', { retries: 0 }, () => {
  beforeEach(() => {
    cy.login()
    cy.location('pathname', { timeout: 20000 }).should('not.eq', '/login')
  })

  it('creates real Cutbit stock from a Sheeting clip, then verifies Sheeting can reuse it', function () {
    if (!allowRealSubmit) {
      cy.log('Skipped: set CYPRESS_allowRealCutbitSubmit=true to create a real staging Cut Bit transaction.')
      this.skip()
    }

    ensureCutbitClipMapping()

    openProcess('CUT_BIT_TRANSFER', 'Cut Bit Transfer')

    cy.contains('button[role="combobox"]', 'SELECT OPERATOR', { timeout: 20000 }).click()
    cy.contains('[cmdk-item]', operatorId, { timeout: 20000 }).click()
    cy.contains(operatorId).should('be.visible')

    cy.get('input[placeholder*="SCAN CLIP / BIN BARCODE"]')
      .should('be.enabled')
      .clear()
      .type(`${clipBarcode}{enter}`)

    cy.contains(clipBarcode, { timeout: 20000 }).should('be.visible')
    cy.contains(sourceItemName).should('be.visible')
    cy.contains('Sheeting - SPP').should('be.visible')

    cy.get('input[type="number"]').last().clear().type(`${transferQty}`)
    cy.contains('button', 'Consolidate & Transfer').should('not.be.disabled').click()

    cy.contains('Consolidation Successful', { timeout: 90000 }).should('be.visible')

    frappeCall('frappe.client.get_list', {
      doctype: 'Console Stock Cache',
      filters: [
        ['item_code', '=', sourceItem],
        ['warehouse', '=', 'Cutbit - SPP'],
        ['available_qty', '>', 0],
      ],
      fields: ['item_code', 'warehouse', 'batch_no', 'mix_barcode', 'spp_batch_no', 'available_qty'],
      order_by: 'modified desc',
      limit_page_length: 1,
    }).then((res) => {
      expect(res.message, 'Cutbit stock cache rows').to.have.length.greaterThan(0)
      const producedCutbitBatch = res.message[0].batch_no

      openProcess('SHEETING_PROCESS', 'Sheeting Process')

      frappeCall('shree_polymer_console.shree_polymer_console.api.preview_sheeting_process_payload', {
        payload: {
          reference_id: `CY-SHT-CB-CHAIN-${Date.now()}`,
          metadata: {
            process_code: 'SHEETING_PROCESS',
            reference_id: `CY-SHT-CB-CHAIN-${Date.now()}`,
            run_as: operatorId,
          },
          stock_entry_data: {
            item_code: sourceItem,
            batch_no: freshCompoundBatch,
            spp_batch_number: freshCompoundIdentity,
            from_warehouse: 'Compound - SPP',
            to_warehouse: 'Sheeting - SPP',
          },
          items: [
            {
              item_code: sourceItem,
              batch_no: freshCompoundBatch,
              qty: transferQty,
              spp_batch_number: freshCompoundIdentity,
              is_cut_bit_item: 0,
              s_warehouse: 'Compound - SPP',
            },
            {
              item_code: sourceItem,
              batch_no: producedCutbitBatch,
              qty: transferQty,
              spp_batch_number: producedCutbitBatch,
              is_cut_bit_item: 1,
              s_warehouse: 'Cutbit - SPP',
            },
          ],
          tagged_clips: [
            {
              sheeting_clip: clipBarcode,
              clip_no: clipBarcode,
              qty: transferQty * 2,
            },
          ],
        },
      }).its('message.stock_entry_data.items')
        .should((items) => {
          expect(items).to.have.length(3)
          expect(items[0].s_warehouse).to.eq('Compound - SPP')
          expect(items[1].s_warehouse).to.eq('Cutbit - SPP')
          expect(items[1].batch_no).to.eq(producedCutbitBatch)
          expect(items[2].t_warehouse).to.eq('Sheeting - SPP')
        })
    })

    cleanupCutbitClipMapping()
  })
})
