"use client";

// The Buy for Customer pop-up: packages as big buttons, the customer's
// number in a big checked box, and one clear Buy button (same style as the store link).
import { createPortal } from "react-dom";
import Link from "next/link";
import { isPhoneField, ghanaLocal, phoneProblem, cleanPhoneTyping } from "@/lib/phone";

const money = (n: number) => "GHS " + Number(n).toFixed(2);

function inputModeFor(t: string | null): "numeric" | "tel" | "email" | "text" {
  const x = (t || "").toLowerCase();
  if (x === "number") return "numeric";
  if (x === "phone" || x === "tel") return "tel";
  if (x === "email") return "email";
  return "text";
}

export default function BuySheet(props: {
  open: any;
  balance: number;
  openVariants: any[];
  openFields: any[];
  costOfVariant: (v: any) => number;
  costOfProduct: (p: any) => number;
  variantId: string;
  setVariantId: (id: string) => void;
  values: Record<string, string>;
  setValues: (v: Record<string, string>) => void;
  busy: boolean;
  formError: string;
  setFormError: (t: string) => void;
  done: { text: string } | null;
  copied: boolean;
  chosen: any;
  cost: number | null;
  onBuy: () => void;
  onCopy: () => void;
  onClose: () => void;
}) {
  const {
    open,
    balance,
    openVariants,
    openFields,
    costOfVariant,
    costOfProduct,
    variantId,
    setVariantId,
    values,
    setValues,
    busy,
    formError,
    setFormError,
    done,
    copied,
    chosen,
    cost,
  } = props;
  const setOpen = (_x: null) => props.onClose();
  const buy = props.onBuy;
  const copy = props.onCopy;

  if (typeof document === "undefined") return null;
  return createPortal(
          <div
            className="msp-modal-backdrop fixed inset-0 z-[100] flex items-end justify-center bg-black/60 p-3 backdrop-blur-sm sm:items-center"
            onClick={() => !busy && setOpen(null)}
            role="dialog"
            aria-modal="true"
          >
            <div
              className="msp-modal-card flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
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
                    {done ? "Done" : openVariants.length > 0 ? "Tap a package, then enter the details" : "Enter the details below"}
                    {" | Wallet: " + money(balance)}
                  </div>
                </div>
                <button
                  onClick={() => !busy && setOpen(null)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-lg"
                  aria-label="Close"
                >
                  {"\u2715"}
                </button>
              </div>

              {done ? (
                <div className="overflow-y-auto p-4">
                  <pre className="whitespace-pre-wrap rounded-xl border border-line bg-paper p-3 text-sm text-ink">
                    {done.text}
                  </pre>
                  <p className="mt-2 text-sm font-semibold text-ink/80">New balance: {money(balance)}</p>
                  <div className="mt-3 flex gap-2">
                    <button onClick={copy} className="rounded-pill bg-gold px-4 py-2 text-sm font-bold text-white">
                      {copied ? "Copied" : "Copy receipt"}
                    </button>
                    <button
                      onClick={() => setOpen(null)}
                      className="rounded-pill border border-line px-4 py-2 text-sm font-bold text-ink"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="flex-1 overflow-y-auto p-4">
                    {open.description && <p className="mb-3 text-sm text-ink/70">{open.description}</p>}

                    {openVariants.length > 0 && (
                      <div className="grid grid-cols-2 gap-2">
                        {openVariants.map((v) => {
                          const on = variantId === v.id;
                          return (
                            <button
                              key={v.id}
                              onClick={() => {
                                setVariantId(v.id);
                                setFormError("");
                              }}
                              className={`rounded-2xl border-2 p-3 text-left ${
                                on ? "border-gold bg-paper shadow-md" : "border-line bg-white"
                              }`}
                            >
                              <div className="text-base font-extrabold leading-tight">{v.name}</div>
                              <div className={`mt-1 text-sm font-bold ${on ? "text-gold" : "text-ink/70"}`}>
                                {money(costOfVariant(v))}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {openVariants.length === 0 && (
                      <div className="rounded-2xl bg-paper p-4 text-center">
                        <div className="text-sm text-ink/60">Price</div>
                        <div className="text-2xl font-black">{money(costOfProduct(open))}</div>
                      </div>
                    )}

                    {openFields.map((f) => {
                      const phone = isPhoneField(f.label, f.field_type);
                      const val = values[f.id] || "";
                      const bad = phone && val.trim() !== "" && !ghanaLocal(val);
                      const good = phone ? ghanaLocal(val) : null;
                      return (
                        <div key={f.id} className="mt-4">
                          <label className="block text-base font-extrabold text-ink">
                            {f.label}
                            {f.is_required && <span className="text-gold"> *</span>}
                          </label>
                          {phone && (
                            <p className="mt-1 text-sm font-semibold text-gold">
                              Enter the customer&apos;s number that should receive the data.
                            </p>
                          )}
                          <input
                            value={val}
                            onChange={(e) =>
                              setValues({ ...values, [f.id]: phone ? cleanPhoneTyping(e.target.value) : e.target.value })
                            }
                            type={phone ? "tel" : "text"}
                            inputMode={phone ? "tel" : inputModeFor(f.field_type)}
                            placeholder={phone ? "e.g. 0241234567" : "Type here"}
                            className={
                              phone
                                ? "mt-2 w-full rounded-2xl border-2 px-4 py-4 text-2xl font-extrabold tracking-wider text-ink placeholder:text-base placeholder:font-semibold placeholder:tracking-normal placeholder:text-ink/40 " +
                                  (bad ? "border-red-600 bg-red-50" : good ? "border-leaf bg-white" : "border-ink bg-white")
                                : "mt-2 w-full rounded-2xl border-2 border-ink/70 bg-white px-4 py-3 text-base font-bold text-ink placeholder:font-normal placeholder:text-ink/40"
                            }
                          />
                          {bad && (
                            <p className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">
                              &#9888; {phoneProblem(val)}
                            </p>
                          )}
                          {good && (
                            <p className="mt-2 rounded-xl bg-paper px-3 py-2 text-sm font-bold text-ink">
                              Data will be sent to:{" "}
                              <span className="text-lg tracking-wider text-gold">
                                {good.slice(0, 3) + " " + good.slice(3, 6) + " " + good.slice(6)}
                              </span>
                            </p>
                          )}
                        </div>
                      );
                    })}

                    {formError && (
                      <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-sm font-bold text-red-700">{formError}</p>
                    )}
                  </div>

                  <div className="border-t border-line bg-white p-4">
                    {(() => {
                      const phoneBad = openFields.some((f) => {
                        const v = (values[f.id] || "").trim();
                        return isPhoneField(f.label, f.field_type) && (v !== "" || f.is_required) && !ghanaLocal(v);
                      });
                      const short = cost !== null && cost > balance + 0.0001;
                      if (short) {
                        return (
                          <Link
                            href="/dashboard/wallet"
                            className="block rounded-pill bg-ink py-4 text-center text-base font-extrabold text-white"
                          >
                            Not enough balance - Top up wallet
                          </Link>
                        );
                      }
                      return (
                        <button
                          onClick={buy}
                          disabled={busy || phoneBad || (openVariants.length > 0 && !chosen)}
                          className="w-full rounded-pill bg-gold py-4 text-lg font-extrabold text-white shadow disabled:opacity-60"
                        >
                          {busy
                            ? "Processing..."
                            : openVariants.length > 0 && !chosen
                            ? "Tap a package above"
                            : phoneBad
                            ? "Enter a correct 10-digit number"
                            : "Buy " + (chosen ? chosen.name + " " : "") + "with wallet - " + money(cost || 0)}
                        </button>
                      );
                    })()}
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body
        );
}

// END OF FILE
