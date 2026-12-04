"use client";

import { useEffect, useState, type FormEvent } from "react";
import { getAuthConfig, login, register, type User } from "@/lib/api";

type LoginProps = {
  onAuthenticated: (user: User) => void;
};

export const Login = ({ onAuthenticated }: LoginProps) => {
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [inviteCode, setInviteCode] = useState("");
  // null until the server answers: a team install shows no demo account.
  const [inviteRequired, setInviteRequired] = useState<boolean | null>(null);
  const isRegister = mode === "register";

  useEffect(() => {
    getAuthConfig()
      .then((config) => setInviteRequired(config.invite_required))
      .catch(() => setInviteRequired(false));
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const signedIn = isRegister
        ? await register(username.trim(), password, inviteCode.trim())
        : await login(username.trim(), password);
      onAuthenticated(signedIn);
    } catch (err) {
      setError(err instanceof Error ? err.message : "문제가 발생했습니다");
      setSubmitting(false);
    }
  };

  const switchMode = () => {
    setMode(isRegister ? "signin" : "register");
    setError("");
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[var(--base)] p-4">
      <div className="w-full max-w-md rounded-3xl border border-[var(--stroke)] bg-[var(--base)] p-8 shadow-[var(--shadow)]">
        <div className="mb-8 text-center">
          <h1 className="font-display text-3xl font-bold text-[var(--support)]">
            <span className="text-[var(--accent)]">Kanvas</span> Studio
          </h1>
          <p className="mt-2 text-sm text-[var(--muted)]">
            {isRegister ? "계정을 만들어 시작하세요" : "로그인하고 시작하세요"}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {isRegister && inviteRequired && (
            <div>
              <label htmlFor="invite-code" className="mb-2 block text-sm font-medium text-[var(--support)]">
                초대 코드
              </label>
              <input
                id="invite-code"
                type="text"
                value={inviteCode}
                onChange={(event) => setInviteCode(event.target.value)}
                className="w-full rounded-xl border border-[var(--stroke)] bg-[var(--base)] px-4 py-3 text-[var(--support)] outline-none transition focus:border-[var(--support)]"
                placeholder="관리자에게 받은 코드"
                autoComplete="off"
                required
              />
            </div>
          )}
          <div>
            <label
              htmlFor="username"
              className="mb-2 block text-sm font-medium text-[var(--support)]"
            >
              아이디
            </label>
            <input
              id="username"
              type="text"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              className="w-full rounded-xl border border-[var(--stroke)] bg-[var(--base)] px-4 py-3 text-[var(--support)] outline-none transition focus:border-[var(--support)]"
              placeholder="아이디를 입력하세요"
              autoComplete="username"
              required
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-2 block text-sm font-medium text-[var(--support)]"
            >
              비밀번호
            </label>
            <input
              id="password"
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="w-full rounded-xl border border-[var(--stroke)] bg-[var(--base)] px-4 py-3 text-[var(--support)] outline-none transition focus:border-[var(--support)]"
              placeholder={isRegister ? "8자 이상" : "비밀번호를 입력하세요"}
              autoComplete={isRegister ? "new-password" : "current-password"}
              minLength={isRegister ? 8 : undefined}
              required
            />
          </div>

          {error && (
            <div role="alert" className="rounded-lg bg-[var(--danger)]/10 px-4 py-3 text-sm text-[var(--danger)]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-full bg-[var(--accent)] px-6 py-3 font-semibold text-[var(--base)] transition hover:brightness-125 disabled:opacity-60"
          >
            {isRegister ? "계정 만들기" : "로그인"}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-[var(--muted)]">
          {isRegister ? "이미 계정이 있으신가요?" : "처음 오셨나요?"}{" "}
          <button
            type="button"
            onClick={switchMode}
            className="font-semibold text-[var(--support)] underline underline-offset-2"
          >
            {isRegister ? "로그인" : "계정 만들기"}
          </button>
        </p>

        {!isRegister && inviteRequired === false && (
          <p className="mt-3 text-center text-xs text-[var(--muted)]">
            데모 계정: user / password
          </p>
        )}
      </div>
    </div>
  );
};
