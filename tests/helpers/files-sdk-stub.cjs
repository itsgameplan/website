// Object storage is not used by the tests; files-sdk is ESM-only and cannot be required from tsx's CJS output.
class Files { constructor() { throw new Error("object storage is not available in tests"); } }
module.exports = { Files, neon: () => ({}) };
