import { HTTPFacilitatorClient, x402ResourceServer } from "@x402/core/server";
import type { Network } from "@x402/core/types";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { withX402 } from "@x402/next";
import { ExactSvmScheme } from "@x402/svm/exact/server";
import type { NextRequest, NextResponse } from "next/server";

// x402 adapter for the one-shot paid funding report. The payment IS the meter:
// nothing here reads or writes plan, entitlement or subscription state, and a
// settled payment buys exactly the response it is attached to. The feature is
// inert unless at least one receiving address is configured; defaults target
// testnets (Base Sepolia, Solana devnet).

export type X402Accept = { scheme: "exact"; price: string; network: Network; payTo: string };
export type X402Config = {
  accepts: X402Accept[];
  facilitatorUrl: string;
};

const evmAddress = /^0x[0-9a-fA-F]{40}$/;
// Base58 shape used by the @x402/svm package itself (SVM_ADDRESS_REGEX).
const solAddress = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const usdPrice = /^\$\d{1,6}(?:\.\d{1,2})?$/; // sane magnitude: a misconfigured price fails inert, not absurd

export function x402Config(): X402Config | null {
  const price = process.env.X402_REPORT_PRICE?.trim() || "$2";
  if (!usdPrice.test(price)) return null;
  const accepts: X402Accept[] = [];
  const payToEvm = process.env.X402_PAY_TO_EVM?.trim();
  const networkEvm = (process.env.X402_NETWORK_EVM?.trim() || "eip155:84532") as Network;
  if (payToEvm && evmAddress.test(payToEvm) && networkEvm.startsWith("eip155:"))
    accepts.push({ scheme: "exact", price, network: networkEvm, payTo: payToEvm });
  const payToSol = process.env.X402_PAY_TO_SOL?.trim();
  const networkSol = (process.env.X402_NETWORK_SOL?.trim() ||
    "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1") as Network;
  if (payToSol && solAddress.test(payToSol) && networkSol.startsWith("solana:"))
    accepts.push({ scheme: "exact", price, network: networkSol, payTo: payToSol });
  if (accepts.length === 0) return null;
  return {
    accepts,
    facilitatorUrl: process.env.X402_FACILITATOR_URL?.trim() || "https://x402.org/facilitator",
  };
}

export const x402ReportDescription =
  "One-shot Startfund funding report for a startup profile: ranked grants, tenders, accelerators and investors with cited amounts.";

type PaidHandler = (request: NextRequest) => Promise<NextResponse>;
// One withX402 wrapper per config fingerprint: constructing it eagerly syncs
// the facilitator's /supported kinds, so rebuild only when a knob changes.
const gateways = new Map<string, PaidHandler>();

export function x402ReportPayment(handler: PaidHandler): PaidHandler | null {
  const config = x402Config();
  if (!config) return null;
  const key = JSON.stringify(config);
  let gateway = gateways.get(key);
  if (!gateway) {
    const facilitator = new HTTPFacilitatorClient({ url: config.facilitatorUrl });
    let server = new x402ResourceServer(facilitator);
    for (const accept of config.accepts)
      server = accept.network.startsWith("solana:")
        ? server.register(accept.network, new ExactSvmScheme())
        : server.register(accept.network, new ExactEvmScheme());
    gateway = withX402(
      handler,
      {
        "/api/x402/report": {
          accepts: config.accepts,
          description: x402ReportDescription,
          mimeType: "application/json",
        },
      },
      server,
    ) as PaidHandler;
    gateways.set(key, gateway);
  }
  return gateway;
}
