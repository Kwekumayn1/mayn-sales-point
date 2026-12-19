"use client";

// A number that counts up calmly to its value (once, when it appears or changes).
// Phones set to reduce motion just see the final number.
import { useEffect, useRef, useState } from "react";

export default function CountUp(props: { value: number; decimals?: number; prefix?: string; ms?: number }) {
  const decimals = props.decimals ?? 0;
  const target = Number(props.value) || 0;
  const [shown, setShown] = useState(0);
  const from = useRef(0);

  useEffect(() => {
    let reduce = false;
    try {
      reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      reduce = false;
    }
    if (reduce || target === from.current) {
      setShown(target);
      from.current = target;
      return;
    }
    const start = performance.now();
    const begin = from.current;
    const ms = props.ms ?? 1100;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(begin + (target - begin) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
      else from.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  const text =
    decimals > 0
      ? shown.toLocaleString("en-GB", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
      : Math.round(shown).toLocaleString("en-GB");
  return (
    <span className="tabular-nums">
      {props.prefix || ""}
      {text}
    </span>
  );
}

// END OF FILE
