// Some tests start git or compile a small program, which a busy computer does slowly.
const TEST_TIMEOUT_MS = 30_000;

export default { test: { testTimeout: TEST_TIMEOUT_MS } };
