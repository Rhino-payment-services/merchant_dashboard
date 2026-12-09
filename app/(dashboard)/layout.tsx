"use client";
import type { Metadata } from "next";
import Sidebar from "../components/Sidebar";
import Topbar from "../components/Topbar";
import { useState, useEffect } from 'react';
import MerchantAuthGuard from "@/components/auth/MerchantAuthGuard";
import { MerchantPaymentOtpDialog } from "@/components/auth/MerchantPaymentOtpDialog";
import { UserProfileProvider } from "./UserProfileProvider";
import { startTokenRefresh, stopTokenRefresh } from "@/lib/utils/token-refresh";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Prevent document/body scroll — only <main> should scroll inside the shell
  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
    };
  }, []);

  // Start token refresh when layout mounts
  useEffect(() => {
    startTokenRefresh();
    
    // Cleanup on unmount
    return () => {
      stopTokenRefresh();
    };
  }, []);

  const toggleMobileMenu = () => {
    setIsMobileMenuOpen(!isMobileMenuOpen);
  };

  const closeMobileMenu = () => {
    setIsMobileMenuOpen(false);
  };

  return (
    <MerchantAuthGuard>
      <UserProfileProvider>
        <MerchantPaymentOtpDialog />
        <div className="w-full h-screen max-h-screen flex bg-gray-50 overflow-hidden min-h-0">
          {/* Sidebar */}
          <Sidebar 
            isOpen={isMobileMenuOpen} 
            onClose={closeMobileMenu}
          />
          
          {/* Main Content Area — min-w-0 lets wide tables scroll instead of clipping */}
          <div className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden">
            {/* Fixed Topbar */}
            <div className="fixed top-0 left-0 md:left-56 right-0 z-20">
              <Topbar 
                onMenuToggle={toggleMobileMenu}
                isMenuOpen={isMobileMenuOpen}
              />
            </div>
            {/* Scrollable Content */}
            <main className="flex-1 overflow-y-auto overflow-x-hidden pt-16 px-0 md:px-0 bg-gray-50 min-h-0 min-w-0">
              {children}
            </main>
          </div>
        </div>
      </UserProfileProvider>
    </MerchantAuthGuard>
  );
}