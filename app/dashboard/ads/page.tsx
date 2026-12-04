"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { DESIGNS, W, H, drawAd } from "./designs";
import type { AdKind } from "./designs";

const card = "rounded-2xl border border-line bg-white p-5";
const input = "mt-1 w-full rounded-xl border border-line bg-white px-3 py-3 text-sm";
const button =
  "rounded-xl bg-indigo px-4 py-3 text-sm font-semibold text-white disabled:opacity-50";
const lightButton =
  "rounded-xl border border-line bg-white px-4 py-3 text-sm font-semibold text-ink disabled:opacity-50";

const HEADLINES: Record<AdKind, string> = {
  ussd: "Buy cheap data bundles anytime, even without internet",
  link: "Buy cheap data bundles online in seconds",
};

export default function AdMakerPage() {
  const supabase: any = useMemo(() => createClient(), []);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [kind, setKind] = useState<AdKind>("ussd");
  const [designId, setDesignId] = useState(DESIGNS[0].id);
  const [vendorName, setVendorName] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [phone, setPhone] = useState("");
  const [ussdCode, setUssdCode] = useState("*426*240#");
  const [link, setLink] = useState("");
  const [headline, setHeadline] = useState(HEADLINES.ussd);
  const [subline, setSubline] = useState("Fast delivery \u2022 MTN \u2022 Telecel \u2022 AT");
  const [touchedHeadline, setTouchedHeadline] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  // The vendor's own details fill the ad
  useEffect(() => {
    (async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;
      const { data: p } = await supabase
        .from("profiles")
        .select("full_name, phone, vendor_id")
        .eq("id", user.id)
        .single();
      if (p) {
        setVendorName(String(p.full_name || "").trim() || "Mayn Sales Point");
        setPhone(String(p.phone || "").trim());
        setVendorId(p.vendor_id ? String(p.vendor_id) : "");
      }
      const { data: s } = await supabase
        .from("ussd_settings")
        .select("ussd_code")
        .eq("id", 1)
        .maybeSingle();
      if (s && s.ussd_code) setUssdCode(String(s.ussd_code));
      const { data: st } = await supabase
        .from("storefronts")
        .select("storefront_slug")
        .eq("vendor_id", user.id)
        .maybeSingle();
      if (st && st.storefront_slug) {
        const host = window.location.host;
        setLink(host + "/s/" + String(st.storefront_slug).trim());
      }
    })();
  }, [supabase]);

  // Switching ad type swaps the headline, unless the vendor wrote their own
  useEffect(() => {
    if (!touchedHeadline) setHeadline(HEADLINES[kind]);
  }, [kind, touchedHeadline]);

  // Redraw the preview whenever anything changes
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const c = cv.getContext("2d");
    if (!c) return;
    const d = DESIGNS.find((x) => x.id === designId) || DESIGNS[0];
    drawAd(c, d, {
      kind,
      vendorName: vendorName || "Mayn Sales Point",
      headline: headline || HEADLINES[kind],
      subline,
      phone,
      ussdCode,
      vendorId,
      link,
    });
  }, [kind, designId, vendorName, headline, subline, phone, ussdCode, vendorId, link]);

  function pictureBlob(): Promise<Blob | null> {
    return new Promise((resolve) => {
      const cv = canvasRef.current;
      if (!cv) return resolve(null);
      cv.toBlob((b) => resolve(b), "image/png");
    });
  }

  const fileName = "mayn-" + (kind === "ussd" ? "ussd" : "store") + "-ad.png";

  async function download() {
    setNotice("");
    const blob = await pictureBlob();
    if (!blob) {
      setNotice("Could not make the picture. Please try again.");
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    setNotice("Saved. If the picture opens instead, press and hold it, then choose Save.");
  }

  async function share() {
    setNotice("");
    setBusy(true);
    try {
      const blob = await pictureBlob();
      if (!blob) throw new Error("no picture");
      const file = new File([blob], fileName, { type: "image/png" });
      const nav: any = navigator;
      if (nav.canShare && nav.canShare({ files: [file] })) {
        await nav.share({ files: [file] });
      } else {
        await download();
        setNotice("Sharing isn't supported on this browser, so the picture was downloaded instead.");
      }
    } catch (e: any) {
      if (!(e && e.name === "AbortError")) setNotice("Could not share. Use Download instead.");
    }
    setBusy(false);
  }

  const linkMissing = kind === "link" && !link;
  const idMissing = kind === "ussd" && !vendorId;

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <p className="text-xs uppercase tracking-wide text-ink/50">Mayn Sales Point</p>
      <h1 className="mt-1 font-display text-2xl text-indigo">Ad Maker</h1>
      <p className="mt-1 text-sm text-ink/60">
        Make a WhatsApp status picture for your USSD code or store link, then download or share it.
      </p>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <section className={card + " space-y-5"}>
          <div>
            <p className="text-sm font-semibold">What do you want to advertise?</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                className={kind === "ussd" ? button : lightButton}
                onClick={() => setKind("ussd")}
              >
                USSD code
              </button>
              <button
                className={kind === "link" ? button : lightButton}
                onClick={() => setKind("link")}
              >
                Store link
              </button>
            </div>
            {linkMissing && (
              <p className="mt-2 text-xs text-red-700">
                You have no store link yet. Set it on My Storefront first.
              </p>
            )}
            {idMissing && (
              <p className="mt-2 text-xs text-red-700">You have no Vendor ID yet. Ask the admin.</p>
            )}
          </div>

          <div>
            <p className="text-sm font-semibold">Design</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {DESIGNS.map((d) => (
                <button
                  key={d.id}
                  onClick={() => setDesignId(d.id)}
                  className={
                    "flex items-center gap-2 rounded-full border px-3 py-2 text-xs font-semibold " +
                    (designId === d.id ? "border-indigo ring-2 ring-indigo" : "border-line")
                  }
                >
                  <span
                    className="inline-block h-4 w-4 rounded-full border border-black/10"
                    style={{ background: d.bg }}
                  />
                  {d.name}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-sm font-semibold">Headline</label>
            <textarea
              className={input + " min-h-[80px]"}
              value={headline}
              maxLength={90}
              onChange={(e: any) => {
                setHeadline(e.target.value);
                setTouchedHeadline(true);
              }}
            />
          </div>

          <div>
            <label className="text-sm font-semibold">Offer line (optional)</label>
            <input
              className={input}
              value={subline}
              maxLength={60}
              onChange={(e: any) => setSubline(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-semibold">Name on ad</label>
              <input
                className={input}
                value={vendorName}
                maxLength={30}
                onChange={(e: any) => setVendorName(e.target.value)}
              />
            </div>
            <div>
              <label className="text-sm font-semibold">WhatsApp / phone</label>
              <input
                className={input}
                value={phone}
                maxLength={16}
                onChange={(e: any) => setPhone(e.target.value)}
              />
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <div className="mx-auto w-full max-w-[340px] overflow-hidden rounded-2xl border border-line shadow-sm">
            <canvas ref={canvasRef} width={W} height={H} className="block h-auto w-full" />
          </div>
          <div className="mx-auto grid max-w-[340px] grid-cols-2 gap-2">
            <button className={button} onClick={share} disabled={busy || linkMissing || idMissing}>
              {busy ? "Opening..." : "Share"}
            </button>
            <button className={lightButton} onClick={download} disabled={linkMissing || idMissing}>
              Download
            </button>
          </div>
          {notice && <p className="mx-auto max-w-[340px] text-center text-xs text-ink/70">{notice}</p>}
          <p className="mx-auto max-w-[340px] text-center text-xs text-ink/50">
            Tip: tap Share and choose WhatsApp, then My status.
          </p>
        </section>
      </div>
    </main>
  );
}

// END OF FILE
