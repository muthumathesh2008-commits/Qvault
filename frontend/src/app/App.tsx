import { useState, useRef, useCallback, useEffect } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Eye, EyeOff, Lock, Upload, FileText, X, ChevronRight,
  MessageSquare, Settings, Clock, Plus, Send, Cpu, CheckCircle,
  Trash2, Search, ArrowLeft, Check, WifiOff, Zap, Shield,
  User, RotateCcw, Monitor, Radio, Activity, HardDrive,
  Fingerprint, AlertTriangle, Sparkles, Wifi, WifiOff as WifiOffIcon,
} from "lucide-react";
import { qvaultClient, WS_URL } from "@/lib/qvaultClient";

// ─── Types ────────────────────────────────────────────────────────────────────

type Screen =
  | "splash" | "login" | "register" | "recovery-setup"
  | "vault-created" | "forgot-password" | "reset-password"
  | "reset-success" | "connection" | "dashboard" | "chat"
  | "history" | "settings";

interface UploadedFile { id: string; name: string; size: number; type: string; uploadedAt: Date; }
interface Message { id: string; role: "user" | "ai"; content: string; timestamp: Date; }

// ─── Utils ────────────────────────────────────────────────────────────────────

const fmtBytes = (b: number) => b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`;
const fmtTime = (d: Date) => d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

// ─── Motion variants ──────────────────────────────────────────────────────────

const pageUp = {
  initial: { opacity: 0, y: 28 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.42, ease: [0.22, 1, 0.36, 1] } },
  exit: { opacity: 0, y: -16, transition: { duration: 0.22 } },
};

const pageFade = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: 0.38 } },
  exit: { opacity: 0, transition: { duration: 0.2 } },
};

// ─── Hex Grid Background ──────────────────────────────────────────────────────

function HexGrid() {
  return (
    <svg className="absolute inset-0 w-full h-full opacity-[0.04] pointer-events-none" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <pattern id="hex" x="0" y="0" width="56" height="48" patternUnits="userSpaceOnUse">
          <polygon points="28,2 50,14 50,38 28,50 6,38 6,14" fill="none" stroke="#60a5fa" strokeWidth="1" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#hex)" />
    </svg>
  );
}

// ─── Neon Glow Layer ──────────────────────────────────────────────────────────

function NeonGlow({ color = "blue" }: { color?: "blue" | "purple" | "cyan" | "green" }) {
  const palettes = {
    blue: ["bg-blue-600/20", "bg-indigo-700/12"],
    purple: ["bg-purple-600/20", "bg-violet-800/12"],
    cyan: ["bg-cyan-500/20", "bg-blue-700/12"],
    green: ["bg-emerald-500/15", "bg-teal-700/10"],
  };
  const [a, b] = palettes[color];
  return (
    <>
      <div className={`absolute -top-20 left-1/2 -translate-x-1/2 w-80 h-80 rounded-full ${a} blur-3xl pointer-events-none`} />
      <div className={`absolute bottom-10 right-0 w-56 h-56 rounded-full ${b} blur-3xl pointer-events-none`} />
      <div className={`absolute bottom-0 left-0 w-40 h-40 rounded-full ${a} blur-2xl pointer-events-none opacity-50`} />
    </>
  );
}

// ─── Scan Line ────────────────────────────────────────────────────────────────

function ScanLine() {
  return (
    <motion.div
      className="absolute left-0 right-0 h-px bg-gradient-to-r from-transparent via-cyan-400/60 to-transparent pointer-events-none z-10"
      initial={{ top: "0%" }}
      animate={{ top: "100%" }}
      transition={{ duration: 4, repeat: Infinity, ease: "linear", repeatDelay: 1 }}
    />
  );
}

// ─── Glass Card ──────────────────────────────────────────────────────────────

function Glass({
  children, className = "", glow = false,
}: { children: React.ReactNode; className?: string; glow?: boolean }) {
  return (
    <div className={`rounded-2xl border border-white/8 bg-white/4 backdrop-blur-xl shadow-2xl shadow-black/40 ${glow ? "ring-1 ring-blue-500/20" : ""} ${className}`}>
      {children}
    </div>
  );
}

// ─── Logo Mark ───────────────────────────────────────────────────────────────

function Logo({ size = "md" }: { size?: "sm" | "md" | "lg" | "xl" }) {
  const s = { sm: "w-10 h-10", md: "w-14 h-14", lg: "w-18 h-18", xl: "w-24 h-24" }[size];
  const i = { sm: "w-5 h-5", md: "w-6 h-6", lg: "w-8 h-8", xl: "w-11 h-11" }[size];
  return (
    <div className={`${s} rounded-[22%] bg-gradient-to-br from-cyan-400 via-blue-500 to-indigo-700 flex items-center justify-center shadow-2xl shadow-blue-900/60 flex-shrink-0 relative overflow-hidden`}
      style={{ width: size === "lg" ? 72 : size === "xl" ? 96 : undefined, height: size === "lg" ? 72 : size === "xl" ? 96 : undefined }}>
      <div className="absolute inset-0 bg-gradient-to-t from-black/20 to-transparent" />
      <Lock className={`${i} text-white relative z-10`} strokeWidth={1.6} />
    </div>
  );
}

// ─── Input (dark) ─────────────────────────────────────────────────────────────

function Field({
  label, type = "text", placeholder, value, onChange, right, error,
}: {
  label?: string; type?: string; placeholder?: string; value: string;
  onChange: (v: string) => void; right?: React.ReactNode; error?: string;
}) {
  return (
    <div>
      {label && <label className="block text-[11px] font-semibold text-slate-400 mb-1.5 tracking-widest uppercase">{label}</label>}
      <div className="relative">
        <input
          type={type} placeholder={placeholder} value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-3.5 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-cyan-500/60 focus:ring-1 focus:ring-cyan-500/25 transition-all font-light pr-12"
          style={{ fontFamily: "'Inter', sans-serif" }}
        />
        {right && <div className="absolute right-3.5 top-1/2 -translate-y-1/2">{right}</div>}
      </div>
      {error && <p className="text-red-400 text-xs mt-1.5">{error}</p>}
    </div>
  );
}

// ─── Primary CTA ─────────────────────────────────────────────────────────────

function Btn({ children, onClick, type = "button", disabled = false, variant = "primary", icon }: {
  children: React.ReactNode; onClick?: () => void; type?: "button" | "submit";
  disabled?: boolean; variant?: "primary" | "ghost" | "outline"; icon?: React.ReactNode;
}) {
  const styles = {
    primary: "bg-gradient-to-r from-cyan-500 via-blue-600 to-indigo-600 text-white shadow-lg shadow-blue-900/50 hover:opacity-90",
    ghost: "bg-white/5 border border-white/10 text-white/60 hover:bg-white/8 hover:text-white/80",
    outline: "border border-cyan-500/40 text-cyan-400 hover:bg-cyan-500/8",
  }[variant];
  return (
    <motion.button type={type} onClick={onClick} disabled={disabled} whileTap={{ scale: 0.97 }}
      className={`w-full py-3.5 rounded-xl font-semibold text-sm transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 ${styles}`}>
      {icon}{children}
    </motion.button>
  );
}

// ─── Progress Steps ───────────────────────────────────────────────────────────

function Steps({ current }: { current: number }) {
  const labels = ["Account", "Recovery", "Done"];
  return (
    <div className="flex items-center gap-1.5">
      {labels.map((l, i) => (
        <div key={i} className="flex-1 flex flex-col items-center gap-1">
          <div className={`w-full h-0.5 rounded-full transition-colors duration-500 ${i <= current ? "bg-cyan-500" : "bg-white/10"}`} />
          <span className={`text-[10px] font-medium tracking-wide transition-colors ${i <= current ? "text-cyan-400" : "text-slate-600"}`}>{l}</span>
        </div>
      ))}
    </div>
  );
}

// ─── SCREEN: Splash ───────────────────────────────────────────────────────────

function SplashScreen({ onDone }: { onDone: (existing: boolean) => void }) {
  const [phase, setPhase] = useState<"boot" | "ready">("boot");

  useEffect(() => { const t = setTimeout(() => setPhase("ready"), 2200); return () => clearTimeout(t); }, []);

  return (
    <motion.div {...pageFade} className="flex flex-col h-full bg-[#060a14] text-white relative overflow-hidden items-center justify-center">
      <HexGrid />
      <NeonGlow color="cyan" />
      <ScanLine />

      {/* Orbit rings */}
      {[120, 170, 220].map((r, i) => (
        <motion.div key={i} className="absolute rounded-full border border-cyan-500/8"
          style={{ width: r * 2, height: r * 2 }}
          animate={{ rotate: i % 2 === 0 ? 360 : -360 }}
          transition={{ duration: 18 + i * 6, repeat: Infinity, ease: "linear" }} />
      ))}

      <div className="relative z-10 flex flex-col items-center gap-6 px-8 text-center">
        <motion.div initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}>
          {/* Pulse ring behind logo */}
          <div className="relative flex items-center justify-center">
            <motion.div className="absolute w-28 h-28 rounded-full bg-cyan-500/10"
              animate={{ scale: [1, 1.3, 1], opacity: [0.4, 0, 0.4] }}
              transition={{ duration: 2.5, repeat: Infinity }} />
            <Logo size="xl" />
          </div>
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }}>
          <h1 className="text-3xl font-bold tracking-tight" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>
            QVault <span className="text-cyan-400">AI</span>
          </h1>
          <p className="text-slate-500 text-[11px] mt-1.5 tracking-[0.22em] uppercase">Private AI · Local Intelligence</p>
        </motion.div>

        <AnimatePresence mode="wait">
          {phase === "boot" ? (
            <motion.div key="boot" {...pageFade} className="flex flex-col items-center gap-3">
              <div className="flex gap-1.5">
                {[0, 1, 2, 3].map((i) => (
                  <motion.span key={i} className="w-1.5 h-1.5 rounded-full bg-cyan-400"
                    animate={{ opacity: [0.2, 1, 0.2] }}
                    transition={{ duration: 1, delay: i * 0.2, repeat: Infinity }} />
                ))}
              </div>
              <p className="text-xs text-slate-500 font-mono">Initializing local vault engine…</p>
            </motion.div>
          ) : (
            <motion.div key="ready" {...pageUp} className="flex flex-col gap-3 w-full">
              <Btn onClick={() => onDone(true)} icon={<Lock className="w-4 h-4" />}>Unlock Vault</Btn>
              <Btn onClick={() => onDone(false)} variant="ghost">Create New Vault</Btn>
              <div className="flex items-center justify-center gap-4 mt-1">
                {[
                  { icon: WifiOff, label: "100% Offline" },
                  { icon: Shield, label: "Local-First" },
                  { icon: HardDrive, label: "On-Device" },
                ].map(({ icon: Icon, label }) => (
                  <div key={label} className="flex items-center gap-1 text-slate-500">
                    <Icon className="w-3 h-3 text-cyan-600" />
                    <span className="text-[10px] font-medium">{label}</span>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

// ─── SCREEN: Login ────────────────────────────────────────────────────────────

function LoginScreen({ onUnlock, onForgot, onRegister }: { onUnlock: () => void; onForgot: () => void; onRegister: () => void }) {
  const [pw, setPw] = useState("");
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [shake, setShake] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pw) { setErr("Enter your vault password."); setShake(true); setTimeout(() => setShake(false), 500); return; }
    onUnlock();
  };

  return (
    <motion.div {...pageFade} className="flex flex-col h-full bg-[#060a14] text-white relative overflow-hidden">
      <HexGrid />
      <NeonGlow color="blue" />

      <div className="flex-1 flex flex-col items-center justify-center px-6 relative z-10 gap-8">
        {/* Header */}
        <motion.div initial={{ opacity: 0, y: -18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}
          className="flex flex-col items-center gap-3">
          <Logo size="lg" />
          <div className="text-center">
            <h1 className="text-2xl font-bold" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>
              Unlock <span className="text-cyan-400">QVault</span>
            </h1>
            <p className="text-slate-500 text-xs mt-1.5 max-w-[220px] leading-relaxed">
              Enter your vault password to access your private AI workspace.
            </p>
          </div>
        </motion.div>

        {/* Form card */}
        <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15, duration: 0.5 }} className="w-full">
          <Glass glow className="p-6">
            {/* Fingerprint icon */}
            <div className="flex justify-center mb-5">
              <div className="w-12 h-12 rounded-2xl bg-cyan-500/10 border border-cyan-500/20 flex items-center justify-center">
                <Fingerprint className="w-6 h-6 text-cyan-400" strokeWidth={1.5} />
              </div>
            </div>

            <motion.form onSubmit={submit}
              animate={shake ? { x: [0, -9, 9, -6, 6, -3, 3, 0] } : {}}
              transition={{ duration: 0.45 }}
              className="flex flex-col gap-4">
              <Field
                label="Vault Password"
                type={show ? "text" : "password"}
                placeholder="••••••••••••"
                value={pw}
                onChange={(v) => { setPw(v); setErr(""); }}
                error={err}
                right={
                  <button type="button" onClick={() => setShow((s) => !s)} className="text-slate-500 hover:text-white transition-colors">
                    {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                }
              />
              <Btn type="submit" icon={<Lock className="w-4 h-4" />}>Unlock Vault</Btn>
            </motion.form>

            <div className="mt-4 flex items-center justify-center">
              <button onClick={onForgot} className="text-sm text-cyan-400/80 hover:text-cyan-300 transition-colors">
                Forgot Password?
              </button>
            </div>
          </Glass>
        </motion.div>

        {/* Footer */}
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.45 }}
          className="flex flex-col items-center gap-3">
          <div className="flex items-center gap-2 text-slate-600">
            <div className="h-px flex-1 w-16 bg-white/5" />
            <span className="text-[10px] tracking-widest uppercase">Secure Local Vault</span>
            <div className="h-px flex-1 w-16 bg-white/5" />
          </div>
          <button onClick={onRegister} className="text-xs text-slate-600 hover:text-slate-400 transition-colors">
            New here? <span className="text-cyan-500 underline-offset-2 underline">Create a vault</span>
          </button>
        </motion.div>
      </div>
    </motion.div>
  );
}

// ─── SCREEN: Register ─────────────────────────────────────────────────────────

function RegisterScreen({ onNext, onBack }: { onNext: () => void; onBack: () => void }) {
  const [f, setF] = useState({ name: "", contact: "", pw: "", confirm: "" });
  const [show, setShow] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  return (
    <motion.div {...pageUp} className="flex flex-col h-full bg-[#060a14] text-white overflow-y-auto relative">
      <HexGrid />
      <NeonGlow color="purple" />
      <div className="relative z-10 px-5 pt-6 pb-10 flex flex-col gap-5">
        <button onClick={onBack} className="flex items-center gap-1.5 text-slate-500 hover:text-cyan-400 text-sm transition-colors">
          <ArrowLeft className="w-4 h-4" /> Back
        </button>

        <div className="flex flex-col items-center gap-3 py-2 text-center">
          <div className="relative">
            <Logo size="md" />
            <span className="absolute -bottom-1 -right-1 w-5 h-5 bg-cyan-500 rounded-full flex items-center justify-center">
              <Plus className="w-3 h-3 text-white" strokeWidth={2.5} />
            </span>
          </div>
          <div>
            <h1 className="text-xl font-bold" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>Create Your Secure QVault</h1>
            <p className="text-[11px] text-slate-500 mt-1 max-w-[250px] leading-relaxed">
              Your information remains on your device. QVault never sends personal data to external servers.
            </p>
          </div>
        </div>

        <Steps current={0} />

        <Glass className="p-5 flex flex-col gap-4">
          <Field label="Full Name" placeholder="John Doe" value={f.name} onChange={set("name")}
            right={<User className="w-4 h-4 text-slate-600" />} />
          <Field label="Email or Mobile Number" placeholder="john@example.com" value={f.contact} onChange={set("contact")} />
          <Field label="Create Vault Password" type={show ? "text" : "password"} placeholder="Min 8 characters"
            value={f.pw} onChange={set("pw")}
            right={<button type="button" onClick={() => setShow((v) => !v)} className="text-slate-500 hover:text-white">{show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>} />
          <Field label="Confirm Vault Password" type="password" placeholder="Re-enter password" value={f.confirm} onChange={set("confirm")} />
        </Glass>

        <Btn onClick={onNext}>Continue to Security Questions →</Btn>

        <p className="text-center text-[10px] text-slate-600">
          All data is encrypted and stored only on this device
        </p>
      </div>
    </motion.div>
  );
}

// ─── SCREEN: Recovery Setup ───────────────────────────────────────────────────

const QS = [
  "Who is your favorite hero?",
  "What is your favorite color?",
  "What is your dream destination?",
  "Who was your favorite teacher?",
  "What is your favorite movie?",
];

function RecoverySetupScreen({ onNext, onBack }: { onNext: () => void; onBack: () => void }) {
  const [ans, setAns] = useState<Record<string, string>>({});
  const done = Object.values(ans).filter((v) => v.trim()).length;

  return (
    <motion.div {...pageUp} className="flex flex-col h-full bg-[#060a14] text-white overflow-y-auto relative">
      <HexGrid />
      <NeonGlow color="cyan" />
      <div className="relative z-10 px-5 pt-6 pb-10 flex flex-col gap-5">
        <button onClick={onBack} className="flex items-center gap-1.5 text-slate-500 hover:text-cyan-400 text-sm transition-colors">
          <ArrowLeft className="w-4 h-4" /> Back
        </button>

        <div className="text-center">
          <h1 className="text-xl font-bold" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>Security Questions</h1>
          <p className="text-[11px] text-slate-500 mt-1">Answer at least 3 to enable local password recovery</p>
        </div>

        <Steps current={1} />

        {/* Progress bar */}
        <Glass className="p-3">
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="text-slate-500">Questions answered</span>
            <span className={`font-semibold ${done >= 3 ? "text-cyan-400" : "text-slate-400"}`}>{done} / 5</span>
          </div>
          <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
            <motion.div className="h-full bg-gradient-to-r from-cyan-500 to-blue-500 rounded-full"
              animate={{ width: `${(done / 5) * 100}%` }} transition={{ duration: 0.4 }} />
          </div>
          {done >= 3 && (
            <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-[10px] text-cyan-400 mt-1.5 text-center">
              ✓ Minimum requirement met
            </motion.p>
          )}
        </Glass>

        <div className="flex flex-col gap-3">
          {QS.map((q, i) => (
            <Glass key={i} className={`p-4 transition-all ${ans[q]?.trim() ? "border-cyan-500/25" : ""}`}>
              <label className="block text-[10px] font-semibold text-slate-500 mb-2 tracking-widest uppercase">
                {`Question ${i + 1}`}
              </label>
              <p className="text-xs text-slate-300 mb-2.5">{q}</p>
              <div className="relative">
                <input type="text" placeholder="Your answer" value={ans[q] || ""}
                  onChange={(e) => setAns((a) => ({ ...a, [q]: e.target.value }))}
                  className="w-full bg-white/4 border border-white/8 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-cyan-500/50 transition-all pr-8 font-light"
                />
                {ans[q]?.trim() && (
                  <Check className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-cyan-400" />
                )}
              </div>
            </Glass>
          ))}
        </div>

        <Btn onClick={onNext} disabled={done < 3} icon={<Shield className="w-4 h-4" />}>Create Vault</Btn>
      </div>
    </motion.div>
  );
}

// ─── SCREEN: Vault Created ────────────────────────────────────────────────────

function VaultCreatedScreen({ onContinue }: { onContinue: () => void }) {
  return (
    <motion.div {...pageFade} className="flex flex-col items-center justify-center h-full bg-[#060a14] text-white px-8 text-center gap-6 relative overflow-hidden">
      <HexGrid />
      <NeonGlow color="green" />

      <motion.div initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }} className="relative">
        <motion.div className="absolute inset-0 rounded-full border-2 border-emerald-400/40"
          animate={{ scale: [1, 1.6], opacity: [0.5, 0] }}
          transition={{ duration: 1.5, repeat: Infinity, ease: "easeOut" }} />
        <div className="w-24 h-24 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
          <CheckCircle className="w-12 h-12 text-emerald-400" />
        </div>
      </motion.div>

      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
        <h1 className="text-2xl font-bold" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>
          Vault <span className="text-emerald-400">Created!</span>
        </h1>
        <p className="text-slate-500 text-sm mt-2 max-w-[240px] leading-relaxed">
          Your secure local vault is ready. No data was sent to any server.
        </p>
      </motion.div>

      <div className="flex flex-col gap-2.5 w-full max-w-[260px]">
        {[
          { icon: Lock, text: "Password encrypted on-device" },
          { icon: Shield, text: "Recovery questions stored locally" },
          { icon: WifiOff, text: "Zero network requests made" },
        ].map(({ icon: Icon, text }, i) => (
          <motion.div key={i} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.4 + i * 0.1 }}
            className="flex items-center gap-2.5">
            <div className="w-6 h-6 rounded-lg bg-emerald-500/15 border border-emerald-500/20 flex items-center justify-center flex-shrink-0">
              <Icon className="w-3 h-3 text-emerald-400" />
            </div>
            <span className="text-xs text-slate-400">{text}</span>
          </motion.div>
        ))}
      </div>

      <Steps current={2} />

      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.7 }} className="w-full max-w-[260px]">
        <Btn onClick={onContinue} icon={<Lock className="w-4 h-4" />}>Go to Unlock Screen</Btn>
      </motion.div>
    </motion.div>
  );
}

// ─── SCREEN: Forgot Password ──────────────────────────────────────────────────

function ForgotPasswordScreen({ onBack, onVerified }: { onBack: () => void; onVerified: () => void }) {
  const [ans, setAns] = useState<Record<string, string>>({});
  const questions = QS.slice(0, 3);

  return (
    <motion.div {...pageUp} className="flex flex-col h-full bg-[#060a14] text-white overflow-y-auto relative">
      <HexGrid />
      <NeonGlow color="purple" />
      <div className="relative z-10 px-5 pt-6 pb-10 flex flex-col gap-5">
        <button onClick={onBack} className="flex items-center gap-1.5 text-slate-500 hover:text-cyan-400 text-sm transition-colors">
          <ArrowLeft className="w-4 h-4" /> Back to Login
        </button>

        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-14 h-14 rounded-2xl bg-amber-500/12 border border-amber-500/25 flex items-center justify-center">
            <RotateCcw className="w-7 h-7 text-amber-400" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-xl font-bold" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>Identity Verification</h1>
            <p className="text-[11px] text-slate-500 mt-1 max-w-[240px] leading-relaxed">
              Answer your security questions to regain access. Verification happens entirely on your device.
            </p>
          </div>
        </div>

        <Glass className="p-3 flex flex-col gap-1.5">
          {[
            { icon: WifiOff, text: "No network required" },
            { icon: Shield, text: "Local verification only" },
            { icon: AlertTriangle, text: "No OTP or email codes" },
          ].map(({ icon: Icon, text }, i) => (
            <div key={i} className="flex items-center gap-2 text-[11px] text-slate-500">
              <Icon className="w-3.5 h-3.5 text-cyan-500/70" />
              {text}
            </div>
          ))}
        </Glass>

        <div className="flex flex-col gap-3">
          {questions.map((q, i) => (
            <div key={i}>
              <label className="block text-[10px] font-semibold text-slate-500 mb-1.5 tracking-widest uppercase">
                {`Recovery ${i + 1}`}
              </label>
              <p className="text-xs text-slate-400 mb-2">{q}</p>
              <Field placeholder="Your answer" value={ans[q] || ""} onChange={(v) => setAns((a) => ({ ...a, [q]: v }))} />
            </div>
          ))}
        </div>

        <Btn onClick={onVerified} icon={<Fingerprint className="w-4 h-4" />}>Verify Identity</Btn>
      </div>
    </motion.div>
  );
}

// ─── SCREEN: Reset Password ───────────────────────────────────────────────────

function ResetPasswordScreen({ onReset }: { onReset: () => void }) {
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);

  const checks: Record<string, boolean> = {
    "8+ characters": pw.length >= 8,
    "Uppercase": /[A-Z]/.test(pw),
    "Lowercase": /[a-z]/.test(pw),
    "Number": /[0-9]/.test(pw),
    "Special char": /[^A-Za-z0-9]/.test(pw),
  };
  const strength = Object.values(checks).filter(Boolean).length;
  const [sLabel, sColor] = [
    ["", "bg-slate-600"],
    ["Weak", "bg-red-500"],
    ["Fair", "bg-orange-400"],
    ["Good", "bg-yellow-400"],
    ["Strong", "bg-blue-400"],
    ["Excellent", "bg-emerald-500"],
  ][strength];

  return (
    <motion.div {...pageUp} className="flex flex-col h-full bg-[#060a14] text-white overflow-y-auto relative">
      <HexGrid />
      <NeonGlow color="blue" />
      <div className="relative z-10 px-5 pt-6 pb-10 flex flex-col gap-5">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="w-14 h-14 rounded-2xl bg-blue-500/12 border border-blue-500/25 flex items-center justify-center">
            <Lock className="w-7 h-7 text-blue-400" strokeWidth={1.5} />
          </div>
          <div>
            <h1 className="text-xl font-bold" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>Reset Password</h1>
            <p className="text-[11px] text-slate-500 mt-1">Create a strong new vault password</p>
          </div>
        </div>

        <Glass className="p-5 flex flex-col gap-4">
          <Field label="New Password" type={show ? "text" : "password"} placeholder="Enter new password"
            value={pw} onChange={setPw}
            right={<button type="button" onClick={() => setShow((v) => !v)} className="text-slate-500 hover:text-white">{show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>} />

          {pw && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-2">
              {/* Strength bar */}
              <div className="flex gap-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <div key={n} className={`h-1.5 flex-1 rounded-full transition-all duration-300 ${n <= strength ? sColor : "bg-white/8"}`} />
                ))}
              </div>
              <div className="flex justify-between">
                <span className="text-[10px] text-slate-500">Strength</span>
                <span className={`text-[10px] font-semibold ${strength >= 4 ? "text-emerald-400" : strength >= 3 ? "text-yellow-400" : "text-red-400"}`}>{sLabel}</span>
              </div>
              {/* Requirement chips */}
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(checks).map(([label, ok]) => (
                  <span key={label} className={`flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full border transition-all ${ok ? "border-emerald-500/40 text-emerald-400 bg-emerald-500/8" : "border-white/8 text-slate-600 bg-transparent"}`}>
                    <Check className={`w-2.5 h-2.5 ${ok ? "text-emerald-400" : "text-slate-700"}`} />
                    {label}
                  </span>
                ))}
              </div>
            </motion.div>
          )}

          <Field label="Confirm Password" type="password" placeholder="Re-enter new password" value={confirm} onChange={setConfirm} />
        </Glass>

        <Btn onClick={onReset} icon={<Check className="w-4 h-4" />}>Reset Password</Btn>
      </div>
    </motion.div>
  );
}

// ─── SCREEN: Reset Success ────────────────────────────────────────────────────

function ResetSuccessScreen({ onContinue }: { onContinue: () => void }) {
  return (
    <motion.div {...pageFade} className="flex flex-col items-center justify-center h-full bg-[#060a14] text-white px-8 text-center gap-6 relative overflow-hidden">
      <HexGrid />
      <NeonGlow color="green" />
      <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="w-20 h-20 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
        <CheckCircle className="w-10 h-10 text-emerald-400" />
      </motion.div>
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
        <h1 className="text-xl font-bold" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>
          Password <span className="text-emerald-400">Updated</span>
        </h1>
        <p className="text-slate-500 text-sm mt-1.5">Vault password updated successfully.</p>
      </motion.div>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }} className="w-full max-w-[260px]">
        <Btn onClick={onContinue}>Back to Unlock Screen</Btn>
      </motion.div>
    </motion.div>
  );
}

// ─── SCREEN: Desktop Connection ───────────────────────────────────────────────

function ConnectionScreen({ onConnect }: { onConnect: () => void }) {
  const [scanning, setScanning] = useState(false);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");

  const handleConnect = async () => {
    setScanning(true);
    setError("");
    try {
      await qvaultClient.connect();
      setScanning(false);
      setConnected(true);
      setTimeout(() => onConnect(), 1200);
    } catch (err: any) {
      setScanning(false);
      setError(err.message || "Could not reach desktop daemon.");
    }
  };

  return (
    <motion.div {...pageFade} className="flex flex-col h-full bg-[#060a14] text-white relative overflow-hidden">
      <HexGrid />
      <NeonGlow color="cyan" />
      {scanning && <ScanLine />}

      <div className="flex-1 flex flex-col items-center justify-center px-6 gap-7 relative z-10">
        <motion.div initial={{ opacity: 0, y: -16 }} animate={{ opacity: 1, y: 0 }} className="text-center">
          <h1 className="text-2xl font-bold" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>
            Desktop <span className="text-cyan-400">Connection</span>
          </h1>
          <p className="text-slate-500 text-xs mt-1.5 max-w-[220px]">
            Connect to your local QVAC desktop node to enable document intelligence.
          </p>
        </motion.div>

        {/* Connection card */}
        <Glass glow className="w-full p-5 flex flex-col gap-4">
          {/* Desktop device */}
          <div className="flex items-center gap-3 p-3 bg-white/3 rounded-xl border border-white/6">
            <div className="w-10 h-10 rounded-xl bg-slate-800 border border-white/8 flex items-center justify-center flex-shrink-0">
              <Monitor className="w-5 h-5 text-slate-400" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">QVault Desktop Node</p>
              <p className="text-[11px] text-slate-500 font-mono">192.168.1.x · Local Network</p>
            </div>
            <div className={`w-2 h-2 rounded-full flex-shrink-0 ${connected ? "bg-emerald-400" : "bg-slate-600"}`} />
          </div>

          {/* Status */}
          <div className="flex items-center justify-between text-[11px]">
            {[
              { label: "Encryption", value: "AES-256", icon: Shield },
              { label: "Protocol", value: "QVAC v2", icon: Radio },
              { label: "Status", value: connected ? "Connected" : scanning ? "Scanning…" : "Standby", icon: Activity },
            ].map(({ label, value, icon: Icon }) => (
              <div key={label} className="flex flex-col items-center gap-1">
                <Icon className="w-4 h-4 text-cyan-500/60" />
                <span className="text-slate-500">{label}</span>
                <span className="text-white font-medium text-[10px]">{value}</span>
              </div>
            ))}
          </div>

          {/* Animated connection ring */}
          {scanning && (
            <div className="flex items-center justify-center py-2">
              <div className="relative w-16 h-16">
                {[1, 1.4, 1.8].map((scale, i) => (
                  <motion.div key={i} className="absolute inset-0 rounded-full border border-cyan-500/30"
                    animate={{ scale: [1, scale], opacity: [0.5, 0] }}
                    transition={{ duration: 1.5, delay: i * 0.4, repeat: Infinity }} />
                ))}
                <div className="absolute inset-0 flex items-center justify-center">
                  <Radio className="w-6 h-6 text-cyan-400" />
                </div>
              </div>
            </div>
          )}

          {connected && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              className="flex items-center justify-center gap-2 text-emerald-400 text-xs">
              <CheckCircle className="w-4 h-4" />
              Secure connection established
            </motion.div>
          )}

          {!scanning && !connected && (
            <Btn onClick={handleConnect} icon={<Radio className="w-4 h-4" />}>
              Connect to Desktop
            </Btn>
          )}

          {error && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
              className="flex items-center gap-2 text-red-400 text-xs bg-red-500/8 border border-red-500/20 rounded-xl px-3 py-2">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
              {error}
            </motion.div>
          )}
        </Glass>

        <Glass className="w-full p-3 flex items-center gap-2">
          <div className="w-6 h-6 rounded-lg bg-cyan-500/10 flex items-center justify-center flex-shrink-0">
            <Shield className="w-3.5 h-3.5 text-cyan-500" />
          </div>
          <p className="text-[10px] text-slate-500 leading-relaxed">
            Connects to your local desktop daemon at <span className="font-mono text-cyan-400/70">{WS_URL}</span>. No data leaves your device.
          </p>
        </Glass>
      </div>
    </motion.div>
  );
}

// ─── SCREEN: Dashboard ────────────────────────────────────────────────────────

function DashboardScreen({ onNewChat, onHistory, onSettings, uploadedFiles, onUpload, onRemoveFile }: {
  onNewChat: () => void; onHistory: () => void; onSettings: () => void;
  uploadedFiles: UploadedFile[]; onUpload: (f: FileList) => void; onRemoveFile: (id: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [daemonConnected, setDaemonConnected] = useState(qvaultClient.isConnected());

  useEffect(() => {
    const unsub = qvaultClient.onStateChange((s) => setDaemonConnected(s === 'connected'));
    return unsub;
  }, []);

  const onChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files?.length) return;
    const files = e.target.files;
    onUpload(files);
    // Upload each file to desktop daemon over P2P
    if (qvaultClient.isConnected()) {
      for (const file of Array.from(files)) {
        await qvaultClient.uploadFile(file);
        console.log(`[Web] Uploaded "${file.name}" to desktop vault.`);
      }
    }
    e.target.value = "";
  };

  const recents = [
    { title: "Contract Analysis Q4", time: "2h ago", preview: "Summarize the indemnity clause…" },
    { title: "Research Paper Review", time: "Yesterday", preview: "What are the key findings…" },
    { title: "Invoice Verification", time: "3d ago", preview: "Does invoice #1042 match…" },
  ];

  return (
    <motion.div {...pageFade} className="flex flex-col h-full bg-[#f8f9fc] text-gray-900">
      {/* Header */}
      <div className="px-5 pt-6 pb-4 flex items-center justify-between bg-white border-b border-gray-100">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center">
            <Lock className="w-4 h-4 text-white" strokeWidth={1.8} />
          </div>
          <div>
            <p className="text-[10px] text-gray-400 font-medium uppercase tracking-wider">Welcome back</p>
            <h1 className="text-base font-bold leading-tight" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>QVault AI</h1>
          </div>
        </div>
        <div className={`flex items-center gap-1.5 text-[10px] px-2.5 py-1 rounded-full font-medium border ${
          daemonConnected
            ? "bg-emerald-50 border-emerald-200 text-emerald-700"
            : "bg-amber-50 border-amber-200 text-amber-700"
        }`}>
          <div className={`w-1.5 h-1.5 rounded-full ${daemonConnected ? "bg-emerald-500 animate-pulse" : "bg-amber-400"}`} />
          {daemonConnected ? "Desktop Connected" : "Offline Mode"}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto pb-20">
        {/* Hero card */}
        <div className="mx-4 mt-4 mb-5 p-4 rounded-2xl bg-gradient-to-br from-[#0a0f1e] via-[#0d1830] to-[#0a1528] text-white relative overflow-hidden">
          <HexGrid />
          <div className="relative z-10">
            <div className="flex items-center justify-between mb-3">
              <span className="text-[10px] font-semibold text-cyan-400/80 uppercase tracking-widest">Vault Status</span>
              <span className="flex items-center gap-1 text-[10px] bg-white/10 border border-white/10 px-2 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Secured
              </span>
            </div>
            <div className="flex items-end justify-between">
              <div>
                <p className="text-3xl font-bold">{uploadedFiles.length}</p>
                <p className="text-[11px] text-slate-400 mt-0.5">Documents in vault</p>
              </div>
              <div className="flex flex-col gap-1 text-right">
                <p className="text-[10px] text-slate-500">Encryption</p>
                <p className="text-xs text-cyan-400 font-mono font-semibold">AES-256</p>
              </div>
            </div>
          </div>
        </div>

        <div className="px-4 flex flex-col gap-5">
          {/* Upload */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold text-gray-800" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>Vault Documents</h2>
              <motion.button whileTap={{ scale: 0.94 }} onClick={() => fileRef.current?.click()}
                className="flex items-center gap-1.5 text-[11px] bg-blue-600 text-white px-3 py-1.5 rounded-lg font-semibold hover:bg-blue-700 transition-colors shadow-sm shadow-blue-900/20">
                <Upload className="w-3 h-3" />Upload Document
              </motion.button>
            </div>

            <input ref={fileRef} type="file" multiple accept=".pdf,.doc,.docx,.txt,.md,.csv,.xlsx,.pptx" onChange={onChange} className="hidden" />

            {uploadedFiles.length === 0 ? (
              <motion.button whileTap={{ scale: 0.98 }} onClick={() => fileRef.current?.click()}
                className="w-full border-2 border-dashed border-gray-200 rounded-2xl p-7 flex flex-col items-center gap-3 hover:border-blue-300 hover:bg-blue-50/60 transition-all group">
                <div className="w-12 h-12 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center group-hover:bg-blue-100 transition-colors">
                  <Upload className="w-5 h-5 text-blue-500" />
                </div>
                <div className="text-center">
                  <p className="text-sm font-semibold text-gray-700">Upload from File Explorer</p>
                  <p className="text-xs text-gray-400 mt-0.5">PDF, DOC, TXT, CSV, XLSX · Max 50MB</p>
                </div>
              </motion.button>
            ) : (
              <div className="flex flex-col gap-2">
                {uploadedFiles.map((f, i) => (
                  <motion.div key={f.id} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.04 }}
                    className="flex items-center gap-3 p-3 bg-white rounded-xl border border-gray-100 shadow-sm">
                    <div className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center flex-shrink-0">
                      <FileText className="w-4 h-4 text-blue-600" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-800 truncate">{f.name}</p>
                      <p className="text-xs text-gray-400">{fmtBytes(f.size)}</p>
                    </div>
                    <button onClick={() => onRemoveFile(f.id)} className="text-gray-300 hover:text-red-400 transition-colors">
                      <X className="w-4 h-4" />
                    </button>
                  </motion.div>
                ))}
                <button onClick={() => fileRef.current?.click()}
                  className="flex items-center justify-center gap-2 py-2.5 rounded-xl border border-dashed border-blue-200 text-blue-500 text-xs font-medium hover:bg-blue-50 transition-colors">
                  <Plus className="w-3.5 h-3.5" />Add More Files
                </button>
              </div>
            )}
          </div>

          {/* New Chat */}
          <div>
            <h2 className="text-sm font-bold text-gray-800 mb-3" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>AI Assistant</h2>
            <motion.button whileTap={{ scale: 0.98 }} onClick={onNewChat}
              className="w-full flex items-center gap-3 p-4 bg-[#0a0f1e] text-white rounded-2xl hover:bg-[#0d1428] transition-colors">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/20 flex items-center justify-center">
                <Sparkles className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="text-left">
                <p className="text-sm font-semibold">New Chat</p>
                <p className="text-[11px] text-slate-500">Ask anything about your documents</p>
              </div>
              <ChevronRight className="w-4 h-4 ml-auto text-slate-600" />
            </motion.button>
          </div>

          {/* Recent */}
          <div>
            <h2 className="text-sm font-bold text-gray-800 mb-3" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>Recent Conversations</h2>
            <div className="flex flex-col gap-2">
              {recents.map((c, i) => (
                <motion.button key={i} whileTap={{ scale: 0.98 }} onClick={onNewChat}
                  className="flex items-start gap-3 p-3.5 bg-white rounded-xl border border-gray-100 hover:border-gray-200 text-left shadow-sm transition-all">
                  <MessageSquare className="w-4 h-4 text-gray-400 mt-0.5 flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-800">{c.title}</p>
                    <p className="text-xs text-gray-400 truncate mt-0.5">{c.preview}</p>
                  </div>
                  <span className="text-[10px] text-gray-300 flex-shrink-0 mt-0.5">{c.time}</span>
                </motion.button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <BottomNav active="dashboard" onHistory={onHistory} onSettings={onSettings} onDashboard={() => {}} />
    </motion.div>
  );
}

// ─── SCREEN: Chat ─────────────────────────────────────────────────────────────

function ChatScreen({ onBack }: { onBack: () => void }) {
  const [msgs, setMsgs] = useState<Message[]>([{
    id: "1", role: "ai",
    content: qvaultClient.isConnected()
      ? "Hello! I'm connected to your desktop vault. Ask me anything about your documents."
      : "Hello! I'm running in offline mode. Connect to your desktop daemon for full AI document search.",
    timestamp: new Date(),
  }]);
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const abortRef = useRef<(() => void) | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [msgs]);

  const send = () => {
    if (!input.trim() || typing) return;
    const userText = input.trim();
    const userMsg: Message = { id: Date.now().toString(), role: "user", content: userText, timestamp: new Date() };
    setMsgs((m) => [...m, userMsg]);
    setInput("");
    setTyping(true);

    if (!qvaultClient.isConnected()) {
      // Fallback: offline notice
      setTimeout(() => {
        setMsgs((m) => [...m, {
          id: (Date.now() + 1).toString(), role: "ai",
          content: "⚠️ Not connected to desktop daemon. Go back and use the Connection screen to connect.",
          timestamp: new Date()
        }]);
        setTyping(false);
      }, 600);
      return;
    }

    const aiId = `ai-${Date.now()}`;
    // Add empty AI message to stream into
    setMsgs((m) => [...m, { id: aiId, role: "ai", content: "", timestamp: new Date() }]);

    abortRef.current = qvaultClient.query({
      text: userText,
      onToken: (token) => {
        setMsgs((m) => m.map(msg =>
          msg.id === aiId ? { ...msg, content: msg.content + token } : msg
        ));
      },
      onDone: () => {
        setTyping(false);
        abortRef.current = null;
      },
      onCitations: (citations) => {
        if (citations.length === 0) return;
        const citText = `\n\n---\n📎 **Sources:** ${citations.map(c => `${c.filename} (p.${c.pageNumber})`).join(', ')}`;
        setMsgs((m) => m.map(msg =>
          msg.id === aiId ? { ...msg, content: msg.content + citText } : msg
        ));
      },
      onError: (err) => {
        setMsgs((m) => m.map(msg =>
          msg.id === aiId ? { ...msg, content: `⚠️ Error: ${err}` } : msg
        ));
        setTyping(false);
      },
    });
  };

  return (
    <motion.div {...pageFade} className="flex flex-col h-full bg-[#f8f9fc] text-gray-900">
      <div className="flex items-center gap-3 px-4 py-3 bg-white border-b border-gray-100">
        <button onClick={onBack} className="text-gray-400 hover:text-gray-600 transition-colors"><ArrowLeft className="w-5 h-5" /></button>
        <div className="flex items-center gap-2 flex-1">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center">
            <Sparkles className="w-3.5 h-3.5 text-white" />
          </div>
          <div>
            <p className="text-sm font-bold leading-tight">QVault AI</p>
            <p className="text-[10px] text-gray-400">{qvaultClient.isConnected() ? 'Desktop Node · Live' : 'Offline Mode'}</p>
          </div>
        </div>
        <div className={`flex items-center gap-1 px-2 py-1 rounded-full border ${
            qvaultClient.isConnected()
              ? 'bg-emerald-50 border-emerald-200'
              : 'bg-amber-50 border-amber-200'
          }`}>
          <Zap className={`w-3 h-3 ${qvaultClient.isConnected() ? 'text-emerald-500' : 'text-amber-500'}`} />
          <span className={`text-[10px] font-semibold ${qvaultClient.isConnected() ? 'text-emerald-600' : 'text-amber-600'}`}>
            {qvaultClient.isConnected() ? 'Desktop AI' : 'Offline'}
          </span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4">
        <AnimatePresence initial={false}>
          {msgs.map((m) => (
            <motion.div key={m.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
              className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`max-w-[78%] px-4 py-3 rounded-2xl text-sm leading-relaxed ${m.role === "user"
                ? "bg-gradient-to-br from-blue-600 to-indigo-600 text-white rounded-br-sm shadow-md shadow-blue-900/15"
                : "bg-white text-gray-800 rounded-bl-sm border border-gray-100 shadow-sm"}`}>
                <p>{m.content}</p>
                <p className={`text-[10px] mt-1.5 ${m.role === "user" ? "text-blue-200" : "text-gray-400"}`}>{fmtTime(m.timestamp)}</p>
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
        {typing && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex justify-start">
            <div className="bg-white border border-gray-100 px-4 py-3.5 rounded-2xl rounded-bl-sm flex gap-1 items-center shadow-sm">
              {[0, 1, 2].map((i) => (
                <span key={i} className="w-1.5 h-1.5 rounded-full bg-gray-400 animate-bounce" style={{ animationDelay: `${i * 0.15}s` }} />
              ))}
            </div>
          </motion.div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="p-3 bg-white border-t border-gray-100">
        <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-2xl px-4 py-2.5 focus-within:border-blue-300 transition-colors">
          <input type="text" value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()}
            placeholder="Ask about your documents…"
            className="flex-1 bg-transparent text-sm focus:outline-none placeholder:text-gray-400" />
          <motion.button whileTap={{ scale: 0.9 }} onClick={send}
            className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center shadow-sm">
            <Send className="w-3.5 h-3.5 text-white" />
          </motion.button>
        </div>
      </div>
    </motion.div>
  );
}

// ─── SCREEN: History ──────────────────────────────────────────────────────────

function HistoryScreen({ onSettings, onDashboard }: { onSettings: () => void; onDashboard: () => void }) {
  const [q, setQ] = useState("");
  const all = [
    { title: "Contract Analysis Q4", time: "2h ago", preview: "Summarize the indemnity clause…" },
    { title: "Research Paper Review", time: "Yesterday", preview: "What are the key findings…" },
    { title: "Invoice Verification", time: "3d ago", preview: "Does invoice #1042 match…" },
    { title: "Policy Document Summary", time: "1w ago", preview: "What is the refund policy…" },
  ];
  const filtered = all.filter((s) => s.title.toLowerCase().includes(q.toLowerCase()));

  return (
    <motion.div {...pageFade} className="flex flex-col h-full bg-[#f8f9fc] text-gray-900">
      <div className="px-5 pt-6 pb-4 bg-white border-b border-gray-100">
        <h1 className="text-xl font-bold mb-4" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>Chat History</h1>
        <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5">
          <Search className="w-4 h-4 text-gray-400" />
          <input type="text" placeholder="Search conversations…" value={q} onChange={(e) => setQ(e.target.value)}
            className="flex-1 bg-transparent text-sm focus:outline-none placeholder:text-gray-400" />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-3 pb-20 flex flex-col gap-2">
        {filtered.map((s, i) => (
          <motion.div key={i} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.04 }}
            className="flex items-start gap-3 p-3.5 bg-white rounded-xl border border-gray-100 shadow-sm">
            <MessageSquare className="w-4 h-4 text-gray-400 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-gray-800">{s.title}</p>
              <p className="text-xs text-gray-400 truncate">{s.preview}</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-gray-300">{s.time}</span>
              <button className="text-gray-300 hover:text-red-400 transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
            </div>
          </motion.div>
        ))}
      </div>
      <BottomNav active="history" onHistory={() => {}} onSettings={onSettings} onDashboard={onDashboard} />
    </motion.div>
  );
}

// ─── SCREEN: Settings ─────────────────────────────────────────────────────────

function SettingsScreen({ onHistory, onDashboard }: { onHistory: () => void; onDashboard: () => void }) {
  const [dark, setDark] = useState(false);
  const items = [
    { label: "Privacy Settings", icon: Shield, desc: "Vault access & encryption" },
    { label: "Connection Settings", icon: Monitor, desc: "Local AI node configuration" },
    { label: "Help & Support", icon: MessageSquare, desc: "Offline documentation" },
  ];

  return (
    <motion.div {...pageFade} className="flex flex-col h-full bg-[#f8f9fc] text-gray-900">
      <div className="px-5 pt-6 pb-4 bg-white border-b border-gray-100">
        <h1 className="text-xl font-bold" style={{ fontFamily: "'Space Grotesk', sans-serif" }}>Settings</h1>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-4 pb-20 flex flex-col gap-3">
        <div className="flex items-center justify-between p-4 bg-white rounded-xl border border-gray-100 shadow-sm">
          <div>
            <p className="text-sm font-medium">Dark Mode</p>
            <p className="text-xs text-gray-400">Toggle app appearance</p>
          </div>
          <motion.button whileTap={{ scale: 0.95 }} onClick={() => setDark((v) => !v)}
            className={`w-11 h-6 rounded-full transition-colors relative ${dark ? "bg-blue-600" : "bg-gray-200"}`}>
            <motion.span layout className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow"
              style={{ left: dark ? "calc(100% - 22px)" : "2px" }} />
          </motion.button>
        </div>
        {items.map(({ label, icon: Icon, desc }) => (
          <button key={label} className="flex items-center gap-3 p-4 bg-white rounded-xl border border-gray-100 shadow-sm text-left hover:border-gray-200 transition-all">
            <div className="w-8 h-8 rounded-lg bg-blue-50 flex items-center justify-center flex-shrink-0">
              <Icon className="w-4 h-4 text-blue-500" />
            </div>
            <div className="flex-1">
              <p className="text-sm font-medium">{label}</p>
              <p className="text-xs text-gray-400">{desc}</p>
            </div>
            <ChevronRight className="w-4 h-4 text-gray-300" />
          </button>
        ))}
        <div className="p-4 bg-white rounded-xl border border-gray-100 text-center shadow-sm">
          <div className="flex justify-center mb-2">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-500 to-blue-600 flex items-center justify-center">
              <Lock className="w-4 h-4 text-white" strokeWidth={1.8} />
            </div>
          </div>
          <p className="text-xs font-bold text-gray-700">QVault AI</p>
          <p className="text-[10px] text-gray-400 mt-0.5">v1.0.0 · Fully Offline · Local-First</p>
        </div>
      </div>
      <BottomNav active="settings" onHistory={onHistory} onSettings={() => {}} onDashboard={onDashboard} />
    </motion.div>
  );
}

// ─── Bottom Nav ───────────────────────────────────────────────────────────────

function BottomNav({ active, onHistory, onSettings, onDashboard }: {
  active: string; onHistory: () => void; onSettings: () => void; onDashboard: () => void;
}) {
  const tabs = [
    { key: "dashboard", label: "Home", Icon: Cpu, action: onDashboard },
    { key: "history", label: "History", Icon: Clock, action: onHistory },
    { key: "settings", label: "Settings", Icon: Settings, action: onSettings },
  ];
  return (
    <div className="absolute bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-gray-100 flex">
      {tabs.map(({ key, label, Icon, action }) => (
        <button key={key} onClick={action}
          className={`flex-1 flex flex-col items-center gap-1 py-3 text-xs font-medium transition-colors ${active === key ? "text-blue-600" : "text-gray-400 hover:text-gray-600"}`}>
          <Icon className="w-5 h-5" />
          {label}
        </button>
      ))}
    </div>
  );
}

// ─── App Root ─────────────────────────────────────────────────────────────────

export default function App() {
  const [screen, setScreen] = useState<Screen>("splash");
  const [files, setFiles] = useState<UploadedFile[]>([]);

  const addFiles = useCallback((fl: FileList) => {
    setFiles((p) => [...p, ...Array.from(fl).map((f) => ({
      id: `${Date.now()}-${Math.random()}`, name: f.name, size: f.size, type: f.type, uploadedAt: new Date(),
    }))]);
  }, []);

  const removeFile = useCallback((id: string) => setFiles((p) => p.filter((f) => f.id !== id)), []);

  const go = (s: Screen) => setScreen(s);

  const render = () => {
    switch (screen) {
      case "splash": return <SplashScreen onDone={(ex) => go(ex ? "login" : "register")} />;
      case "login": return <LoginScreen onUnlock={() => go("connection")} onForgot={() => go("forgot-password")} onRegister={() => go("register")} />;
      case "register": return <RegisterScreen onNext={() => go("recovery-setup")} onBack={() => go("splash")} />;
      case "recovery-setup": return <RecoverySetupScreen onNext={() => go("vault-created")} onBack={() => go("register")} />;
      case "vault-created": return <VaultCreatedScreen onContinue={() => go("login")} />;
      case "forgot-password": return <ForgotPasswordScreen onBack={() => go("login")} onVerified={() => go("reset-password")} />;
      case "reset-password": return <ResetPasswordScreen onReset={() => go("reset-success")} />;
      case "reset-success": return <ResetSuccessScreen onContinue={() => go("login")} />;
      case "connection": return <ConnectionScreen onConnect={() => go("dashboard")} />;
      case "dashboard": return <DashboardScreen onNewChat={() => go("chat")} onHistory={() => go("history")} onSettings={() => go("settings")} uploadedFiles={files} onUpload={addFiles} onRemoveFile={removeFile} />;
      case "chat": return <ChatScreen onBack={() => go("dashboard")} />;
      case "history": return <HistoryScreen onSettings={() => go("settings")} onDashboard={() => go("dashboard")} />;
      case "settings": return <SettingsScreen onHistory={() => go("history")} onDashboard={() => go("dashboard")} />;
    }
  };

  return (
    <div className="flex items-center justify-center min-h-screen bg-slate-300/60" style={{ fontFamily: "'Inter', sans-serif" }}>
      {/* Phone frame */}
      <div className="relative w-[390px] h-[844px] rounded-[48px] shadow-2xl overflow-hidden border border-gray-400/30"
        style={{ background: "#060a14", boxShadow: "0 40px 80px rgba(0,0,0,0.5), inset 0 0 0 1px rgba(255,255,255,0.06)" }}>
        {/* Dynamic Island */}
        <div className="absolute top-0 left-0 right-0 h-12 z-50 flex items-start justify-center pt-2 pointer-events-none">
          <div className="w-28 h-[30px] bg-black rounded-full shadow-xl" />
        </div>
        {/* Screen */}
        <div className="absolute inset-0 pt-12 overflow-hidden">
          <AnimatePresence mode="wait">
            <div key={screen} className="h-full">{render()}</div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
