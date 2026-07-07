import '@testing-library/jest-dom'

// Carbon Design System uses ResizeObserver internally (useResizeObserver hook).
// jsdom does not ship ResizeObserver, so we provide a no-op stub that satisfies
// the interface without breaking any component behaviour under test.
class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
}
globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver
