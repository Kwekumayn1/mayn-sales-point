// Ad designs for the vendor Ad Maker. Each one paints a 1080x1920 picture
// (WhatsApp status size) on a canvas. Text is always drawn by the app,
// so codes and links are sharp and spelled correctly.

export const W = 1080;
export const H = 1920;

export type AdKind = "ussd" | "link";

export type AdContent = {
  kind: AdKind;
  vendorName: string;
  headline: string;
  subline: string;
  phone: string;
  ussdCode: string; // e.g. *426*240#
  vendorId: string;
  link: string; // shown without https://
};

export type Design = {
  id: string;
  name: string;
  bg: string; // main colour, also used for the picker swatch
  text: string; // main text colour
  accent: string; // highlight colour
  card: string; // colour of the panel holding the code or link
  cardText: string;
  paint: (c: CanvasRenderingContext2D) => void; // background art
};

const KENTE = ["#CE1126", "#FCD116", "#006B3F", "#111827"];

function kenteBand(c: CanvasRenderingContext2D, y: number, h: number) {
  const block = 60;
  for (let x = 0, i = 0; x < W; x += block, i++) {
    c.fillStyle = KENTE[i % KENTE.length];
    c.fillRect(x, y, block, h);
    c.fillStyle = "rgba(255,255,255,0.18)";
    c.fillRect(x, y + h / 2 - 4, block, 8);
  }
}

function circle(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = color;
  c.fill();
}

export const DESIGNS: Design[] = [
  {
    id: "kente",
    name: "Kente",
    bg: "#064E3B",
    text: "#FFFFFF",
    accent: "#FCD116",
    card: "#FCD116",
    cardText: "#064E3B",
    paint: (c) => {
      c.fillStyle = "#064E3B";
      c.fillRect(0, 0, W, H);
      circle(c, 980, 380, 260, "rgba(252,209,22,0.10)");
      circle(c, 90, 1500, 300, "rgba(255,255,255,0.06)");
      kenteBand(c, 0, 70);
      kenteBand(c, H - 70, 70);
    },
  },
  {
    id: "sunshine",
    name: "Sunshine",
    bg: "#FFCC00",
    text: "#111111",
    accent: "#111111",
    card: "#111111",
    cardText: "#FFCC00",
    paint: (c) => {
      c.fillStyle = "#FFCC00";
      c.fillRect(0, 0, W, H);
      c.fillStyle = "rgba(0,0,0,0.08)";
      c.beginPath();
      c.moveTo(0, 1250);
      c.lineTo(W, 950);
      c.lineTo(W, 1250);
      c.lineTo(0, 1550);
      c.closePath();
      c.fill();
      circle(c, 940, 240, 160, "rgba(255,255,255,0.35)");
    },
  },
  {
    id: "ruby",
    name: "Ruby",
    bg: "#D7141A",
    text: "#FFFFFF",
    accent: "#FFFFFF",
    card: "#FFFFFF",
    cardText: "#D7141A",
    paint: (c) => {
      c.fillStyle = "#D7141A";
      c.fillRect(0, 0, W, H);
      circle(c, 1000, 200, 320, "rgba(255,255,255,0.10)");
      circle(c, 60, 1800, 360, "rgba(0,0,0,0.12)");
      circle(c, 900, 1650, 120, "rgba(255,255,255,0.12)");
    },
  },
  {
    id: "ocean",
    name: "Ocean",
    bg: "#0B4DA2",
    text: "#FFFFFF",
    accent: "#7FD3FF",
    card: "#FFFFFF",
    cardText: "#0B4DA2",
    paint: (c) => {
      c.fillStyle = "#0B4DA2";
      c.fillRect(0, 0, W, H);
      c.strokeStyle = "rgba(127,211,255,0.22)";
      c.lineWidth = 12;
      for (let k = 0; k < 3; k++) {
        c.beginPath();
        const base = 1830 + k * 40;
        c.moveTo(0, base);
        for (let x = 0; x <= W; x += 40) c.lineTo(x, base + Math.sin(x / 120 + k) * 30);
        c.stroke();
      }
      circle(c, 120, 220, 180, "rgba(255,255,255,0.08)");
    },
  },
  {
    id: "midnight",
    name: "Midnight Gold",
    bg: "#111827",
    text: "#FFFFFF",
    accent: "#F5C542",
    card: "#F5C542",
    cardText: "#111827",
    paint: (c) => {
      c.fillStyle = "#111827";
      c.fillRect(0, 0, W, H);
      for (let k = 0; k < 40; k++) {
        const x = (k * 263) % W;
        const y = (k * 491) % H;
        circle(c, x, y, 3 + (k % 4), "rgba(245,197,66,0.35)");
      }
      circle(c, 900, 1700, 380, "rgba(245,197,66,0.08)");
    },
  },
  {
    id: "fresh",
    name: "Fresh",
    bg: "#F6F1E7",
    text: "#123B2A",
    accent: "#0E8A4F",
    card: "#0E8A4F",
    cardText: "#FFFFFF",
    paint: (c) => {
      c.fillStyle = "#F6F1E7";
      c.fillRect(0, 0, W, H);
      circle(c, 1020, 160, 300, "rgba(14,138,79,0.15)");
      circle(c, 40, 1760, 340, "rgba(206,17,38,0.10)");
      circle(c, 980, 1820, 160, "rgba(252,209,22,0.30)");
    },
  },
];

// Splits text into lines that fit the width
function wrap(c: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/).filter((w) => w.length > 0);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? line + " " + w : w;
    if (c.measureText(test).width <= maxW || !line) {
      line = test;
    } else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Links are broken after "/" or "." where possible, never mid-word unless needed
function wrapLink(c: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const parts: string[] = [];
  let cur = "";
  for (const ch of text) {
    cur += ch;
    if (ch === "/" || ch === ".") {
      parts.push(cur);
      cur = "";
    }
  }
  if (cur) parts.push(cur);
  const lines: string[] = [];
  let line = "";
  for (const part of parts) {
    if (c.measureText(line + part).width <= maxW) {
      line += part;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    // A single piece wider than the panel is split by characters
    for (const ch of part) {
      if (c.measureText(line + ch).width > maxW && line) {
        lines.push(line);
        line = ch;
      } else {
        line += ch;
      }
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Biggest font size (down to min) at which the text fits on one line
function fitSize(c: CanvasRenderingContext2D, text: string, weight: string, start: number, min: number, maxW: number) {
  let size = start;
  c.font = weight + " " + size + "px sans-serif";
  while (size > min && c.measureText(text).width > maxW) {
    size -= 4;
    c.font = weight + " " + size + "px sans-serif";
  }
  return size;
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

export function drawAd(c: CanvasRenderingContext2D, d: Design, a: AdContent) {
  c.save();
  c.clearRect(0, 0, W, H);
  d.paint(c);
  c.textAlign = "center";
  c.textBaseline = "alphabetic";
  const cx = W / 2;
  const maxW = W - 160;

  // Vendor name
  c.fillStyle = d.accent;
  fitSize(c, a.vendorName.toUpperCase(), "bold", 54, 34, maxW);
  c.fillText(a.vendorName.toUpperCase(), cx, 230);

  // Headline
  c.fillStyle = d.text;
  c.font = "bold 104px sans-serif";
  let lines = wrap(c, a.headline, maxW);
  if (lines.length > 3) {
    c.font = "bold 84px sans-serif";
    lines = wrap(c, a.headline, maxW).slice(0, 4);
  }
  const lh = lines.length > 3 ? 96 : 118;
  let y = 420;
  for (const l of lines) {
    c.fillText(l, cx, y);
    y += lh;
  }

  // Panel with the code or the link
  const top = Math.max(y + 40, 820);
  const panelH = 560;
  c.fillStyle = d.card;
  roundRect(c, 70, top, W - 140, panelH, 48);
  c.fill();
  c.fillStyle = d.cardText;

  if (a.kind === "ussd") {
    c.font = "bold 48px sans-serif";
    c.fillText("DIAL", cx, top + 100);
    fitSize(c, a.ussdCode, "bold", 150, 80, W - 220);
    c.fillText(a.ussdCode, cx, top + 250);
    c.font = "bold 48px sans-serif";
    c.fillText("THEN ENTER", cx, top + 360);
    fitSize(c, a.vendorId || "-", "bold", 150, 80, W - 220);
    c.fillText(a.vendorId || "-", cx, top + 500);
  } else {
    c.font = "bold 52px sans-serif";
    c.fillText("SHOP ONLINE NOW", cx, top + 110);
    c.font = "bold 62px sans-serif";
    const linkLines = wrapLink(c, a.link || "-", W - 240).slice(0, 4);
    let ly = top + 120 + (panelH - 120 - linkLines.length * 78) / 2 + 50;
    for (const l of linkLines) {
      c.fillText(l, cx, ly);
      ly += 78;
    }
  }

  // Offer line
  let by = top + panelH + 130;
  if (a.subline.trim()) {
    c.fillStyle = d.text;
    c.font = "600 58px sans-serif";
    for (const l of wrap(c, a.subline, maxW).slice(0, 2)) {
      c.fillText(l, cx, by);
      by += 72;
    }
  }

  // Contact
  if (a.phone.trim()) {
    c.fillStyle = d.accent;
    fitSize(c, "WhatsApp / Call " + a.phone, "bold", 60, 36, maxW);
    c.fillText("WhatsApp / Call " + a.phone, cx, Math.max(by + 40, H - 230));
  }

  // Footer
  c.fillStyle = d.text;
  c.globalAlpha = 0.7;
  c.font = "500 36px sans-serif";
  c.fillText("Powered by Mayn Sales Point", cx, H - 120);
  c.restore();
}

// END OF FILE
