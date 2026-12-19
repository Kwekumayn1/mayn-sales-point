"use client";

// Theme picker: six looks for the whole site, remembered on this phone.
// The choice is applied before the page draws (see app/layout.tsx).
import { useEffect, useState } from "react";

export const THEMES: { id: string; name: string; a: string; b: string }[] = [
  { id: "ruby", name: "Ruby chrome", a: "#1b1b22", b: "#E5172F" },
  { id: "silver", name: "Liquid silver", a: "#3b414c", b: "#1F6FEB" },
  { id: "gold", name: "Black gold", a: "#1d170a", b: "#D4AF37" },
  { id: "emerald", name: "Emerald", a: "#0b3b2c", b: "#10B981" },
  { id: "violet", name: "Royal violet", a: "#1e1538", b: "#8B5CF6" },
  { id: "ocean", name: "Ocean", a: "#0c2f45", b: "#22D3EE" },
];
const KEY = "msp-theme";

export function applyTheme(id: string) {
  const root = document.documentElement;
  root.classList.add("msp-theme-switch");
  root.setAttribute("data-theme", id);
  try {
    window.localStorage.setItem(KEY, id);
  } catch {
    // private mode: works until the page is closed
  }
  window.setTimeout(() => root.classList.remove("msp-theme-switch"), 600);
}

export default function ThemePicker(props: { compact?: boolean; dark?: boolean }) {
  const [current, setCurrent] = useState("ruby");

  useEffect(() => {
    setCurrent(document.documentElement.getAttribute("data-theme") || "ruby");
  }, []);

  function pick(id: string) {
    applyTheme(id);
    setCurrent(id);
  }

  return (
    <div>
      {!props.compact && (
        <p className={"mb-2 text-[11px] font-bold uppercase tracking-[0.16em] " + (props.dark ? "text-white/60" : "text-ink/50")}>
          Theme
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {THEMES.map((t) => {
          const on = current === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => pick(t.id)}
              aria-label={t.name + " theme"}
              title={t.name}
              className={
                "relative h-8 w-8 rounded-full transition-transform duration-300 " +
                (on ? "scale-110 ring-2 ring-offset-2 " + (props.dark ? "ring-white ring-offset-black/40" : "ring-ink") : "hover:scale-105")
              }
              style={{ backgroundImage: "linear-gradient(135deg, " + t.a + " 0%, " + t.a + " 48%, " + t.b + " 52%, " + t.b + " 100%)" }}
            >
              {on && <span className="absolute inset-0 flex items-center justify-center text-xs font-black text-white">{"\u2713"}</span>}
            </button>
          );
        })}
      </div>
      {!props.compact && (
        <p className={"mt-1.5 text-xs font-bold " + (props.dark ? "text-white/80" : "text-ink/70")}>
          {(THEMES.find((t) => t.id === current) || THEMES[0]).name}
        </p>
      )}
    </div>
  );
}

// END OF FILE
