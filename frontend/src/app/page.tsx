"use client";

import { useEffect, useState } from "react";
import { Login } from "@/components/Login";
import { Workspace } from "@/components/Workspace";
import { getMe, getToken, logout, setUnauthorizedHandler, type User } from "@/lib/api";

export default function Home() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null));
    // Restore the session from a stored token; a stale token just lands on the sign-in screen.
    Promise.resolve(getToken() ? getMe() : null)
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, []);

  const handleLogout = async () => {
    await logout().catch(() => {});
    setUser(null);
  };

  if (checking) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-sm text-[var(--muted)]">
        불러오는 중...
      </div>
    );
  }

  if (!user) {
    return <Login onAuthenticated={setUser} />;
  }

  return <Workspace user={user} onLogout={handleLogout} />;
}
