import './globals.css';

export const metadata = {
  title: 'Basil & Brass · RSVP Headcount',
  description: 'Upload a guest list; get a reliable headcount and dietary summary when the RSVP window closes.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        <div className="wrap">
          <header className="top">
            <h1><a href="/" style={{ color: 'inherit', textDecoration: 'none' }}>Basil <span>&amp;</span> Brass</a></h1>
            <p>RSVP headcount desk</p>
          </header>
          {children}
        </div>
      </body>
    </html>
  );
}
