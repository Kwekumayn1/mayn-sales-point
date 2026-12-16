"use client";

// The Buy for Customer pop-up: only the packages, as big buttons.
// Continue opens the checkout page, where the customer's number is entered.
import { createPortal } from "react-dom";
import Link from "next/link";

const money = (n: number) => "GHS " + Number(n).toFixed(2);

export default function BuySheet(props: {
  open: any;
  balance: number;
  openVariants: any[];
  costOfVariant: (v: any) => number;
  costOfProduct: (p: any) => number;
  variantId: string;
  setVariantId: (id: string) => void;
  onClose: () => void;
}) {
  const { open, balance, openVariants, costOfVariant, costOfProduct, variantId, setVariantId, onClose } = props;
  if (typeof document === "undefined") return null;

  const chosen = openVariants.find((v) => v.id === variantId);
  const price = openVariants.length ? (chosen ? costOfVariant(chosen) : null) : costOfProduct(open);
  const href =
    "/dashboard/wallet-order/checkout?product=" +
    encodeURIComponent(open.id) +
    (chosen ? "&variant=" + encodeURIComponent(chosen.id) : "");

  return createPortal(
    <div
      className="msp-modal-backdrop fixed inset-0 z-[100] flex items-end justify-center bg-black/60 p-3 backdrop-blur-sm sm:items-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="msp-modal-card flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="msp-chrome flex items-center gap-3 p-4 text-white">
          {open.image_url && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={open.image_url} alt="" className="h-14 w-14 shrink-0 rounded-xl object-cover" />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-lg font-extrabold leading-tight">{open.name}</div>
            <div className="mt-0.5 text-xs text-white/70">
              {openVariants.length > 0 ? "Choose a package" : "Tap Continue"} | Wallet: {money(balance)}
            </div>
          </div>
          <button
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-lg"
            aria-label="Close"
          >
            {"✕"}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {open.description && <p className="mb-3 text-sm text-ink/70">{open.description}</p>}
          {openVariants.length > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {openVariants.map((v) => {
                const on = variantId === v.id;
                return (
                  <button
                    key={v.id}
                    onClick={() => setVariantId(v.id)}
                    className={`rounded-2xl border-2 p-3 text-left ${on ? "border-gold bg-paper shadow-md" : "border-line bg-white"}`}
                  >
                    <div className="text-base font-extrabold leading-tight">{v.name}</div>
                    <div className={`mt-1 text-sm font-bold ${on ? "text-gold" : "text-ink/70"}`}>{money(costOfVariant(v))}</div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl bg-paper p-4 text-center">
              <div className="text-sm text-ink/60">Price</div>
              <div className="text-2xl font-black">{money(costOfProduct(open))}</div>
            </div>
          )}
        </div>

        <div className="border-t border-line bg-white p-4">
          {price === null ? (
            <div className="rounded-pill bg-ink/10 py-4 text-center text-base font-extrabold text-ink/50">Tap a package above</div>
          ) : (
            <Link
              href={href}
              className="block rounded-pill bg-gold py-4 text-center text-lg font-extrabold text-white shadow"
            >
              Continue {chosen ? "- " + chosen.name + " " : ""}- {money(price)}
            </Link>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

// END OF FILE
