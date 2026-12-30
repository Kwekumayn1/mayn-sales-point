"use client";

import { useCallback, useEffect, useState } from "react";

type Latest = { vendorId: string; name: string; phone: string; blocked: boolean };
type Recent = {
  id: string;
  message: string;
  recipient_count: number;
  sent_count: number;
  failed_count: number;
  provider: string | null;
  is_test: boolean;
  created_at: string;
};

const card = "rounded-2xl border border-line bg-white p-5";
const input = "w-full rounded-xl border border-line bg-white px-3 py-3 text-sm";
const button =
  "rounded-xl bg-indigo px-4 py-3 text-sm font-semibold text-white disabled:opacity-50";

const GSM7_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
const GSM7_EXTENDED = "^{}\\[~]|€\f";

function countParts(text: string): number {
  if (text.length === 0) return 0;
  let gsmLength = 0;
  let isGsm = true;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charAt(i);
    if (GSM7_BASIC.indexOf(ch) !== -1) gsmLength += 1;
    else if (GSM7_EXTENDED.indexOf(ch) !== -1) gsmLength += 2;
    else {
      isGsm = false;
      break;
    }
  }
  if (isGsm) return gsmLength <= 160 ? 1 : Math.ceil(gsmLength / 153);
  return text.length <= 70 ? 1 : Math.ceil(text.length / 67);
}

function plainUnder160(text: string): boolean {
  if (text.length === 0 || text.length > 160) return false;
  for (let i = 0; i < text.length; i++) {
    if (GSM7_BASIC.indexOf(text.charAt(i)) === -1) return false;
  }
  return true;
}

export default function VendorBroadcast() {
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [accounts, setAccounts] = useState(0);
  const [withNumber, setWithNumber] = useState(0);
  const [noNumber, setNoNumber] = useState(0);
  const [blocked, setBlocked] = useState(0);
  const [latest, setLatest] = useState<Latest[]>([]);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [showList, setShowList] = useState(false);
  const [group, setGroup] = useState<"all" | "first">("all");
  const [firstTotal, setFirstTotal] = useState(0);
  const [firstWithNumber, setFirstWithNumber] = useState(0);
  const [firstNoNumber, setFirstNoNumber] = useState(0);
  const [firstMembers, setFirstMembers] = useState<Latest[]>([]);
  const [message, setMessage] = useState("");
  const [testNumber, setTestNumber] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/sms/broadcast", { cache: "no-store" });
      const json: any = await res.json().catch(() => null);
      if (json && json.ok) {
        setAccounts(Number(json.accounts) || 0);
        setWithNumber(Number(json.withNumber) || 0);
        setNoNumber(Number(json.noNumber) || 0);
        setBlocked(Number(json.blocked) || 0);
        setLatest((json.latest ?? []) as Latest[]);
        setRecent((json.recent ?? []) as Recent[]);
        setFirstTotal(Number(json.firstTotal) || 0);
        setFirstWithNumber(Number(json.firstWithNumber) || 0);
        setFirstNoNumber(Number(json.firstNoNumber) || 0);
        setFirstMembers((json.firstMembers ?? []) as Latest[]);
        setLoadError("");
      } else {
        setLoadError((json && json.error) || "Could not load the vendor numbers.");
      }
    } catch {
      setLoadError("Could not load the vendor numbers. Check your connection.");
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const parts = countParts(message);
  const isFirst = group === "first";
  const ready = isFirst ? firstWithNumber : withNumber;
  const groupName = isFirst ? "1st vendors" : "vendors";
  const shownList = isFirst ? firstMembers : latest;
  const viaMoolre = plainUnder160(message);

  async function send(test: boolean) {
    if (!message.trim()) {
      setNotice({ ok: false, text: "Write a message first." });
      return;
    }
    if (test && !testNumber.trim()) {
      setNotice({ ok: false, text: "Enter a test number first." });
      return;
    }
    if (!test) {
      if (
        !window.confirm(
          "Send this message to " + ready.toLocaleString() + " " + groupName + " number(s)? This cannot be undone."
        )
      )
        return;
    }
    setBusy(test ? "test" : "all");
    setNotice(null);
    try {
      const res = await fetch("/api/sms/broadcast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, testNumber: test ? testNumber : "", group }),
      });
      const json: any = await res.json().catch(() => null);
      if (!res.ok || !json || !json.ok) {
        setNotice({ ok: false, text: (json && json.error) || "Could not send. Try again." });
      } else {
        setNotice({
          ok: true,
          text:
            (json.test ? "Test sent. " : json.group === "first" ? "Sent to 1st vendors. " : "Broadcast sent. ") +
            "Delivered to the network: " +
            json.sent +
            (json.failed > 0 ? ". Not sent: " + json.failed : "") +
            ". Provider: " +
            (json.provider || "-") +
            ".",
        });
        if (!json.test) setMessage("");
        await load();
      }
    } catch {
      setNotice({ ok: false, text: "Network problem. Check your connection and try again." });
    }
    setBusy("");
  }

  return (
    <div>
      <h2 className="mt-8 font-display text-xl text-indigo">Broadcast to vendors</h2>
      <p className="mt-1 text-sm text-ink/60">
        Sends an SMS to the phone number each vendor registered with. New vendors are included automatically.
        Blocked accounts are skipped. The cost comes from your own SMS provider balance, not from vendors.
      </p>

      {notice && (
        <div
          className={
            "mt-4 rounded-xl px-4 py-3 text-sm font-semibold " +
            (notice.ok ? "bg-green-100 text-green-900" : "bg-red-100 text-red-900")
          }
        >
          {notice.text}
        </div>
      )}

      <section className={card + " mt-4"}>
        <p className="text-sm font-bold">Send to</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            onClick={() => setGroup("all")}
            className={
              "rounded-xl border-2 px-3 py-3 text-left text-sm " +
              (!isFirst ? "border-gold bg-paper font-bold" : "border-line bg-white")
            }
          >
            All vendors
            <span className="block text-xs font-normal text-ink/60">{withNumber.toLocaleString()} numbers</span>
          </button>
          <button
            onClick={() => setGroup("first")}
            className={
              "rounded-xl border-2 px-3 py-3 text-left text-sm " +
              (isFirst ? "border-gold bg-paper font-bold" : "border-line bg-white")
            }
          >
            1st vendors only
            <span className="block text-xs font-normal text-ink/60">{firstWithNumber.toLocaleString()} numbers</span>
          </button>
        </div>
        {isFirst && (
          <p className="mt-2 text-xs text-ink/60">
            Only 1st-level vendors (team leaders). New 1st vendors join this group automatically. Sub-vendors, team
            managers and sellers are left out.
          </p>
        )}
      </section>

      <section className={card + " mt-4"}>
        {!loaded && <p className="text-sm text-ink/50">Loading...</p>}
        {loaded && loadError && <p className="text-sm text-red-700">{loadError}</p>}
        {loaded && !loadError && (
          <div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <p className="text-xs text-ink/50">{isFirst ? "1st vendor numbers ready" : "Vendor numbers ready"}</p>
                <p className="font-display text-2xl">{ready.toLocaleString()}</p>
              </div>
              <div>
                <p className="text-xs text-ink/50">Accounts with no valid number</p>
                <p className="font-display text-2xl">{(isFirst ? firstNoNumber : noNumber).toLocaleString()}</p>
              </div>
              <div>
                <p className="text-xs text-ink/50">Blocked (skipped)</p>
                <p className="font-display text-2xl">{blocked.toLocaleString()}</p>
              </div>
            </div>
            <p className="mt-2 text-xs text-ink/50">
              {isFirst
                ? firstTotal.toLocaleString() + " 1st vendors in total. Duplicate numbers are counted once."
                : accounts.toLocaleString() + " accounts in total. Duplicate numbers are counted once."}
            </p>
            <button
              className="mt-3 text-sm font-semibold text-indigo underline"
              onClick={() => setShowList((s) => !s)}
            >
              {showList
                ? "Hide the list"
                : isFirst
                  ? "Show all 1st vendors and their numbers"
                  : "Show newest vendors and their numbers"}
            </button>
            {showList && (
              <div className="mt-3 divide-y divide-line">
                {shownList.map((v, i) => (
                  <div key={v.vendorId + "-" + i} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{v.name || "No name"}</div>
                      <div className="text-xs text-ink/50">Vendor ID {v.vendorId || "-"}{v.blocked ? " · blocked" : ""}</div>
                    </div>
                    <div className={v.phone ? "text-sm" : "text-xs text-amber-800"}>
                      {v.phone || "No number"}
                    </div>
                  </div>
                ))}
                {shownList.length === 0 && <p className="py-2 text-sm text-ink/50">No accounts yet.</p>}
              </div>
            )}
            <button className="mt-3 text-xs font-semibold text-indigo underline" onClick={() => void load()}>
              Refresh numbers
            </button>
          </div>
        )}
      </section>

      <section className={card + " mt-4"}>
        <h3 className="font-display text-lg text-indigo">Write your message</h3>
        <textarea
          className={input + " mt-3 min-h-[120px]"}
          placeholder={isFirst ? "Type the message for your 1st vendors" : "Type the message for all vendors"}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
        />
        <p className="mt-1 text-xs text-ink/50">
          {message.length} characters, {parts} SMS part(s).{" "}
          {message.length > 0 && !viaMoolre
            ? "Longer than 160 characters, or with special symbols: Moolre cannot carry it, so it goes through the backup provider."
            : message.length > 0
              ? "Plain and short: it goes through Moolre."
              : ""}
        </p>

        {/\bmtn\b/i.test(message) && (
          <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
            This message says MTN. Networks often block such SMS without telling us. Remove the word before you send.
          </p>
        )}

        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <input
            className={input + " sm:col-span-2"}
            placeholder="Test number, e.g. 0551300186"
            inputMode="tel"
            value={testNumber}
            onChange={(e) => setTestNumber(e.target.value)}
          />
          <button className={button} onClick={() => void send(true)} disabled={busy !== ""}>
            {busy === "test" ? "Sending..." : "Send test"}
          </button>
        </div>

        <button
          className={button + " mt-3 w-full"}
          onClick={() => void send(false)}
          disabled={busy !== "" || ready === 0 || message.trim().length === 0}
        >
          {busy === "all"
            ? "Sending..."
            : isFirst
              ? "Send to " + ready.toLocaleString() + " 1st vendors"
              : "Send to all " + ready.toLocaleString() + " vendors"}
        </button>
      </section>

      <section className={card + " mt-4"}>
        <h3 className="font-display text-lg text-indigo">Recent broadcasts</h3>
        <div className="mt-3 divide-y divide-line">
          {recent.map((r) => (
            <div key={r.id} className="py-3 text-sm">
              <div className="line-clamp-2">{r.message.replace(/^\[1st vendors\] /, "")}</div>
              <div className="mt-1 text-xs text-ink/50">
                {new Date(r.created_at).toLocaleString()} &middot; {r.is_test ? "test" : r.message.indexOf("[1st vendors] ") === 0 ? "1st vendors" : "all vendors"} &middot;{" "}
                {r.sent_count} sent, {r.failed_count} not sent &middot; {r.provider || "-"}
              </div>
            </div>
          ))}
          {recent.length === 0 && <p className="py-3 text-sm text-ink/50">No broadcasts yet.</p>}
        </div>
      </section>
    </div>
  );
}

// END OF FILE
