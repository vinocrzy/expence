'use client';

import { AuthProvider } from "../context/AuthContext";
import { LocalFirstProvider } from "../context/LocalFirstContext";
import { ToastProvider } from "../context/ToastContext";
import IOSInstallPrompt from "@/components/IOSInstallPrompt";
import PiggyCelebration from "@/components/piggy/PiggyCelebration";

export default function Providers({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <LocalFirstProvider>
        <ToastProvider>
          {children}
          <IOSInstallPrompt />
          <PiggyCelebration />
        </ToastProvider>
      </LocalFirstProvider>
    </AuthProvider>
  );
}
