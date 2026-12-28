"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, KeyRound, Loader2, Mail, ShieldCheck } from "lucide-react";

type Step = "email" | "otp" | "password" | "done";

export default function ForgotPasswordPage() {
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const timer = window.setTimeout(() => setResendSeconds((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendSeconds]);

  const requestOtp = async () => {
    setError("");
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/password-reset/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) {
        throw new Error(data?.message || "Permintaan belum dapat diproses. Coba lagi nanti.");
      }
      setStep("otp");
      setResendSeconds(60);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Permintaan belum dapat diproses.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEmailSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await requestOtp();
  };

  const handleVerifySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);
    try {
      const response = await fetch("/api/password-reset/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, otp }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success || typeof data.resetToken !== "string") {
        throw new Error(data?.message || "Kode tidak valid atau sudah kedaluwarsa.");
      }
      setResetToken(data.resetToken);
      setStep("password");
    } catch (verifyError) {
      setError(verifyError instanceof Error ? verifyError.message : "Kode tidak dapat diverifikasi.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("Password dan konfirmasi tidak cocok.");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/password-reset/complete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resetToken, password, confirmPassword }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) {
        throw new Error(data?.message || "Password belum berhasil diubah.");
      }
      setResetToken("");
      setOtp("");
      setPassword("");
      setConfirmPassword("");
      setStep("done");
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : "Password belum berhasil diubah.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const stepIndex = step === "email" ? 0 : step === "otp" ? 1 : 2;

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-10 text-slate-100 flex items-center justify-center">
      <section className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/90 p-6 shadow-2xl sm:p-8">
        <div className="mb-7 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-300">
            {step === "done" ? <CheckCircle2 className="h-6 w-6" /> : <KeyRound className="h-6 w-6" />}
          </div>
          <h1 className="text-xl font-bold">Reset Password</h1>
          <p className="mt-1 text-sm text-slate-400">Verifikasi email untuk membuat password baru.</p>
        </div>

        {step !== "done" && (
          <ol className="mb-6 grid grid-cols-3 gap-2" aria-label="Langkah reset password">
            {["Email", "Kode OTP", "Password baru"].map((label, index) => (
              <li key={label} className={`rounded-lg border px-2 py-2 text-center text-[11px] ${index <= stepIndex ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-200" : "border-slate-700 text-slate-500"}`}>
                <span className="mr-1 font-bold">{index + 1}.</span>{label}
              </li>
            ))}
          </ol>
        )}

        {error && <div role="alert" className="mb-4 rounded-lg border border-red-800 bg-red-950/50 p-3 text-sm text-red-200">{error}</div>}

        {step === "email" && (
          <form onSubmit={handleEmailSubmit} className="space-y-4">
            <p className="text-sm text-slate-300">Masukkan email akun. Jika terdaftar, kode verifikasi akan dikirim ke alamat tersebut.</p>
            <label className="block space-y-1.5 text-sm font-medium" htmlFor="reset-email">
              Email akun
              <span className="relative block">
                <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input id="reset-email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} disabled={isSubmitting} className="h-11 w-full rounded-lg border border-slate-700 bg-slate-950 pl-10 pr-3 text-sm outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 disabled:opacity-60" />
              </span>
            </label>
            <button type="submit" disabled={isSubmitting} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60">
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
              Kirim kode verifikasi
            </button>
          </form>
        )}

        {step === "otp" && (
          <form onSubmit={handleVerifySubmit} className="space-y-4">
            <p className="text-sm text-slate-300">Jika email terdaftar, kode 6 digit sudah dikirim. Kode berlaku 10 menit.</p>
            <label className="block space-y-1.5 text-sm font-medium" htmlFor="reset-otp">
              Kode OTP
              <input id="reset-otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, "").slice(0, 6))} disabled={isSubmitting} className="h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-center font-mono text-lg tracking-[0.4em] outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 disabled:opacity-60" />
            </label>
            <button type="submit" disabled={isSubmitting || otp.length !== 6} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60">
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              Verifikasi kode
            </button>
            <div className="flex items-center justify-between text-xs">
              <button type="button" onClick={() => { setError(""); setStep("email"); }} disabled={isSubmitting} className="inline-flex items-center gap-1 text-slate-400 hover:text-white disabled:opacity-50"><ArrowLeft className="h-3.5 w-3.5" /> Ganti email</button>
              <button type="button" onClick={requestOtp} disabled={isSubmitting || resendSeconds > 0} className="font-semibold text-emerald-300 hover:text-emerald-200 disabled:cursor-not-allowed disabled:text-slate-500">
                {resendSeconds > 0 ? `Kirim ulang dalam ${resendSeconds} dtk` : "Kirim ulang kode"}
              </button>
            </div>
          </form>
        )}

        {step === "password" && (
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <p className="text-sm text-slate-300">Buat password baru. Gunakan minimal 8 karakter, huruf besar, huruf kecil, dan angka.</p>
            <label className="block space-y-1.5 text-sm font-medium" htmlFor="new-password">
              Password baru
              <input id="new-password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={password} onChange={(event) => setPassword(event.target.value)} disabled={isSubmitting} className="h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 disabled:opacity-60" />
            </label>
            <label className="block space-y-1.5 text-sm font-medium" htmlFor="confirm-password">
              Konfirmasi password
              <input id="confirm-password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} disabled={isSubmitting} className="h-11 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-sm outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 disabled:opacity-60" />
            </label>
            <button type="submit" disabled={isSubmitting} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60">
              {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
              Simpan password baru
            </button>
          </form>
        )}

        {step === "done" && (
          <div className="space-y-4 text-center">
            <p className="text-sm text-slate-300">Password berhasil diubah. Silakan masuk menggunakan password baru.</p>
            <Link href="/login" className="flex h-11 w-full items-center justify-center rounded-lg bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-500">Kembali ke login</Link>
          </div>
        )}

        {step !== "done" && (
          <p className="mt-6 text-center text-xs text-slate-500">
            Tidak menerima email? Periksa folder spam atau hubungi Super Admin.
          </p>
        )}
        <div className="mt-5 border-t border-slate-800 pt-4 text-center">
          <Link href="/login" className="text-xs font-semibold text-slate-400 hover:text-white">Kembali ke login</Link>
        </div>
      </section>
    </main>
  );
}
