import { WagmiAdapter } from "@reown/appkit-adapter-wagmi";
import { base, type AppKitNetwork } from "@reown/appkit/networks";

/** Reown's public project id works on localhost only; set your own for anything else. */
export const projectId = process.env.NEXT_PUBLIC_PROJECT_ID ?? "b56e18d47c72ab683b10814fe9495694";

export const networks: [AppKitNetwork, ...AppKitNetwork[]] = [base];

export const wagmiAdapter = new WagmiAdapter({ networks, projectId, ssr: true });

export const metadata = {
  name: "Partner Demo",
  description: "Cash out USDC to M-Pesa through the Expendi Partner API",
  url: "http://localhost:3000",
  icons: [],
};

/** Native USDC on Base. */
export const USDC_ADDRESS = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" as const;
