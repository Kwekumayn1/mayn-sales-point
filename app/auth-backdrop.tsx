// Animated background shared by the login and sign-up pages: glowing theme
// blobs, a faint grid and rising cedi coins. Colours follow the chosen theme.

export const AUTH_CSS = `
.msp{position:relative;isolation:isolate;min-height:100vh;min-height:100svh;width:100%;overflow:hidden;background:var(--chrome-a);color:#fff}
.msp-bg{position:absolute;inset:0;z-index:-1;overflow:hidden}
.msp-blob{position:absolute;border-radius:50%;filter:blur(60px);opacity:.75;animation:msp-auth-float 14s ease-in-out infinite}
.msp-b1{width:420px;height:420px;background:rgb(var(--c-gold));top:-120px;left:-120px}
.msp-b2{width:360px;height:360px;background:rgb(var(--c-gold-dark));bottom:-120px;right:-100px;animation-delay:-5s}
.msp-b3{width:260px;height:260px;background:rgb(var(--c-gold-hi));top:40%;left:55%;opacity:.35;animation-delay:-9s}
.msp-grid{position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px);background-size:44px 44px;mask-image:radial-gradient(ellipse at center,#000 30%,transparent 75%);-webkit-mask-image:radial-gradient(ellipse at center,#000 30%,transparent 75%)}
.msp-coin{position:absolute;bottom:-40px;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;color:#3b0006;background:radial-gradient(circle at 30% 30%,#ffd27a,#f2a516 60%,#b8740a);box-shadow:0 0 18px rgba(255,190,60,.55);animation:msp-auth-coin linear infinite;opacity:0}
@keyframes msp-auth-float{0%,100%{transform:translate(0,0) scale(1)}33%{transform:translate(40px,30px) scale(1.1)}66%{transform:translate(-30px,20px) scale(.95)}}
@keyframes msp-auth-coin{0%{transform:translateY(0) rotate(0);opacity:0}10%{opacity:.95}85%{opacity:.8}100%{transform:translateY(-110vh) rotate(360deg);opacity:0}}
.msp-shine{background:linear-gradient(90deg,rgb(var(--c-gold-hi)),rgb(var(--c-label)),#fff,rgb(var(--c-gold-hi)));background-size:300% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:msp-auth-shine 5s linear infinite}
@keyframes msp-auth-shine{to{background-position:300% 0}}
.msp-line{animation:msp-auth-in .6s ease both}
@keyframes msp-auth-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
.msp-up{animation:msp-auth-in .8s ease both}
.msp-track{display:flex;gap:10px;width:max-content;animation:msp-auth-marquee 22s linear infinite}
@keyframes msp-auth-marquee{to{transform:translateX(-50%)}}
.msp-card{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);box-shadow:0 20px 60px rgba(0,0,0,.5)}
.msp-input{width:100%;background:rgba(0,0,0,.45);border:1px solid rgba(255,255,255,.18);color:#fff;border-radius:14px;padding:14px 16px;font-size:16px;outline:none;transition:border-color .2s,box-shadow .2s}
.msp-input:focus{border-color:rgb(var(--c-gold-hi))!important;box-shadow:0 0 0 3px rgb(var(--c-gold-hi) / .25)!important}
.msp-btn{position:relative;width:100%;border-radius:999px;padding:18px;font-size:19px;font-weight:900;letter-spacing:.06em;text-transform:uppercase;color:#fff;background:linear-gradient(135deg,rgb(var(--c-gold-hi)),rgb(var(--c-gold-dark)));box-shadow:0 10px 30px rgb(var(--c-gold) / .45);animation:msp-auth-pulse 2.2s ease-in-out infinite;overflow:hidden}
.msp-btn::after{content:"";position:absolute;top:0;left:-60%;width:40%;height:100%;background:linear-gradient(90deg,transparent,rgba(255,255,255,.45),transparent);transform:skewX(-20deg);animation:msp-auth-sweep 3s ease-in-out infinite}
.msp-btn:disabled{opacity:.7;animation:none}
@keyframes msp-auth-pulse{0%,100%{box-shadow:0 10px 30px rgb(var(--c-gold) / .45)}50%{box-shadow:0 10px 45px rgb(var(--c-gold) / .85)}}
@keyframes msp-auth-sweep{0%{left:-60%}60%,100%{left:130%}}
.msp-chip{border:1px solid rgb(var(--c-gold-hi) / .4);background:rgb(var(--c-gold) / .12);color:rgb(var(--c-label))}
.msp-kicker{color:rgb(var(--c-gold-hi))}
@media (prefers-reduced-motion:reduce){.msp *{animation:none!important}}
`;

const COINS = [
  { left: "6%", size: 26, dur: 11, delay: 0 },
  { left: "18%", size: 20, dur: 14, delay: 3 },
  { left: "32%", size: 30, dur: 12, delay: 6 },
  { left: "48%", size: 22, dur: 15, delay: 1.5 },
  { left: "63%", size: 28, dur: 13, delay: 4.5 },
  { left: "77%", size: 20, dur: 16, delay: 8 },
  { left: "90%", size: 26, dur: 12, delay: 2 },
];

export default function AuthBackdrop() {
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: AUTH_CSS }} />
      <div className="msp-bg" aria-hidden="true">
        <div className="msp-blob msp-b1" />
        <div className="msp-blob msp-b2" />
        <div className="msp-blob msp-b3" />
        <div className="msp-grid" />
        {COINS.map((c, i) => (
          <span
            key={i}
            className="msp-coin"
            style={{
              left: c.left,
              width: c.size,
              height: c.size,
              animationDuration: c.dur + "s",
              animationDelay: c.delay + "s",
            }}
          >
            {"\u20B5"}
          </span>
        ))}
      </div>
    </>
  );
}

// END OF FILE
