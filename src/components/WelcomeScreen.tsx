import React, { useEffect, useState } from "react";
import { ArrowRight, Mail, Lock, User, AlertCircle, Languages, Phone, ShieldCheck } from "lucide-react";
import { motion } from "motion/react";
import {
  auth,
  isRemixed,
  signInWithGoogle,
  ensureUserProfile,
  sendPhoneVerificationCode,
  confirmPhoneVerificationCode,
  resetPhoneRecaptcha,
} from "../firebase";
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInAnonymously,
  ConfirmationResult,
} from "firebase/auth";
import { useEditor, AppLanguage } from "../store";

const WELCOME_TRANSLATIONS: Record<
  AppLanguage,
  {
    tagline: string;
    googleButton: string;
    orDivider: string;
    emailTab: string;
    phoneTab: string;
    fullNameLabel: string;
    fullNamePlaceholder: string;
    emailLabel: string;
    emailPlaceholder: string;
    passwordLabel: string;
    passwordPlaceholder: string;
    phoneLabel: string;
    phonePlaceholder: string;
    phoneHint: string;
    smsCodeLabel: string;
    smsCodePlaceholder: string;
    smsSentTo: string;
    sendSms: string;
    verifySms: string;
    resendSms: string;
    changePhone: string;
    loading: string;
    signIn: string;
    createAccount: string;
    guestButton: string;
    noAccount: string;
    hasAccount: string;
    signUpLink: string;
    signInLink: string;
    defaultUser: string;
    languageAria: string;
    errors: {
      emailDisabled: string;
      phoneDisabled: string;
      invalidPhone: string;
      invalidCode: string;
      codeExpired: string;
      tooManyRequests: string;
      captchaFailed: string;
      billingNotEnabled: string;
      invalidCredential: string;
      emailInUse: string;
      weakPassword: string;
      genericAuth: string;
      popupClosed: string;
      popupBlocked: string;
      unauthorizedDomain: string;
      networkFailed: string;
      genericGoogle: string;
      genericGuest: string;
    };
  }
> = {
  pt: {
    tagline: "Design Profissional de Circuitos & PCB",
    googleButton: "Continuar com o Google",
    orDivider: "ou entrar com",
    emailTab: "E-mail",
    phoneTab: "Telemóvel (SMS)",
    fullNameLabel: "Nome Completo",
    fullNamePlaceholder: "Seu nome",
    emailLabel: "Endereço de E-mail",
    emailPlaceholder: "nome@exemplo.com",
    passwordLabel: "Senha",
    passwordPlaceholder: "••••••••",
    phoneLabel: "Número de Telemóvel",
    phonePlaceholder: "+351 912 345 678",
    phoneHint: "Inclua o código do país (ex: +351 ou +55).",
    smsCodeLabel: "Código SMS",
    smsCodePlaceholder: "123456",
    smsSentTo: "Código enviado por SMS para",
    sendSms: "Enviar Código SMS",
    verifySms: "Confirmar e Entrar",
    resendSms: "Reenviar código",
    changePhone: "Alterar número",
    loading: "Aguarde...",
    signIn: "Entrar",
    createAccount: "Criar Conta",
    guestButton: "Continuar como Convidado (Sem Login)",
    noAccount: "Não possui uma conta? ",
    hasAccount: "Já possui uma conta? ",
    signUpLink: "Cadastrar-se",
    signInLink: "Fazer Login",
    defaultUser: "Utilizador",
    languageAria: "Selecionar idioma",
    errors: {
      emailDisabled:
        "O login com Email/Senha não está ativado neste projeto. Utilize Google ou Telemóvel.",
      phoneDisabled:
        "O login por Telemóvel (SMS) não está ativado no Firebase Console (Authentication > Sign-in method > Phone).",
      invalidPhone:
        "Número inválido. Use o formato internacional com + e código do país (ex: +351912345678).",
      invalidCode: "Código SMS inválido. Verifique os dígitos e tente novamente.",
      codeExpired: "O código SMS expirou. Solicite um novo código.",
      tooManyRequests:
        "Muitas tentativas de SMS em pouco tempo. Aguarde alguns minutos e tente novamente.",
      captchaFailed:
        "Falha na verificação reCAPTCHA. Recarregue a página ou verifique os domínios autorizados no Firebase.",
      billingNotEnabled:
        "O envio de SMS reais requer ativação do plano Blaze no Firebase (ou use números de teste configurados no Console).",
      invalidCredential: "Email ou senha inválidos.",
      emailInUse: "Este email já está em uso.",
      weakPassword: "A senha deve ter pelo menos 6 caracteres.",
      genericAuth: "Ocorreu um erro ao autenticar.",
      popupClosed: "A janela de login Google foi fechada antes de concluir.",
      popupBlocked:
        "O navegador bloqueou o popup do Google. Permita popups para iniciar sessão.",
      unauthorizedDomain:
        "Domínio atual ainda não autorizado no Firebase Authentication.",
      networkFailed:
        "Sem ligação à internet para autenticar.",
      genericGoogle:
        "Não foi possível iniciar sessão com Google. Tente novamente.",
      genericGuest: "Erro ao entrar como convidado.",
    },
  },
  en: {
    tagline: "Professional Circuit & PCB Design",
    googleButton: "Continue with Google",
    orDivider: "or sign in with",
    emailTab: "Email",
    phoneTab: "Phone (SMS)",
    fullNameLabel: "Full Name",
    fullNamePlaceholder: "Your name",
    emailLabel: "Email Address",
    emailPlaceholder: "name@example.com",
    passwordLabel: "Password",
    passwordPlaceholder: "••••••••",
    phoneLabel: "Phone Number",
    phonePlaceholder: "+1 555 123 4567",
    phoneHint: "Include country code (e.g. +1, +351, +55).",
    smsCodeLabel: "SMS Code",
    smsCodePlaceholder: "123456",
    smsSentTo: "SMS code sent to",
    sendSms: "Send SMS Code",
    verifySms: "Verify & Sign In",
    resendSms: "Resend code",
    changePhone: "Change number",
    loading: "Please wait...",
    signIn: "Sign In",
    createAccount: "Create Account",
    guestButton: "Continue as Guest (No Login)",
    noAccount: "Don't have an account? ",
    hasAccount: "Already have an account? ",
    signUpLink: "Sign Up",
    signInLink: "Sign In",
    defaultUser: "User",
    languageAria: "Select language",
    errors: {
      emailDisabled:
        "Email/Password sign-in is not enabled on this project. Use Google or Phone above.",
      phoneDisabled:
        "Phone (SMS) sign-in is not enabled in Firebase Console (Authentication > Sign-in method > Phone).",
      invalidPhone:
        "Invalid phone number. Use international format with + and country code (e.g. +351912345678).",
      invalidCode: "Invalid SMS code. Please check the digits and try again.",
      codeExpired: "The SMS code has expired. Please request a new one.",
      tooManyRequests:
        "Too many SMS attempts. Please wait a few minutes before retrying.",
      captchaFailed:
        "reCAPTCHA verification failed. Reload or check authorized domains in Firebase.",
      billingNotEnabled:
        "Real SMS sending requires Firebase Blaze plan (or test phone numbers configured in Firebase Console).",
      invalidCredential: "Invalid email or password.",
      emailInUse: "This email is already in use.",
      weakPassword: "Password must be at least 6 characters.",
      genericAuth: "An authentication error occurred.",
      popupClosed: "The Google sign-in window was closed before completing.",
      popupBlocked:
        "Your browser blocked the Google popup. Please allow popups to sign in.",
      unauthorizedDomain:
        "Current domain is not authorized in Firebase Authentication.",
      networkFailed:
        "No internet connection available to authenticate.",
      genericGoogle: "Unable to sign in with Google. Please try again.",
      genericGuest: "Error signing in as guest.",
    },
  },
};

export function WelcomeScreen({ onComplete }: { onComplete: () => void }) {
  const { language, setLanguage } = useEditor();
  const t = WELCOME_TRANSLATIONS[language];

  const [authMethod, setAuthMethod] = useState<"email" | "phone">("email");
  const [isLogin, setIsLogin] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [smsCode, setSmsCode] = useState("");
  const [confirmationResult, setConfirmationResult] = useState<ConfirmationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    return () => {
      resetPhoneRecaptcha("sign-in-button");
    };
  }, []);

  const handleLanguageChange = (nextLang: AppLanguage) => {
    setLanguage(nextLang);
    setError(null);
  };

  const mapAuthError = (err: any): string => {
    const code = err?.code || "";
    if (code === "auth/operation-not-allowed") {
      return authMethod === "phone" ? t.errors.phoneDisabled : t.errors.emailDisabled;
    }
    if (code === "auth/invalid-phone-number" || code === "auth/missing-phone-number") {
      return t.errors.invalidPhone;
    }
    if (code === "auth/invalid-verification-code" || code === "auth/missing-verification-code") {
      return t.errors.invalidCode;
    }
    if (code === "auth/code-expired") return t.errors.codeExpired;
    if (code === "auth/too-many-requests") return t.errors.tooManyRequests;
    if (code === "auth/captcha-check-failed") return t.errors.captchaFailed;
    if (code === "auth/billing-not-enabled") return t.errors.billingNotEnabled;
    if (code === "auth/unauthorized-domain") return t.errors.unauthorizedDomain;
    if (code === "auth/network-request-failed") return t.errors.networkFailed;
    if (code === "auth/invalid-credential" || code === "auth/wrong-password") {
      return t.errors.invalidCredential;
    }
    if (code === "auth/email-already-in-use") return t.errors.emailInUse;
    if (code === "auth/weak-password") return t.errors.weakPassword;
    return err?.message || t.errors.genericAuth;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRemixed || auth.isDummy) {
      onComplete();
      return;
    }
    setError(null);
    setLoading(true);

    try {
      if (isLogin) {
        const userCred = await signInWithEmailAndPassword(auth, email, password);
        await ensureUserProfile(userCred.user, userCred.user.displayName || t.defaultUser);
        onComplete();
      } else {
        const userCred = await createUserWithEmailAndPassword(
          auth,
          email,
          password,
        );
        await ensureUserProfile(userCred.user, name);
        onComplete();
      }
    } catch (err: any) {
      console.warn("Login failed", err);
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSendSms = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isRemixed || auth.isDummy) {
      onComplete();
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const result = await sendPhoneVerificationCode(phoneNumber, "sign-in-button");
      if (result) {
        setConfirmationResult(result);
        setSmsCode("");
      }
    } catch (err: any) {
      console.warn("SMS send failed", err);
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmSms = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRemixed || auth.isDummy) {
      onComplete();
      return;
    }
    if (!confirmationResult) return;
    setError(null);
    setLoading(true);
    try {
      await confirmPhoneVerificationCode(confirmationResult, smsCode, name || undefined);
      onComplete();
    } catch (err: any) {
      console.warn("SMS verification failed", err);
      setError(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (isRemixed || auth.isDummy) {
      onComplete();
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await signInWithGoogle();
      onComplete();
    } catch (err: any) {
      console.warn("Google login failed", err);
      if (err.code === "auth/popup-closed-by-user") {
        setError(t.errors.popupClosed);
      } else if (err.code === "auth/popup-blocked") {
        setError(t.errors.popupBlocked);
      } else if (err.code === "auth/unauthorized-domain") {
        setError(t.errors.unauthorizedDomain);
      } else if (err.code === "auth/network-request-failed") {
        setError(t.errors.networkFailed);
      } else {
        setError(err.message || t.errors.genericGoogle);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0f0f13] flex flex-col items-center justify-center p-4 overflow-y-auto">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div
          className="absolute -top-1/2 -left-1/2 w-[200%] h-[200%] opacity-20"
          style={{
            backgroundImage:
              "radial-gradient(circle at center, #2dd4bf 0%, transparent 20%)",
            backgroundSize: "100px 100px",
          }}
        />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="bg-[#16161a] border border-[#2d2d33] rounded-2xl w-full max-w-[340px] p-5 relative z-10 shadow-2xl"
      >
        <div className="flex items-center justify-end mb-2">
          <div
            role="group"
            aria-label={t.languageAria}
            className="inline-flex items-center bg-[#0f0f13] border border-[#2d2d33] rounded-md p-0.5 gap-0.5"
          >
            <Languages className="w-3.5 h-3.5 text-gray-400 mx-1.5 shrink-0" />
            <button
              type="button"
              onClick={() => handleLanguageChange("pt")}
              aria-pressed={language === "pt"}
              className={`px-2 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                language === "pt"
                  ? "bg-teal-600 text-white"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              PT
            </button>
            <button
              type="button"
              onClick={() => handleLanguageChange("en")}
              aria-pressed={language === "en"}
              className={`px-2 py-1 text-[11px] font-semibold rounded transition-colors whitespace-nowrap ${
                language === "en"
                  ? "bg-teal-600 text-white"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              EN
            </button>
          </div>
        </div>

        <div className="flex flex-col items-center mb-4">
          <motion.div
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 20, delay: 0.2 }}
            className="w-14 h-14 bg-gradient-to-br from-teal-400 to-teal-600 rounded-xl flex items-center justify-center mb-3 shadow-lg shadow-teal-500/20 p-2"
          >
            <svg
              viewBox="0 0 100 100"
              className="w-full h-full text-white drop-shadow-md"
              fill="currentColor"
            >
              <path
                d="M 50 25 L 75 70"
                stroke="currentColor"
                strokeWidth="8"
                strokeLinecap="round"
              />
              <path
                d="M 37.5 47.5 L 75 70"
                stroke="currentColor"
                strokeWidth="8"
                strokeLinecap="round"
              />
              <circle cx="50" cy="25" r="12" />
              <circle cx="75" cy="70" r="12" />
              <circle cx="25" cy="70" r="12" />
              <circle cx="37.5" cy="47.5" r="6" />
            </svg>
          </motion.div>
          <motion.h1
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="text-xl font-bold tracking-tight text-white mb-1"
          >
            AllvaTronics
          </motion.h1>
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.4 }}
            className="text-gray-400 text-xs text-center"
          >
            {t.tagline}
          </motion.p>
        </div>

        {error && (
          <div className="mb-4 p-3 bg-red-500/10 border border-red-500/50 rounded-lg flex items-start text-red-400 text-xs">
            <AlertCircle className="w-4 h-4 mr-2 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.45 }}
        >
          <button
            onClick={handleGoogleSignIn}
            disabled={loading}
            className="w-full bg-white text-gray-900 hover:bg-gray-100 font-medium py-2 rounded-lg transition-colors flex items-center justify-center mb-3 shadow-sm disabled:opacity-50 text-sm transform hover:scale-[1.02]"
          >
            <svg className="w-4 h-4 mr-2 shrink-0" viewBox="0 0 24 24">
              <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
              <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
              <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
              <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
            </svg>
            {t.googleButton}
          </button>

          <div className="flex items-center mb-3">
            <div className="flex-1 border-t border-[#2d2d33]"></div>
            <span className="px-2 text-xs text-gray-500">{t.orDivider}</span>
            <div className="flex-1 border-t border-[#2d2d33]"></div>
          </div>

          <div className="grid grid-cols-2 gap-1 bg-[#0f0f13] border border-[#2d2d33] rounded-lg p-1 mb-3">
            <button
              type="button"
              onClick={() => {
                setAuthMethod("email");
                setError(null);
              }}
              className={`py-1.5 text-xs font-medium rounded-md transition flex items-center justify-center gap-1.5 ${
                authMethod === "email"
                  ? "bg-[#22222a] text-white shadow-sm"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              <Mail className="w-3.5 h-3.5" />
              {t.emailTab}
            </button>
            <button
              type="button"
              onClick={() => {
                setAuthMethod("phone");
                setError(null);
              }}
              className={`py-1.5 text-xs font-medium rounded-md transition flex items-center justify-center gap-1.5 ${
                authMethod === "phone"
                  ? "bg-[#22222a] text-white shadow-sm"
                  : "text-gray-400 hover:text-white"
              }`}
            >
              <Phone className="w-3.5 h-3.5" />
              {t.phoneTab}
            </button>
          </div>
        </motion.div>

        {authMethod === "email" ? (
          <motion.form
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            onSubmit={handleSubmit}
            className="space-y-3"
          >
            {!isLogin && (
              <div>
                <label className="block text-[11px] font-medium text-gray-400 mb-1">
                  {t.fullNameLabel}
                </label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={t.fullNamePlaceholder}
                    className="w-full bg-[#0f0f13] border border-[#2d2d33] rounded-lg pl-9 pr-3 py-2 text-sm text-white placeholder:text-gray-600 focus:border-teal-500 outline-none transition"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-[11px] font-medium text-gray-400 mb-1">
                {t.emailLabel}
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t.emailPlaceholder}
                  required
                  className="w-full bg-[#0f0f13] border border-[#2d2d33] rounded-lg pl-9 pr-3 py-2 text-sm text-white placeholder:text-gray-600 focus:border-teal-500 outline-none transition"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-gray-400 mb-1">
                {t.passwordLabel}
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t.passwordPlaceholder}
                  required
                  className="w-full bg-[#0f0f13] border border-[#2d2d33] rounded-lg pl-9 pr-3 py-2 text-sm text-white placeholder:text-gray-600 focus:border-teal-500 outline-none transition"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-teal-600 hover:bg-teal-500 text-white font-medium py-2 rounded-lg transition-colors flex items-center justify-center mt-4 shadow-lg shadow-teal-500/20 disabled:opacity-50 text-sm transform hover:scale-[1.02]"
            >
              {loading ? t.loading : isLogin ? t.signIn : t.createAccount}{" "}
              {!loading && <ArrowRight className="w-4 h-4 ml-2" />}
            </button>
          </motion.form>
        ) : !confirmationResult ? (
          <motion.form
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            onSubmit={handleSendSms}
            className="space-y-3"
          >
            <div>
              <label className="block text-[11px] font-medium text-gray-400 mb-1">
                {t.fullNameLabel}
              </label>
              <div className="relative">
                <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t.fullNamePlaceholder}
                  className="w-full bg-[#0f0f13] border border-[#2d2d33] rounded-lg pl-9 pr-3 py-2 text-sm text-white placeholder:text-gray-600 focus:border-teal-500 outline-none transition"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-gray-400 mb-1">
                {t.phoneLabel}
              </label>
              <div className="relative">
                <Phone className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                <input
                  type="tel"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder={t.phonePlaceholder}
                  required
                  className="w-full bg-[#0f0f13] border border-[#2d2d33] rounded-lg pl-9 pr-3 py-2 text-sm text-white placeholder:text-gray-600 focus:border-teal-500 outline-none transition"
                />
              </div>
              <p className="text-[10px] text-gray-500 mt-1">{t.phoneHint}</p>
            </div>

            <button
              id="sign-in-button"
              type="submit"
              disabled={loading}
              className="w-full bg-teal-600 hover:bg-teal-500 text-white font-medium py-2 rounded-lg transition-colors flex items-center justify-center mt-4 shadow-lg shadow-teal-500/20 disabled:opacity-50 text-sm transform hover:scale-[1.02]"
            >
              {loading ? t.loading : t.sendSms}{" "}
              {!loading && <ArrowRight className="w-4 h-4 ml-2" />}
            </button>
          </motion.form>
        ) : (
          <motion.form
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            onSubmit={handleConfirmSms}
            className="space-y-3"
          >
            <div className="p-2.5 bg-teal-500/10 border border-teal-500/30 rounded-lg text-[11px] text-teal-200 text-center">
              {t.smsSentTo}{" "}
              <strong className="text-white block mt-0.5">{phoneNumber}</strong>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-gray-400 mb-1">
                {t.smsCodeLabel}
              </label>
              <div className="relative">
                <ShieldCheck className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={smsCode}
                  onChange={(e) => setSmsCode(e.target.value.replace(/\D/g, ""))}
                  placeholder={t.smsCodePlaceholder}
                  required
                  className="w-full bg-[#0f0f13] border border-[#2d2d33] rounded-lg pl-9 pr-3 py-2 text-sm tracking-widest text-white placeholder:text-gray-600 focus:border-teal-500 outline-none transition"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || smsCode.length < 4}
              className="w-full bg-teal-600 hover:bg-teal-500 text-white font-medium py-2 rounded-lg transition-colors flex items-center justify-center shadow-lg shadow-teal-500/20 disabled:opacity-50 text-sm"
            >
              {loading ? t.loading : t.verifySms}{" "}
              {!loading && <ArrowRight className="w-4 h-4 ml-2" />}
            </button>

            <div className="flex items-center justify-between text-[11px] pt-1">
              <button
                id="sign-in-button"
                type="button"
                disabled={loading}
                onClick={() => handleSendSms()}
                className="text-teal-400 hover:text-teal-300 transition disabled:opacity-50"
              >
                {t.resendSms}
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setConfirmationResult(null);
                  setSmsCode("");
                  setError(null);
                  resetPhoneRecaptcha("sign-in-button");
                }}
                className="text-gray-400 hover:text-white transition disabled:opacity-50"
              >
                {t.changePhone}
              </button>
            </div>
          </motion.form>
        )}

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.6 }}
          className="mt-4 text-center"
        >
          <button
            type="button"
            onClick={async () => {
              try {
                if (isRemixed || auth.isDummy) {
                  onComplete();
                  return;
                }
                setLoading(true);
                await signInAnonymously(auth);
                onComplete();
              } catch (err: any) {
                console.warn("Guest login fallback: ", err);
                if (
                  err.code === "auth/operation-not-allowed" ||
                  err.code === "auth/admin-restricted-operation"
                ) {
                  console.warn("Guest login disabled, continuing offline/local.");
                  onComplete();
                } else {
                  setError(err.message || t.errors.genericGuest);
                }
                setLoading(false);
              }
            }}
            disabled={loading}
            className="text-gray-400 hover:text-white transition font-medium text-xs mb-4"
          >
            {t.guestButton}
          </button>
        </motion.div>

        {authMethod === "email" && (
          <div className="text-center pt-4 border-t border-[#2d2d33]">
            <p className="text-xs text-gray-500">
              {isLogin ? t.noAccount : t.hasAccount}
              <button
                type="button"
                onClick={() => {
                  setIsLogin(!isLogin);
                  setError(null);
                }}
                className="text-teal-500 hover:text-teal-400 transition font-medium"
              >
                {isLogin ? t.signUpLink : t.signInLink}
              </button>
            </p>
          </div>
        )}
      </motion.div>
    </div>
  );
}
