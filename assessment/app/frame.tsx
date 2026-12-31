import { basePath } from './request'

export function Frame({ label, children, footer }: { label: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return <main className="shell">
    <header className="header">
      {/* The original Americana mark is served from this test's local assets. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={basePath + '/media/americana-logo.png'} className="brand" alt="Americana English" />
      <span className="header-label">{label}</span>
    </header>
    {children}
    <footer><span>Americana English</span>{footer}</footer>
  </main>
}
