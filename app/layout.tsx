import type { Metadata, Viewport } from 'next'
import localFont from 'next/font/local'
import { JetBrains_Mono } from 'next/font/google'
import './globals.css'

const mono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '700', '800'],
  variable: '--font-mono-src',
  display: 'swap',
})

const upheaval = localFont({
  src: './fonts/upheavtt.ttf',
  variable: '--font-upheaval-src',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Cricllion: cricket trivia where rare answers score',
  description:
    'Seven cricket questions, twenty seconds each. The rarer your answer, the further it goes.',
}

export const viewport: Viewport = {
  themeColor: '#0b1020',
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${mono.variable} ${upheaval.variable}`}>
      <body>{children}</body>
    </html>
  )
}