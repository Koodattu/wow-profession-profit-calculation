/** The coin of the logo as a picture for places that take no component of the page. */
export default function CoinArt({ size }: { size: number }) {
  return <svg width={size} height={size} viewBox="0 0 32 32">
    <circle cx="16" cy="16" r="15" fill="#7a3f1d" />
    <circle cx="16" cy="15" r="14" fill="#d98a58" />
    <circle cx="16" cy="15" r="10.5" fill="none" stroke="#8c4a24" strokeWidth="1.5" />
    <path d="M20.2 11.2a5.6 5.6 0 1 0 0 7.6" fill="none" stroke="#5d2d12" strokeWidth="2.6" strokeLinecap="round" />
  </svg>;
}
