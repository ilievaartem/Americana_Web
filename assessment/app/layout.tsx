import type { Metadata } from 'next'
import './styles.css'

export const metadata: Metadata = {
  title: 'Тест рівня англійської | Americana',
  description: 'Адаптивний тест для орієнтовної оцінки рівня англійської.',
  robots: { index: false, follow: false },
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="uk"><body>{children}</body></html>
}
