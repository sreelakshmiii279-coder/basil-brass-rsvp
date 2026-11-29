import { Fraunces, Inter } from 'next/font/google';
import './globals.css';
import { Logo } from './icons';

const serif = Fraunces({ subsets: ['latin'], variable: '--font-serif', weight: ['500', '600', '700'] });
const sans = Inter({ subsets: ['latin'], variable: '--font-sans' });

export const metadata = {
  title: 'Basil & Brass · RSVP Headcount',
  description: 'Upload a guest list; get a reliable headcount and dietary summary when the RSVP window closes.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${serif.variable} ${sans.variable}`}>
      <body>
        <header className="nav">
          <div className="wrap">
            <a href="/" className="brand">
              <Logo />
              <span className="brand-name">Basil <em>&amp;</em> Brass</span>
              <span className="brand-tag">RSVP headcount desk</span>
            </a>
            <nav className="nav-links">
              <a href="/#how" className="hide-sm">How it works</a>
              <a href="/#events">Events</a>
              <a href="/#upload">New event</a>
            </nav>
          </div>
        </header>
        <main className="wrap">{children}</main>
        <footer className="footer">
          <div className="wrap">
            <span>Basil &amp; Brass Events · Pune</span>
            <span>Talks to guests and the host only. The caterer is never contacted.</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
