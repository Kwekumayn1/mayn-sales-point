"use client";

// Public airtime page opened from a store link: /airtime?vendor=<id>&store=<name>
import { useEffect, useState } from "react";
import AirtimeForm from "../airtime-form";

export default function AirtimePage() {
  const [vendor, setVendor] = useState("");
  const [store, setStore] = useState("");
  const [back, setBack] = useState("");

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    setVendor(q.get("vendor") || "");
    setStore(q.get("store") || "");
    setBack(q.get("back") || "");
  }, []);

  return (
    <main className="mx-auto max-w-md px-4 pb-16 pt-6">
      {back && (
        <a href={back} className="msp-rise mb-3 inline-block text-sm font-bold text-ink/60">
          {"\u2039"} Back to {store || "the store"}
        </a>
      )}
      {store && <p className="msp-rise mb-2 text-xs font-bold uppercase tracking-[0.18em] text-gold">{store}</p>}
      {vendor ? (
        <AirtimeForm mode="store" vendorId={vendor} />
      ) : (
        <p className="text-sm text-ink/60">Open this page from a store link.</p>
      )}
    </main>
  );
}

// END OF FILE
