"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";
import { Sidebar } from "@/components/layout";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { useProfilStore } from "@/stores/profil";

interface AppShellProps {
  userName: string;
  userEmail: string;
  logoSociete: string | null;
  nomSociete: string | null;
  children: React.ReactNode;
}

export function AppShell({ userName, userEmail, logoSociete, nomSociete, children }: AppShellProps) {
  const setLogo = useProfilStore((s) => s.setLogo);
  const setNomSociete = useProfilStore((s) => s.setNomSociete);
  const [menuOuvert, setMenuOuvert] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    setLogo(logoSociete);
    setNomSociete(nomSociete);
  }, [logoSociete, nomSociete, setLogo, setNomSociete]);

  // Sécurité : ferme le tiroir à chaque changement de page
  useEffect(() => {
    setMenuOuvert(false);
  }, [pathname]);

  return (
    <div className="flex min-h-screen">
      {/* Sidebar desktop (masquée sur mobile) */}
      <Sidebar userName={userName} userEmail={userEmail} />

      {/* En-tête mobile avec bouton menu */}
      <header
        className="md:hidden fixed top-0 left-0 right-0 z-40 h-12 flex items-center gap-3 px-4"
        style={{ backgroundColor: "#004489" }}
      >
        <button
          onClick={() => setMenuOuvert(true)}
          aria-label="Ouvrir le menu"
          className="p-1 -ml-1 rounded-md text-white active:bg-[#003370]"
        >
          <Menu className="h-6 w-6" />
        </button>
        <h1 className="text-base font-bold tracking-tight text-white">CONDUC RAIL</h1>
      </header>

      {/* Tiroir de navigation mobile */}
      <Sheet open={menuOuvert} onOpenChange={setMenuOuvert}>
        <SheetContent side="left" className="p-0 w-72 border-r-0 [&>button]:text-white">
          <Sidebar
            userName={userName}
            userEmail={userEmail}
            className="h-full w-full"
            onNavigate={() => setMenuOuvert(false)}
          />
        </SheetContent>
      </Sheet>

      <main className="flex-1 md:ml-60 flex flex-col pt-12 md:pt-0 min-w-0">{children}</main>
    </div>
  );
}
