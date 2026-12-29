// Each worker loads the grammars of the languages in its own memory: one per processor can use up all of the computer's.
const MAX_WORKERS = 4;
// Some tests start git or compile a small program, which a busy computer does slowly.
const TEST_TIMEOUT_MS = 30_000;

export default {
  test: { minWorkers: 1, maxWorkers: MAX_WORKERS, testTimeout: TEST_TIMEOUT_MS },
};
