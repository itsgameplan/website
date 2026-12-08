// Test-only module hooks. `server-only` is provided by Next.js at build time and is not an installed package;
// files-sdk (object storage) is ESM-only and unused by tests. Both resolve to local stubs outside Next.
import { registerHooks } from "node:module";
const stubs = {
  "server-only": new URL("./server-only-stub.cjs", import.meta.url).href,
  "files-sdk": new URL("./files-sdk-stub.cjs", import.meta.url).href,
  "files-sdk/neon": new URL("./files-sdk-stub.cjs", import.meta.url).href,
};
registerHooks({
  resolve(specifier, context, next) {
    if (stubs[specifier]) return { url: stubs[specifier], shortCircuit: true, format: "commonjs" };
    return next(specifier, context);
  },
});
