"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { DestinationPage, Field, api, fieldClass, formatDate } from "@/app/components/destination-ui";

type Profile = { firstName: string; lastName: string; email: string; memberSince: string; countryCode: string | null; phone: string | null; kycStatus: "completed" | "failed" | "incomplete"; activeSessions: number; emailNotifications: boolean };
type Account = { accountName: string; bankAccounts: { bankName: string; accountNumber: string }[] } | null;

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-5 rounded-3xl border border-[#e4e4e4] bg-[#f9f9f9] p-5 sm:p-6">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-lg font-medium leading-none">{title}</h2>
        {hint && <p className="text-sm text-[#555653]">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e9eaeb] py-3 text-sm last:border-b-0">
    <span className="text-[#555653]">{label}</span><span className="font-medium">{children}</span>
  </div>
);

const primary = "h-[52px] rounded-xl bg-[#33a7f5] px-6 text-sm font-medium text-white transition-colors hover:bg-[#1f97e8] disabled:opacity-60";

export default function Settings() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [account, setAccount] = useState<Account>(null);
  const [error, setError] = useState("");
  const [names, setNames] = useState({ firstName: "", lastName: "" });
  const [nameState, setNameState] = useState({ busy: false, error: "", done: "" });
  const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "", confirm: "" });
  const [passwordState, setPasswordState] = useState({ busy: false, error: "", done: "" });
  const [copied, setCopied] = useState("");
  const [emailState, setEmailState] = useState({ busy: false, error: "" });
  const [leaving, setLeaving] = useState(false);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    Promise.all([api<Profile>("/api/profile"), api<{ account: Account }>("/api/collection-account")])
      .then(([nextProfile, collection]) => {
        if (!current) return;
        setProfile(nextProfile);
        setNames({ firstName: nextProfile.firstName, lastName: nextProfile.lastName });
        setAccount(collection.account);
        setError("");
      })
      .catch((cause) => { if (current) setError(cause instanceof Error ? cause.message : "We could not load your profile."); });
    return () => { current = false; };
  }, [attempt]);

  async function saveName(event: FormEvent) {
    event.preventDefault();
    setNameState({ busy: true, error: "", done: "" });
    try {
      const saved = await api<{ firstName: string; lastName: string }>("/api/profile", "PATCH", names);
      setProfile((current) => current && { ...current, ...saved });
      setNames(saved);
      setNameState({ busy: false, error: "", done: "Your name was updated." });
    } catch (cause) {
      setNameState({ busy: false, error: cause instanceof Error ? cause.message : "We could not save your name.", done: "" });
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    if (passwords.newPassword !== passwords.confirm) {
      setPasswordState({ busy: false, error: "The new passwords do not match.", done: "" });
      return;
    }
    setPasswordState({ busy: true, error: "", done: "" });
    try {
      const { signedOutSessions } = await api<{ signedOutSessions: number }>("/api/profile/password", "POST", { currentPassword: passwords.currentPassword, newPassword: passwords.newPassword });
      setPasswords({ currentPassword: "", newPassword: "", confirm: "" });
      setProfile((current) => current && { ...current, activeSessions: 1 });
      setPasswordState({ busy: false, error: "", done: signedOutSessions > 0 ? `Password changed. ${signedOutSessions} other ${signedOutSessions === 1 ? "device was" : "devices were"} signed out.` : "Password changed." });
    } catch (cause) {
      setPasswordState({ busy: false, error: cause instanceof Error ? cause.message : "We could not change your password.", done: "" });
    }
  }

  async function setEmails(emailNotifications: boolean) {
    setEmailState({ busy: true, error: "" });
    try {
      const saved = await api<{ emailNotifications: boolean }>("/api/notifications/preferences", "PATCH", { emailNotifications });
      setProfile((current) => current && { ...current, ...saved });
      setEmailState({ busy: false, error: "" });
    } catch (cause) {
      setEmailState({ busy: false, error: cause instanceof Error ? cause.message : "We could not save that." });
    }
  }

  async function logOut() {
    setLeaving(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => null);
    window.location.replace("/");
  }

  const nameChanged = profile !== null && (names.firstName.trim() !== profile.firstName || names.lastName.trim() !== profile.lastName);

  return (
    <DestinationPage title="Profile & Settings" active={null} crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Profile & Settings" }]}>
      {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#f7eded] px-5 py-4 text-sm text-[#af4b4b]">{error}<button type="button" onClick={() => setAttempt((value) => value + 1)} className="font-medium underline">Try again</button></div>}
      {!profile && !error && <p aria-busy="true" className="p-6 text-sm text-[#555653]">Loading your profile...</p>}
      {profile && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Profile" hint="Your name appears on receipts and statements.">
            <form onSubmit={saveName} className="flex flex-col gap-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="First name"><input value={names.firstName} onChange={(event) => setNames({ ...names, firstName: event.target.value })} maxLength={80} required autoComplete="given-name" className={fieldClass} /></Field>
                <Field label="Last name"><input value={names.lastName} onChange={(event) => setNames({ ...names, lastName: event.target.value })} maxLength={80} required autoComplete="family-name" className={fieldClass} /></Field>
              </div>
              <Field label="Email"><input value={profile.email} disabled readOnly className={fieldClass} /></Field>
              {nameState.error && <p role="alert" className="text-sm text-[#af4b4b]">{nameState.error}</p>}
              {nameState.done && <p role="status" className="text-sm text-[#11b01e]">{nameState.done}</p>}
              <button type="submit" disabled={nameState.busy || !nameChanged} className={`${primary} self-start`}>{nameState.busy ? "Saving..." : "Save changes"}</button>
            </form>
            <div>
              <Fact label="Phone">{profile.phone ?? "Not added"}</Fact>
              <Fact label="Member since">{formatDate(profile.memberSince)}</Fact>
            </div>
          </Card>

          <div className="flex flex-col gap-4">
            <Card title="Verification" hint="Splits only run once your identity is verified.">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className={`rounded-full px-3 py-1 text-xs font-medium ${profile.kycStatus === "completed" ? "bg-[#edf7ee] text-[#11b01e]" : profile.kycStatus === "failed" ? "bg-[#f7eded] text-[#af4b4b]" : "bg-[#f4f4f4] text-[#555653]"}`}>{profile.kycStatus === "completed" ? "Verified" : profile.kycStatus === "failed" ? "Verification failed" : "Not verified"}</span>
                {profile.kycStatus !== "completed" && <Link href="/kyc" className="text-sm font-medium text-[#33a7f5]">{profile.kycStatus === "failed" ? "Try verification again" : "Complete verification"}</Link>}
              </div>
            </Card>

            <Card title="Salary account" hint="Give these details to your employer. Money paid in is split by your rules.">
              {account?.bankAccounts.length ? (
                <div>
                  <Fact label="Account name">{account.accountName}</Fact>
                  {account.bankAccounts.map((bank) => (
                    <Fact key={bank.accountNumber} label={bank.bankName}>
                      <span className="flex items-center gap-3">{bank.accountNumber}
                        <button type="button" onClick={() => { void navigator.clipboard.writeText(bank.accountNumber).then(() => setCopied(bank.accountNumber)).catch(() => undefined); }} className="rounded-lg border border-[#e4e4e4] bg-white px-3 py-1.5 text-xs text-[#11b01e]">{copied === bank.accountNumber ? "Copied" : "Copy"}</button>
                      </span>
                    </Fact>
                  ))}
                </div>
              ) : <p className="text-sm text-[#555653]">No account number yet. <Link href="/dashboard" className="font-medium text-[#33a7f5]">Get one from the dashboard</Link>.</p>}
            </Card>
          </div>

          <Card title="Password" hint="Changing your password signs you out on every other device.">
            <form onSubmit={savePassword} className="flex flex-col gap-4">
              <Field label="Current password"><input type="password" value={passwords.currentPassword} onChange={(event) => setPasswords({ ...passwords, currentPassword: event.target.value })} required maxLength={128} autoComplete="current-password" className={fieldClass} /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="New password"><input type="password" value={passwords.newPassword} onChange={(event) => setPasswords({ ...passwords, newPassword: event.target.value })} required minLength={8} maxLength={128} autoComplete="new-password" className={fieldClass} /></Field>
                <Field label="Confirm new password"><input type="password" value={passwords.confirm} onChange={(event) => setPasswords({ ...passwords, confirm: event.target.value })} required minLength={8} maxLength={128} autoComplete="new-password" className={fieldClass} /></Field>
              </div>
              {passwordState.error && <p role="alert" className="text-sm text-[#af4b4b]">{passwordState.error}</p>}
              {passwordState.done && <p role="status" className="text-sm text-[#11b01e]">{passwordState.done}</p>}
              <button type="submit" disabled={passwordState.busy} className={`${primary} self-start`}>{passwordState.busy ? "Changing..." : "Change password"}</button>
            </form>
          </Card>

          <Card title="Notifications" hint="You always get notifications in the app. Emails are sent to the address above.">
            <label className="flex cursor-pointer items-center justify-between gap-4 text-sm">
              <span className="flex flex-col gap-1"><span className="font-medium">Email me about my money</span><span className="text-[#555653]">Money received, completed splits, and failed or returned transfers.</span></span>
              <input type="checkbox" role="switch" checked={profile.emailNotifications} disabled={emailState.busy} onChange={(event) => void setEmails(event.target.checked)} className="size-5 shrink-0 accent-[#33a7f5]" />
            </label>
            {emailState.error && <p role="alert" className="text-sm text-[#af4b4b]">{emailState.error}</p>}
          </Card>

          <Card title="Session" hint={`You are signed in on ${profile.activeSessions} ${profile.activeSessions === 1 ? "device" : "devices"}.`}>
            <button type="button" onClick={logOut} disabled={leaving} className="h-[52px] self-start rounded-xl border border-[#d5d7da] bg-white px-6 text-sm font-medium disabled:opacity-60">{leaving ? "Logging out..." : "Log Out"}</button>
          </Card>
        </div>
      )}
    </DestinationPage>
  );
}
