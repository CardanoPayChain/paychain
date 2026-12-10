// Library entry point. Re-exports the runtime-agnostic core so the package can
// be imported identically from Cloudflare Workers, browsers, or Node backends:
//
//   import { PayChainContract, mergePartialWitness } from "paychain-off-chain";
//
// Node-only helpers (reading `.env` files from disk, wiring Yaci / Demeter)
// live under "paychain-off-chain/node".
export * from "./contract.js";
