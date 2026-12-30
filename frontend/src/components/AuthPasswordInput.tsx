"use client";

import { useState } from "react";

interface AuthPasswordInputProps {
  name: string;
  autoComplete: "current-password" | "new-password";
  placeholder?: string;
}

export default function AuthPasswordInput({
  name,
  autoComplete,
  placeholder,
}: AuthPasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="auth-password">
      <input
        className="auth-input auth-password-input"
        id={name}
        name={name}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        placeholder={placeholder}
        required
      />
      <button
        className="auth-toggle"
        type="button"
        aria-label={visible ? "Hide password" : "Show password"}
        onClick={() => setVisible((current) => !current)}
      >
        {visible ? "Hide" : "Show"}
      </button>
    </div>
  );
}
