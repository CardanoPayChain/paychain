import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import {
  BlockfrostProvider,
  customNetwork,
  MeshWallet,
  NetworkInput,
  YaciProvider,
} from "@meshsdk/core";

import { PayChainContract } from "./contract.js";

const NETWORK_IDS = { preview: 0, preprod: 0, mainnet: 1 } as const;
export type Network = keyof typeof NETWORK_IDS;

export const demeterUrl = (network: Network, apiKey: string) =>
  `https://${apiKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`;

export type ChainProvider = BlockfrostProvider | YaciProvider;

export type ProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | { kind: "blockfrost"; url: string };

export type PayChainEnv = {
  network: Network;
  networkId: 0 | 1;
  provider: ProviderConfig;
  mnemonic?: string[];
};

export type EnvResult =
  | { ok: true; env: PayChainEnv }
  | { ok: false; missing: string[] };

export function loadEnv(
  envFiles = ["../.env", ".env.local", ".env"],
  options: { requireMnemonic?: boolean } = { requireMnemonic: true },
): EnvResult {
  for (const path of envFiles) {
    if (existsSync(path)) loadDotenv({ path, override: false });
  }

  const network = (process.env.CARDANO_NETWORK ?? "preprod") as Network;
  const mnemonicRaw = (process.env.MNEMONIC ?? "").trim();
  const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
  const blockfrostKey = (process.env.BLOCKFROST_PROJECT_ID ?? "").trim();

  const missing: string[] = [];
  if (!(network in NETWORK_IDS)) {
    missing.push("CARDANO_NETWORK (one of preview|preprod|mainnet)");
  }

  let provider: ProviderConfig;
  if (indexerUrl) {
    const adminUrl = (process.env.YACI_ADMIN_URL ?? "").trim();
    provider = { kind: "yaci", url: indexerUrl, adminUrl: adminUrl || undefined };
  } else if (blockfrostKey) {
    provider = {
      kind: "blockfrost",
      url: `https://cardano-${network}.blockfrost.io/api/v0`,
    };
  } else {
    const apiKey = (process.env.DEMETER_API_KEY ?? "").trim();
    if (!apiKey) {
      missing.push("DEMETER_API_KEY (or BLOCKFROST_PROJECT_ID, or local INDEXER_URL)");
    }
    provider = {
      kind: "blockfrost",
      url: demeterUrl(network in NETWORK_IDS ? network : "preprod", apiKey),
    };
  }

  if (options.requireMnemonic && !mnemonicRaw) {
    missing.push("MNEMONIC");
  }
  if (missing.length > 0) return { ok: false, missing };

  return {
    ok: true,
    env: {
      network,
      networkId: NETWORK_IDS[network],
      provider,
      mnemonic: mnemonicRaw ? mnemonicRaw.split(/\s+/) : undefined,
    },
  };
}

export function createProvider(config: ProviderConfig): ChainProvider {
  if (config.kind === "yaci") {
    return config.adminUrl
      ? new YaciProvider(config.url, config.adminUrl)
      : new YaciProvider(config.url);
  }
  const projectId = (process.env.BLOCKFROST_PROJECT_ID ?? "").trim();
  if (projectId && config.url.includes("blockfrost.io")) {
    return new BlockfrostProvider(projectId);
  }
  return new BlockfrostProvider(config.url);
}

export async function resolveNetwork(
  env: Pick<PayChainEnv, "network" | "provider">,
  provider: ChainProvider,
): Promise<NetworkInput> {
  if (env.provider.kind !== "yaci") return env.network;

  let slotLengthMs = 1000;
  let epochLength = 432000;
  let magic: number | undefined;
  try {
    const genesis = await provider.get("genesis");
    if (Number(genesis?.slot_length) > 0) slotLengthMs = Number(genesis.slot_length) * 1000;
    if (Number(genesis?.epoch_length) > 0) epochLength = Number(genesis.epoch_length);
    if (Number.isSafeInteger(genesis?.network_magic)) magic = genesis.network_magic;
  } catch {
    // Keep 1s devnet default when /genesis is absent.
  }
  const block = await provider.get("blocks/latest");
  const slot = Number(block?.slot);
  const time = Number(block?.time);
  if (!Number.isFinite(slot) || !Number.isFinite(time)) {
    throw new Error("The devnet returned no latest block to derive its slot timing");
  }
  return customNetwork({
    name: "devnet",
    magic,
    systemStart: time * 1000 - slot * slotLengthMs,
    slotLengthMs,
    epochLength,
  });
}

export async function createPayChainContractFromEnv(options: {
  env: PayChainEnv;
}): Promise<{
  contract: PayChainContract;
  wallet?: MeshWallet;
  provider: ChainProvider;
}> {
  const { env } = options;
  const provider = createProvider(env.provider);
  let wallet: MeshWallet | undefined;
  if (env.mnemonic) {
    wallet = new MeshWallet({
      networkId: env.networkId,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words: env.mnemonic },
    });
    await wallet.init();
  }

  const contract = new PayChainContract({
    provider,
    network: await resolveNetwork(env, provider),
    wallet,
  });

  return { contract, wallet, provider };
}

export async function topupOnDevnet(
  provider: ChainProvider,
  address: string,
  ada: string,
): Promise<boolean> {
  if (provider instanceof YaciProvider) {
    await provider.addressTopup(address, ada);
    return true;
  }
  return false;
}
