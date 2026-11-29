// Small inline icons (stroke = currentColor), so there is no icon library to load.
const S = ({ size = 18, children, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p}>
    {children}
  </svg>
);

export const Logo = ({ size = 34 }) => (
  <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="18.5" fill="none" stroke="var(--brass)" strokeWidth="2" />
    <path d="M12 26c0-8 6-14 16-14-1 9-6 15-14 15" fill="var(--basil)" />
    <path d="M12.5 27.5c3-4 6.5-7 11-9.5" stroke="var(--card)" strokeWidth="1.6" fill="none" strokeLinecap="round" />
  </svg>
);
export const Upload = (p) => <S {...p}><path d="M12 16V4" /><path d="m6 10 6-6 6 6" /><path d="M4 20h16" /></S>;
export const Sheet = (p) => <S {...p}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M4 9h16M4 15h16M10 3v18" /></S>;
export const Mail = (p) => <S {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></S>;
export const Bell = (p) => <S {...p}><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z" /><path d="M10 20a2 2 0 0 0 4 0" /></S>;
export const Chat = (p) => <S {...p}><path d="M4 5h16v11H9l-5 4z" /></S>;
export const Users = (p) => <S {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6" /></S>;
export const Shield = (p) => <S {...p}><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /><path d="m9 12 2 2 4-4" /></S>;
export const Clock = (p) => <S {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></S>;
export const Star = (p) => <S {...p}><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" /></S>;
export const Alert = (p) => <S {...p}><path d="M12 3 2 20h20z" /><path d="M12 10v4M12 17h.01" /></S>;
export const Check = (p) => <S {...p}><path d="m5 12 5 5 9-10" /></S>;
export const Download = (p) => <S {...p}><path d="M12 4v12" /><path d="m6 10 6 6 6-6" /><path d="M4 20h16" /></S>;
export const Arrow = (p) => <S {...p}><path d="M5 12h14M13 6l6 6-6 6" /></S>;
