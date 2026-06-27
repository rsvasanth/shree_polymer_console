import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { U1DispatchEntry } from '../components/processes/U1DispatchEntry'
import { U1ReceiveEntry } from '../components/processes/U1ReceiveEntry'

const mockGetLotStockContext = vi.fn()
const mockInitializeSubmission = vi.fn()
const mockExecuteSubmissionStep = vi.fn()

vi.mock('frappe-react-sdk', () => ({
    useFrappePostCall: (method: string) => {
        const callMap: Record<string, ReturnType<typeof vi.fn>> = {
            'shree_polymer_console.shree_polymer_console.api.get_lot_stock_context': mockGetLotStockContext,
            'shree_polymer_console.shree_polymer_console.api.initialize_submission': mockInitializeSubmission,
            'shree_polymer_console.shree_polymer_console.api.execute_submission_step': mockExecuteSubmissionStep,
        }
        return { call: callMap[method] ?? vi.fn(), loading: false }
    },
}))

const defaultProps = {
    processCode: 'U1_DISPATCH',
    onComplete: vi.fn(),
    onCancel: vi.fn(),
}

function stockContext(scan: string, qty: number) {
    return {
        message: {
            ok: true,
            item_code: `ITEM-${scan}`,
            batch_no: `BATCH-${scan}`,
            spp_batch_no: `SPP-${scan}`,
            lot_no: scan,
            warehouse: 'Unit-2 Store - SPP',
            available_qty: qty,
        },
    }
}

async function addDispatchLot(scan: string) {
    await userEvent.type(screen.getByPlaceholderText(/Scan the lot to dispatch/i), scan)
    await userEvent.click(screen.getByRole('button', { name: /^Add$/i }))
}

async function addReceiveLot(scan: string) {
    await userEvent.type(screen.getByPlaceholderText(/Scan the lot to receive/i), scan)
    await userEvent.click(screen.getByRole('button', { name: /^Add$/i }))
}

beforeEach(() => {
    vi.clearAllMocks()
    mockGetLotStockContext.mockImplementation(({ scan }: { scan: string }) => Promise.resolve(stockContext(scan, scan === 'LOT-2' ? 7 : 5)))
    mockInitializeSubmission.mockResolvedValue({
        message: { status: 'Success', reference_id: 'REF-001', target_logs: [] },
    })
    mockExecuteSubmissionStep.mockResolvedValue({ message: { status: 'Success' } })
})

describe('U1DispatchEntry multi-item flow', () => {
    it('shows an empty manifest and disables final dispatch until rows are added', () => {
        render(<U1DispatchEntry {...defaultProps} />)

        expect(screen.getByText('Items to Dispatch (0)')).toBeInTheDocument()
        expect(screen.getByText(/No items added yet/i)).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /Dispatch All Items/i })).toBeDisabled()
    })

    it('adds multiple rows without submitting, rejects duplicates, removes rows, and submits one bulk payload', async () => {
        render(<U1DispatchEntry {...defaultProps} />)

        await addDispatchLot('LOT-1')

        await waitFor(() => expect(screen.getByText('Items to Dispatch (1)')).toBeInTheDocument())
        expect(mockInitializeSubmission).not.toHaveBeenCalled()
        expect(screen.getByText('ITEM-LOT-1')).toBeInTheDocument()

        await addDispatchLot('LOT-2')

        await waitFor(() => expect(screen.getByText('Items to Dispatch (2)')).toBeInTheDocument())
        expect(screen.getByText('ITEM-LOT-2')).toBeInTheDocument()
        expect(screen.getByText('12')).toBeInTheDocument()

        await addDispatchLot('LOT-2')

        expect(await screen.findByText(/Lot already scanned/i)).toBeInTheDocument()
        expect(screen.getByText('Items to Dispatch (2)')).toBeInTheDocument()

        await userEvent.click(screen.getByRole('button', { name: /Remove LOT-1/i }))

        await waitFor(() => expect(screen.getByText('Items to Dispatch (1)')).toBeInTheDocument())
        expect(screen.queryByText('ITEM-LOT-1')).not.toBeInTheDocument()
        expect(screen.getByText('7')).toBeInTheDocument()

        await userEvent.click(screen.getByRole('button', { name: /Dispatch All Items/i }))

        await waitFor(() => expect(mockInitializeSubmission).toHaveBeenCalledTimes(1))
        expect(mockInitializeSubmission).toHaveBeenCalledWith({
            payload: expect.objectContaining({
                metadata: expect.objectContaining({ process_code: 'U1_DISPATCH' }),
                items: [
                    expect.objectContaining({
                        item_code: 'ITEM-LOT-2',
                        batch_no: 'BATCH-LOT-2',
                        lot_no: 'LOT-2',
                        source_warehouse: 'Unit-2 Store - SPP',
                        qty_nos: 7,
                    }),
                ],
            }),
        })
    })
})

describe('U1ReceiveEntry multi-item flow', () => {
    it('adds multiple rows without submitting and submits one receive payload', async () => {
        render(<U1ReceiveEntry {...defaultProps} processCode="U1_RECEIVE" />)

        expect(screen.getByText('Items to Receive (0)')).toBeInTheDocument()
        expect(screen.getByRole('button', { name: /Receive All Items/i })).toBeDisabled()

        await addReceiveLot('LOT-1')
        await addReceiveLot('LOT-2')

        await waitFor(() => expect(screen.getByText('Items to Receive (2)')).toBeInTheDocument())
        expect(mockInitializeSubmission).not.toHaveBeenCalled()

        await userEvent.click(screen.getByRole('button', { name: /Receive All Items/i }))

        await waitFor(() => expect(mockInitializeSubmission).toHaveBeenCalledTimes(1))
        expect(mockInitializeSubmission).toHaveBeenCalledWith({
            payload: expect.objectContaining({
                metadata: expect.objectContaining({ process_code: 'U1_RECEIVE' }),
                items: [
                    expect.objectContaining({
                        item_code: 'ITEM-LOT-1',
                        lot_no: 'LOT-1',
                        transit_warehouse: 'Unit-2 Store - SPP',
                        qty_nos: 5,
                    }),
                    expect.objectContaining({
                        item_code: 'ITEM-LOT-2',
                        lot_no: 'LOT-2',
                        transit_warehouse: 'Unit-2 Store - SPP',
                        qty_nos: 7,
                    }),
                ],
            }),
        })
    })
})
