"use client";

import { useAppKit, useAppKitAccount } from "@reown/appkit/react";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { erc20Abi, formatUnits, parseUnits, type Address, type Hash } from "viem";
import { useChainId, useConfig, useReadContract, useSwitchChain, useWriteContract } from "wagmi";
import { waitForTransactionReceipt } from "wagmi/actions";
import { base } from "wagmi/chains";
import { USDC_ADDRESS } from "@/config";

type Step =
  | { kind: "idle" }
  | { kind: "pricing" }
  | { kind: "wallet"; depositUsdc: string }
  | { kind: "confirming"; hash: Hash }
  | { kind: "paying"; hash: Hash }
  | { kind: "tracking"; id: string; hash: Hash; offramp: Offramp }
  | { kind: "error"; message: string; hash?: Hash };

interface Price {
  exchange_rate: number;
  deposit_usdc: string;
  platform_fee_usdc: string;
  partner_fee_usdc: string;
  deposit_address: string;
}

interface Offramp {
  id: string;
  status: string;
  payout_amount: number | null;
  receipt_number: string | null;
  failure_reason: string | null;
  refund: { transaction_hash: string } | null;
}

const NETWORKS = ["Safaricom", "Airtel"] as const;
const FINAL = new Set(["completed", "refunded", "failed"]);

const post = async <T,>(path: string, body: unknown): Promise<T> => {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
  return data;
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function CashOut() {
  const { open } = useAppKit();
  const { address, isConnected } = useAppKitAccount();
  const chainId = useChainId();
  const config = useConfig();
  const switchChain = useSwitchChain();
  const writeContract = useWriteContract();
  const [phone, setPhone] = useState("");
  const [network, setNetwork] = useState<(typeof NETWORKS)[number]>("Safaricom");
  const [amount, setAmount] = useState("90");
  const [price, setPrice] = useState<Price | null>(null);
  const [step, setStep] = useState<Step>({ kind: "idle" });

  const balance = useReadContract({
    address: USDC_ADDRESS,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: address ? [address as Address] : undefined,
    chainId: base.id,
    query: { enabled: !!address, refetchInterval: 15_000 },
  });

  const rate = useQuery({
    queryKey: ["kes-rate"],
    queryFn: async () => {
      const response = await fetch("/api/rate");
      if (!response.ok) throw new Error(`Rate unavailable (${response.status})`);
      return ((await response.json()) as { exchange_rate: number }).exchange_rate;
    },
    refetchInterval: 60_000,
  });
  const kesRate = price?.exchange_rate ?? rate.data;
  const balanceUsdc = balance.data === undefined ? undefined : formatUnits(balance.data, 6);
  const balanceKes =
    balanceUsdc === undefined || kesRate === undefined
      ? undefined
      : (Number(balanceUsdc) * kesRate).toLocaleString("en-KE", { maximumFractionDigits: 2 });

  const busy = ["pricing", "wallet", "confirming", "paying"].includes(step.kind) ||
    (step.kind === "tracking" && !FINAL.has(step.offramp.status));

  const preview = async () => {
    setStep({ kind: "pricing" });
    try {
      setPrice(await post<Price>("/api/rate", { amount: Number(amount) }));
      setStep({ kind: "idle" });
    } catch (error) {
      setStep({ kind: "error", message: (error as Error).message });
    }
  };

  /** Prices the payout and opens the wallet in one go, so the amount sent always matches the rate. */
  const cashOut = async () => {
    if (!address) return open();
    let hash: Hash | undefined;
    try {
      setStep({ kind: "pricing" });
      const fresh = await post<Price>("/api/rate", { amount: Number(amount) });
      setPrice(fresh);
      if (chainId !== base.id) await switchChain.mutateAsync({ chainId: base.id });
      setStep({ kind: "wallet", depositUsdc: fresh.deposit_usdc });
      hash = await writeContract.mutateAsync({
        address: USDC_ADDRESS,
        abi: erc20Abi,
        functionName: "transfer",
        args: [fresh.deposit_address as Address, parseUnits(fresh.deposit_usdc, 6)],
        chainId: base.id,
      });
      setStep({ kind: "confirming", hash });
      await waitForTransactionReceipt(config, { hash, chainId: base.id });
      setStep({ kind: "paying", hash });
      const offramp = await post<Offramp>("/api/pay", {
        amount: Number(amount),
        transactionHash: hash,
        phone,
        network,
        refundAddress: address,
      });
      let current = offramp;
      setStep({ kind: "tracking", id: offramp.id, hash, offramp: current });
      while (!FINAL.has(current.status)) {
        await sleep(4_000);
        const response = await fetch(`/api/status?id=${offramp.id}`);
        if (response.ok) current = (await response.json()) as Offramp;
        setStep({ kind: "tracking", id: offramp.id, hash, offramp: current });
      }
      balance.refetch();
    } catch (error) {
      const message = (error as { shortMessage?: string }).shortMessage ?? (error as Error).message;
      setStep({ kind: "error", message, hash });
    }
  };

  return (
    <div className="w-full max-w-md space-y-6 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold">Cash out to M-Pesa</h1>
          <p className="text-sm text-zinc-500">USDC on Base → Kenyan shillings</p>
        </div>
        <appkit-button size="sm" />
      </div>

      {isConnected && (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Wallet balance:{" "}
          <span className="font-medium text-zinc-900 dark:text-zinc-100">
            {balanceUsdc === undefined ? "…" : `${balanceUsdc} USDC`}
          </span>
          {balanceKes !== undefined && <span> ≈ {balanceKes} KES</span>}
        </p>
      )}

      <div className="space-y-4">
        <label className="block space-y-1">
          <span className="text-sm font-medium">Amount to receive (KES)</span>
          <input
            inputMode="numeric"
            value={amount}
            onChange={(event) => {
              setAmount(event.target.value.replace(/\D/g, ""));
              setPrice(null);
            }}
            className="w-full rounded-lg border border-zinc-300 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium">M-Pesa / Airtel number</span>
          <input
            inputMode="tel"
            placeholder="07…"
            value={phone}
            onChange={(event) => setPhone(event.target.value.trim())}
            className="w-full rounded-lg border border-zinc-300 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium">Network</span>
          <select
            value={network}
            onChange={(event) => setNetwork(event.target.value as (typeof NETWORKS)[number])}
            className="w-full rounded-lg border border-zinc-300 px-3 py-2 dark:border-zinc-700 dark:bg-zinc-900"
          >
            {NETWORKS.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>

      {price && (
        <dl className="grid grid-cols-2 gap-y-1 rounded-lg bg-zinc-50 p-3 text-sm dark:bg-zinc-900">
          <dt className="text-zinc-500">You send</dt>
          <dd className="text-right font-medium">{price.deposit_usdc} USDC</dd>
          <dt className="text-zinc-500">Rate</dt>
          <dd className="text-right">1 USDC = {price.exchange_rate} KES</dd>
          <dt className="text-zinc-500">Fees included</dt>
          <dd className="text-right">
            {(Number(price.platform_fee_usdc) + Number(price.partner_fee_usdc)).toFixed(6)} USDC
          </dd>
        </dl>
      )}

      <div className="flex gap-3">
        <button
          type="button"
          onClick={preview}
          disabled={busy || !amount}
          className="flex-1 rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium disabled:opacity-50 dark:border-zinc-700"
        >
          See price
        </button>
        <button
          type="button"
          onClick={cashOut}
          disabled={busy || !amount || (isConnected && phone.length < 9)}
          className="flex-1 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-zinc-900"
        >
          {isConnected ? `Cash out ${amount || 0} KES` : "Connect wallet"}
        </button>
      </div>

      <StepView step={step} />
    </div>
  );
}

function StepView({ step }: { step: Step }) {
  const link = (hash: string) => (
    <a className="underline" href={`https://basescan.org/tx/${hash}`} target="_blank" rel="noreferrer">
      {hash.slice(0, 10)}…
    </a>
  );
  switch (step.kind) {
    case "idle":
      return null;
    case "pricing":
      return <p className="text-sm text-zinc-500">Getting the exact price…</p>;
    case "wallet":
      return <p className="text-sm text-zinc-500">Confirm sending {step.depositUsdc} USDC in your wallet…</p>;
    case "confirming":
      return <p className="text-sm text-zinc-500">Waiting for Base to confirm {link(step.hash)}…</p>;
    case "paying":
      return <p className="text-sm text-zinc-500">Starting the payout…</p>;
    case "tracking": {
      const { offramp } = step;
      const tone =
        offramp.status === "completed"
          ? "text-emerald-600"
          : offramp.status === "refunded" || offramp.status === "failed"
            ? "text-red-600"
            : "text-zinc-500";
      return (
        <div className="space-y-1 text-sm">
          <p className={`font-medium ${tone}`}>
            {offramp.status === "completed"
              ? `Paid ${offramp.payout_amount} KES · receipt ${offramp.receipt_number ?? "pending"}`
              : `Status: ${offramp.status}`}
          </p>
          {offramp.failure_reason && <p className="text-zinc-500">{offramp.failure_reason}</p>}
          {offramp.refund && <p className="text-zinc-500">Refunded to your wallet: {link(offramp.refund.transaction_hash)}</p>}
          <p className="text-zinc-500">Deposit: {link(step.hash)}</p>
        </div>
      );
    }
    case "error":
      return (
        <div className="space-y-1 text-sm text-red-600">
          <p>{step.message}</p>
          {step.hash && <p className="text-zinc-500">Deposit: {link(step.hash)}</p>}
        </div>
      );
  }
}
