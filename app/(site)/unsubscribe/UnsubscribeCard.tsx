"use client";

import { useEffect, useState } from "react";

type Contact = { id: string; email: string; subscribed: boolean };
type Status = "idle" | "loading" | "ready" | "submitting" | "missing" | "error";

export function UnsubscribeCard({ contactId }: { contactId: string | null }) {
  const [status, setStatus] = useState<Status>(contactId ? "loading" : "missing");
  const [contact, setContact] = useState<Contact | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!contactId) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/newsletter/preference?id=${encodeURIComponent(contactId)}`);
        if (!res.ok) throw new Error("Couldn't load your subscription. The link may have expired.");
        const data = (await res.json()) as Contact;
        if (cancelled) return;
        setContact(data);
        setStatus("ready");
      } catch (err) {
        if (cancelled) return;
        setErrorMsg(err instanceof Error ? err.message : "Something went wrong.");
        setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [contactId]);

  async function unsubscribe() {
    if (!contact) return;
    setStatus("submitting");
    setErrorMsg(null);
    try {
      const res = await fetch("/api/newsletter/preference", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: contact.id, subscribed: false }),
      });
      if (!res.ok) throw new Error("Something went wrong. Please try again.");
      const data = (await res.json()) as Contact;
      setContact(data);
      setStatus("ready");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Something went wrong.");
      setStatus("error");
    }
  }

  if (status === "missing") {
    return (
      <CardShell>
        <p className="text-center text-sm text-black/60">
          This link is missing a contact reference. Please use the link from your email.
        </p>
      </CardShell>
    );
  }

  if (status === "loading") {
    return (
      <CardShell>
        <p className="text-center text-sm text-black/60">Loading your subscription…</p>
      </CardShell>
    );
  }

  if (status === "error" && !contact) {
    return (
      <CardShell>
        <p className="text-center text-sm text-red-600">{errorMsg}</p>
      </CardShell>
    );
  }

  if (!contact) return null;

  return (
    <CardShell>
      <p className="mb-6 text-center text-base font-medium text-black/70">
        The Tap &amp; Swipe newsletter has ended. You won’t receive any more issues.
      </p>
      {contact.subscribed ? (
        <button
          type="button"
          onClick={unsubscribe}
          disabled={status === "submitting"}
          className="w-full cursor-pointer rounded-full bg-black px-6 py-3 text-sm font-bold text-white transition-all hover:bg-black/85 disabled:opacity-50"
        >
          {status === "submitting" ? "Unsubscribing…" : "Unsubscribe from Tap & Swipe"}
        </button>
      ) : (
        <p className="text-center text-sm text-black/60">You’re unsubscribed.</p>
      )}

      {errorMsg && status === "error" && (
        <p className="mt-4 text-center text-xs text-red-600">{errorMsg}</p>
      )}
    </CardShell>
  );
}

function CardShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-full rounded-2xl border border-black/10 bg-white p-8 shadow-sm">
      {children}
    </div>
  );
}
