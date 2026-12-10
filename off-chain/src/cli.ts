import {
  getBundledValidators,
  hasBundledBlueprint,
  PayChainContract,
} from "./contract.js";
import {
  createPayChainContractFromEnv,
  loadEnv,
  topupOnDevnet,
} from "./node.js";

function printStatus(): void {
  if (!hasBundledBlueprint()) {
    console.log("No blueprint bundled.");
    console.log(
      "Build the on-chain component first:  just -f ../on-chain/Justfile build",
    );
    return;
  }

  const { treasury, linearVesting } = getBundledValidators();
  const offline = new PayChainContract({ network: "preprod" });
  const vesting = offline.getVestingScripts();

  console.log("Bundled PayChain on-chain blueprint:");
  console.log(`  treasury       (spend/withdraw/publish): ${treasury.length} hex chars`);
  console.log(`  linear_vesting (ContractsLibrary spend): ${linearVesting.length} hex chars`);
  console.log(`  linear_vesting hash:                     ${vesting.scriptHash}`);
  console.log(`  linear_vesting preprod address:          ${vesting.scriptAddress}`);
  console.log("");

  const env = loadEnv();
  if (env.ok) {
    console.log(`Environment ready (${env.env.network}).`);
    console.log("Commands:");
    console.log("  npx tsx src/cli.ts treasury <threshold> <pkh1,pkh2,pkh3>");
    console.log("  npx tsx src/cli.ts fund <threshold> <pkh1,pkh2,pkh3> <lovelace>");
  } else {
    console.log("To submit transactions directly from CLI, configure:");
    for (const key of env.missing) console.log(`  - ${key}`);
  }
}

function previewTreasury(thresholdStr: string, pkhsCsv: string): void {
  if (!hasBundledBlueprint()) {
    throw new Error("Build on-chain first: just -f ../on-chain/Justfile build");
  }
  const threshold = Number(thresholdStr);
  const signers = pkhsCsv.split(",").map((s) => s.trim()).filter(Boolean);
  const contract = new PayChainContract({ network: "preprod" });
  const scripts = contract.getTreasuryScripts({ signers, threshold });
  console.log(JSON.stringify(scripts, null, 2));
}

async function fund(
  thresholdStr: string,
  pkhsCsv: string,
  lovelaceStr: string,
): Promise<void> {
  const envRes = loadEnv();
  if (!envRes.ok) {
    throw new Error(`Missing configuration: ${envRes.missing.join(", ")}`);
  }
  const { contract, wallet, provider } = await createPayChainContractFromEnv({
    env: envRes.env,
  });
  if (!wallet) throw new Error("MNEMONIC is required to fund the treasury.");

  const address = await wallet.getChangeAddress();
  await topupOnDevnet(provider, address, "10000");

  const threshold = Number(thresholdStr);
  const signers = pkhsCsv.split(",").map((s) => s.trim()).filter(Boolean);
  const built = await contract.fundTreasury(
    { signers, threshold },
    { lovelace: BigInt(lovelaceStr) },
  );
  await built.sign();
  await built.submit();
  console.log(`Funded treasury (${built.txHash}).`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case undefined:
    case "status":
      printStatus();
      break;
    case "treasury":
      if (args.length < 2) {
        throw new Error("usage: treasury <threshold> <pkh1,pkh2,...>");
      }
      previewTreasury(args[0]!, args[1]!);
      break;
    case "fund":
      if (args.length < 3) {
        throw new Error("usage: fund <threshold> <pkh1,pkh2,...> <lovelace>");
      }
      await fund(args[0]!, args[1]!, args[2]!);
      break;
    default:
      throw new Error(`Unknown command "${command}". Use: status | treasury | fund`);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
