import React, { useState } from 'react';
import Logo from "../assets/logo.png";

const PAGE_BG =
  "linear-gradient(150deg, #d4efe8 0%, #b4e3d9 48%, #84cfc2 100%)";
const BORDER_BLUE = "#2E9FE6";
const BTN_BLUE = "#5B9BD5";
const LINK = "#2F80ED";

function LogoDisplay() {
  return (
    <div className="flex items-center gap-2 select-none">
      <img src={Logo} alt="Talk2Doc" className="h-7 w-7" />
      <span className="text-lg font-bold text-slate-800">Talk2Doc</span>
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.611 20.083H42V20H24v8h11.303c-1.649 4.657-6.08 8-11.303 8-6.627 0-12-5.373-12-12s5.373-12 12-12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 12.955 4 4 12.955 4 24s8.955 20 20 20 20-8.955 20-20c0-1.341-.138-2.65-.389-3.917z" />
      <path fill="#FF3D00" d="M6.306 14.691l6.571 4.819C14.655 15.108 18.961 12 24 12c3.059 0 5.842 1.154 7.961 3.039l5.657-5.657C34.046 6.053 29.268 4 24 4 16.318 4 9.656 8.337 6.306 14.691z" />
      <path fill="#4CAF50" d="M24 44c5.166 0 9.86-1.977 13.409-5.192l-6.19-5.238C29.211 35.091 26.715 36 24 36c-5.202 0-9.619-3.317-11.283-7.946l-6.522 5.025C9.505 39.556 16.227 44 24 44z" />
      <path fill="#1976D2" d="M43.611 20.083H42V20H24v8h11.303c-.792 2.237-2.231 4.166-4.087 5.571l6.19 5.238C36.971 39.205 44 34 44 24c0-1.341-.138-2.65-.389-3.917z" />
    </svg>
  );
}

const input =
  "w-full rounded-md border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-700 placeholder-gray-300 outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-100";

export default function PatientSignIn() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const handleSignIn = () => {
    // Wire up real authentication here
    alert("Signing in...");
  };

  return (
    <div
      className="relative flex min-h-screen w-full items-center justify-center px-4 py-16"
      style={{ background: PAGE_BG }}
    >
      {/* Brand logo, top-left over the gradient */}
      <div className="absolute left-5 top-5 sm:left-8 sm:top-6">
        <LogoDisplay />
      </div>

      {/* Sign in card */}
      <div
        className="w-full max-w-md rounded-xl bg-white p-7 shadow-lg sm:p-9"
        style={{ border: `2px solid ${BORDER_BLUE}` }}
      >
        <div className="text-center">
          <h1 className="text-3xl font-bold text-gray-900">Sign In</h1>
          <p className="mt-1.5 text-sm text-gray-400">
            Provide your credentials to log in to Talk2Doc
          </p>
        </div>

        {/* Continue with Google */}
        <button
          type="button"
          className="mt-6 flex w-full items-center justify-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium transition hover:bg-gray-50"
          style={{ color: LINK }}
        >
          <GoogleIcon />
          Continue with Google
        </button>

        {/* Divider */}
        <div className="my-5 flex items-center gap-3">
          <span className="h-px flex-1 bg-gray-200" />
          <span className="text-xs text-gray-400">Or continue with email</span>
          <span className="h-px flex-1 bg-gray-200" />
        </div>

        {/* Email */}
        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-1.5">Email</label>
          <input
            type="email"
            className={input}
            placeholder="your@gmail.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        {/* Password */}
        <div className="mt-4">
          <label className="block text-sm font-semibold text-gray-700 mb-1.5">Password</label>
          <input
            type="password"
            className={input}
            placeholder="enter password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <div className="mt-2 text-right">
          <a href="#" className="text-xs font-semibold hover:underline" style={{ color: LINK }}>
            Forgot Password?
          </a>
        </div>

        {/* Sign in */}
        <div className="mt-6 flex justify-center">
          <button
            type="button"
            onClick={handleSignIn}
            className="rounded-lg px-16 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 active:scale-95"
            style={{ backgroundColor: BTN_BLUE }}
          >
            Sign in
          </button>
        </div>

        <p className="mt-5 text-center text-sm text-gray-500">
          Don't have an account?{" "}
          <a href="#" className="font-semibold hover:underline" style={{ color: LINK }}>
            Register
          </a>
        </p>
      </div>
    </div>
  );
}