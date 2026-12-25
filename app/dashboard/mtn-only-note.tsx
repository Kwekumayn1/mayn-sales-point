// Shown above every withdrawal form: payouts go to MTN MoMo numbers only for now
export default function MtnOnlyNote() {
  return (
    <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-3 text-sm font-semibold text-amber-900">
      Note: Withdrawals are paid to <b>MTN MoMo numbers only</b> for now. Requests to Telecel Cash, AirtelTigo Money or any
      other network will be rejected and the money returned to your wallet.
    </div>
  );
}

// END OF FILE
