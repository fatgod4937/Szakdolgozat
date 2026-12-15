"use client";

import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useMutation } from "@tanstack/react-query";
import AuthLoginForm, {
  type LoginFormValues,
} from "./components/AuthLoginForm";
import AuthRegisterForm, {
  type RegisterFormValues,
} from "./components/AuthRegisterForm";
import { hashPassword } from "../utils/hash-password";
import { getCurrentUserId, setAuthTokens } from "../utils/token-storage";
import { showError, showSuccess } from "../utils/notification";
import { login, type AuthResponse, register } from "../utils/auth-api";
import {
  createChatKeyBackup,
  getOrCreateChatDevice,
  getPublicChatDevice,
  restoreChatKeyBackup,
} from "../utils/chat-crypto";
import {
  getChatKeyBackup,
  registerChatDevice,
  saveChatKeyBackup,
} from "../utils/chat-api";
import { useTranslation } from "react-i18next";

type AuthMode = "login" | "register";

export default function AuthPage() {
  const [searchParams] = useSearchParams();
  const [mode, setMode] = useState<AuthMode>(() =>
    searchParams.get("mode") === "register" ? "register" : "login",
  );
  const [loginSubmitError, setLoginSubmitError] = useState<string | null>(null);
  const [registerSubmitError, setRegisterSubmitError] = useState<string | null>(
    null,
  );
  const navigate = useNavigate();
  const { t } = useTranslation();
  const authHighlights = [
    t("auth.highlightLogin"),
    t("auth.highlightRegister"),
  ];

  const registerCurrentChatDevice = async (password: string) => {
    const userId = getCurrentUserId();

    if (!userId) {
      return;
    }

    const { backup } = await getChatKeyBackup();
    const device = backup
      ? restoreChatKeyBackup(userId, password, backup)
      : getOrCreateChatDevice(userId);

    if (!device) {
      throw new Error("Unable to restore the encrypted chat key.");
    }

    if (!backup) {
      await saveChatKeyBackup(createChatKeyBackup(device, password));
    }

    await registerChatDevice(getPublicChatDevice(device));
  };

  const loginMutation = useMutation<AuthResponse, Error, LoginFormValues>({
    mutationFn: async (values) =>
      login({
        email: values.email,
        passwordHash: await hashPassword(values.password),
      }),
    onSuccess: async (data, values) => {
      if (data.accessToken && data.refreshToken) {
        setAuthTokens(data.accessToken, data.refreshToken);
        await registerCurrentChatDevice(values.password);
      }

      showSuccess(t("auth.loginSuccess"));
      navigate("/pets");
    },
    onError: (error) => {
      if (error.message === "Please verify your account.") {
        navigate("/email-verification-pending", {
          state: { email: loginMutation.variables?.email },
        });
        return;
      }

      if (error.message === "ACCOUNT_DEACTIVATED") {
        navigate(
          `/account-deactivated?email=${encodeURIComponent(loginMutation.variables?.email ?? "")}`,
        );
        return;
      }

      setLoginSubmitError(error.message);
      showError(error.message);
    },
  });

  const registerMutation = useMutation<AuthResponse, Error, RegisterFormValues>(
    {
      mutationFn: async (values) =>
        register({
          email: values.email,
          passwordHash: await hashPassword(values.password),
          firstName: values.firstName,
          lastName: values.lastName,
          phoneNumber: values.phoneNumber,
          acceptDataSafety: values.acceptTerms,
        }),
      onSuccess: () => {
        setMode("login");
        showSuccess(t("auth.registrationSuccess"));
      },
      onError: (error) => {
        setRegisterSubmitError(error.message);
        showError(error.message);
      },
    },
  );

  const onLoginSubmit = async (values: LoginFormValues) => {
    setLoginSubmitError(null);
    await loginMutation.mutateAsync(values);
  };

  const onRegisterSubmit = async (values: RegisterFormValues) => {
    setRegisterSubmitError(null);
    await registerMutation.mutateAsync(values);
  };

  const activeButtonClass =
    "rounded-full px-5 py-2 text-sm font-medium transition shadow-lg bg-black text-white";
  const inactiveButtonClass =
    "rounded-full px-5 py-2 text-sm font-medium transition bg-black/5 text-black/60 hover:bg-black/10";

  return (
    <section className="relative overflow-hidden bg-gradient-to-b from-[#fffdf9] via-white to-[#fff3e8] [padding-top:calc(5rem+env(safe-area-inset-top))] pb-12 sm:[padding-top:6rem]">
      <div className="absolute left-[-6rem] top-24 h-56 w-56 rounded-full bg-[#fec8e9]/35 blur-3xl" />
      <div className="absolute right-[-4rem] top-40 h-72 w-72 rounded-full bg-[#ffd8b0]/40 blur-3xl" />

      <div className="mx-auto flex min-h-[calc(100vh-6rem)] w-full max-w-7xl flex-col justify-center px-6 py-12 lg:flex-row lg:items-center lg:px-12">
        <div className="min-w-0 max-w-xl space-y-6 lg:flex-1">
          <span className="inline-flex rounded-full border border-black/10 bg-white/70 px-4 py-2 text-sm font-medium shadow-sm backdrop-blur">
            {t("auth.account")}
          </span>
          <h1 className="text-4xl font-semibold tracking-tight text-black sm:text-5xl">
            {t("auth.title")}
          </h1>
          <p className="max-w-lg text-base leading-7 text-black/70">
            {t("auth.description")}
          </p>

          <div className="grid gap-3 sm:grid-cols-2">
            {authHighlights.map((item) => (
              <div
                key={item}
                className="rounded-3xl border border-black/8 bg-white/80 p-4 text-sm leading-6 shadow-[0_12px_40px_rgba(0,0,0,0.05)] backdrop-blur"
              >
                {item}
              </div>
            ))}
          </div>
        </div>

        <div className="mt-10 w-full min-w-0 max-w-xl lg:mt-0 lg:flex-1 lg:pl-12">
          <div className="rounded-[2rem] border border-black/8 bg-white/90 p-5 shadow-[0_24px_80px_rgba(0,0,0,0.08)] backdrop-blur md:p-8">
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setRegisterSubmitError(null);
                }}
                className={
                  mode === "login" ? activeButtonClass : inactiveButtonClass
                }
              >
                {t("auth.login")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("register");
                  setLoginSubmitError(null);
                }}
                className={
                  mode === "register" ? activeButtonClass : inactiveButtonClass
                }
              >
                {t("auth.register")}
              </button>
            </div>

            {mode === "login" ? (
              <AuthLoginForm
                onSubmit={onLoginSubmit}
                submitError={loginSubmitError}
              />
            ) : (
              <AuthRegisterForm
                onSubmit={onRegisterSubmit}
                submitError={registerSubmitError}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
