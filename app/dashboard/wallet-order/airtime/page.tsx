"use client";

// Vendor: buy airtime for a customer from the purchase wallet
import Link from "next/link";
import AirtimeForm from "../../../airtime-form";

export default function WalletAirtimePage() {
  return (
    <main className="mx-auto max-w-md px-4 pb-16 pt-4">
      <Link href="/dashboard/wallet-order" className="text-sm font-bold text-ink/60">
        {"\u2039"} Buy for Customer
      </Link>
      <h1 className="mt-2 text-2xl font-black text-ink">Buy airtime</h1>
      <div className="mt-4">
        <AirtimeForm mode="wallet" />
      </div>
    </main>
  );
}

// END OF FILE
