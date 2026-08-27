import type { Metadata } from "next";
import { ConditionalSiteChrome } from "@/components/layout/ConditionalSiteChrome";
import { getPublicConfig } from "@/config/public-config";
import "./globals.css";

const publicConfig = getPublicConfig();

export const metadata: Metadata = {
  title: publicConfig.appName,
  description:
    "Fundacao tecnica local da Plataforma de Inteligencia Hospitalar.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body>
        <a className="skip-link" href="#conteudo-principal">
          Pular para o conteudo principal
        </a>
        <div className="site-shell">
          <ConditionalSiteChrome appName={publicConfig.appName}>
            {children}
          </ConditionalSiteChrome>
        </div>
      </body>
    </html>
  );
}
