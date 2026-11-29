"use client";

import { useState } from "react";

export default function CopyButton(props: { text: string; label?: string }) {
  const [done, setDone] = useState(false);

  async function copy() {
    const full = props.text.startsWith("/")
      ? window.location.origin + props.text
      : props.text;
    try {
      await navigator.clipboard.writeText(full);
      setDone(true);
      setTimeout(() => setDone(false), 1800);
    } catch {
      window.prompt("Copy this link:", full);
    }
  }

  return (
    <button
      onClick={copy}
      className="rounded-full bg-white/20 px-4 py-2 text-xs font-semibold text-white active:scale-95"
    >
      {done ? "Copied" : props.label || "Copy link"}
    </button>
  );
}

// END OF FILE
