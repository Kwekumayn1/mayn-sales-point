"use client";

// Dame sound effects, made by the phone itself (no sound files to load).
// Sound can be switched off; the choice is remembered on this phone.

import { useEffect, useState } from "react";

export type SoundName = "select" | "move" | "capture" | "crown" | "error" | "start" | "win" | "lose" | "draw";

const KEY = "msp_dame_sound";
let ctx: AudioContext | null = null;
let muted: boolean | null = null;
const listeners = new Set<(m: boolean) => void>();

export function isMuted(): boolean {
  if (muted === null) {
    try {
      muted = window.localStorage.getItem(KEY) === "off";
    } catch {
      muted = false;
    }
  }
  return muted;
}

export function setMuted(m: boolean) {
  muted = m;
  try {
    window.localStorage.setItem(KEY, m ? "off" : "on");
  } catch {
    /* private mode: remember for this visit only */
  }
  listeners.forEach((f) => f(m));
}

// Phones only allow sound after a tap: call this inside a tap
export function unlockSound() {
  try {
    if (!ctx) {
      const AC: any = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
    }
    if (ctx && ctx.state === "suspended") void ctx.resume();
  } catch {
    ctx = null;
  }
}

function tone(at: number, freq: number, dur: number, vol: number, type: OscillatorType) {
  if (!ctx) return;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g);
  g.connect(ctx.destination);
  o.start(at);
  o.stop(at + dur + 0.02);
}

// A short wooden "clack", like a piece landing on the board
function clack(at: number, pitch: number, vol: number) {
  if (!ctx) return;
  const len = Math.floor(ctx.sampleRate * 0.05);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 4);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = pitch;
  f.Q.value = 3;
  const g = ctx.createGain();
  g.gain.value = vol;
  src.connect(f);
  f.connect(g);
  g.connect(ctx.destination);
  src.start(at);
  tone(at, pitch / 9, 0.07, vol * 0.5, "sine");
}

export function playSound(name: SoundName) {
  if (typeof window === "undefined" || isMuted()) return;
  unlockSound();
  if (!ctx) return;
  try {
    const t = ctx.currentTime + 0.01;
    if (name === "select") tone(t, 880, 0.05, 0.08, "sine");
    else if (name === "move") clack(t, 1700, 0.9);
    else if (name === "capture") {
      clack(t, 1500, 0.9);
      clack(t + 0.08, 2300, 0.8);
      tone(t + 0.08, 120, 0.12, 0.25, "triangle");
      try {
        if (navigator.vibrate) navigator.vibrate(35);
      } catch {
        /* not supported */
      }
    } else if (name === "crown") {
      clack(t, 1700, 0.7);
      [660, 880, 1320].forEach((f, i) => tone(t + 0.06 + i * 0.09, f, 0.22, 0.16, "triangle"));
    } else if (name === "error") tone(t, 150, 0.14, 0.12, "square");
    else if (name === "start") [523, 784].forEach((f, i) => tone(t + i * 0.12, f, 0.2, 0.15, "triangle"));
    else if (name === "win") {
      [523, 659, 784].forEach((f, i) => tone(t + i * 0.13, f, 0.2, 0.18, "triangle"));
      tone(t + 0.39, 1047, 0.6, 0.2, "triangle");
    } else if (name === "lose") [392, 330, 262].forEach((f, i) => tone(t + i * 0.2, f, 0.3, 0.12, "sawtooth"));
    else if (name === "draw") [523, 523].forEach((f, i) => tone(t + i * 0.2, f, 0.18, 0.14, "triangle"));
  } catch {
    /* sound is never allowed to break the game */
  }
}

// Small on/off button shown under the board
export function SoundToggle() {
  const [off, setOff] = useState(false);
  useEffect(() => {
    setOff(isMuted());
    const f = (m: boolean) => setOff(m);
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  }, []);
  return (
    <button
      type="button"
      onClick={() => {
        const next = !off;
        setMuted(next);
        if (!next) playSound("select");
      }}
      className="rounded-pill bg-white px-3 py-1.5 text-xs font-bold text-ink ring-1 ring-line"
    >
      {off ? "🔇 Sound off" : "🔊 Sound on"}
    </button>
  );
}

// END OF FILE
  
