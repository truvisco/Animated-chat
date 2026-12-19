export function LogoMark({ size = 30 }: { size?: number }) {
  return (
    <span className="logo-mark" style={{ width: size, height: size }} aria-hidden="true">
      <svg viewBox="0 0 32 32" fill="none">
        <path d="M8 22.5V10" stroke="#1a110a" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M16 23.5V7.5" stroke="#1a110a" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M24 21V13.5" stroke="#1a110a" strokeWidth="3.2" strokeLinecap="round" />
        <circle cx="24" cy="7.6" r="2.1" fill="#1a110a" />
      </svg>
    </span>
  );
}
