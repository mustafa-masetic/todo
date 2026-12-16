export function Logo() {
  return (
    <span className="logo" data-test-id="logo">
      <svg className="logo-mark" viewBox="-50 -50 100 100" width="24" height="24" aria-hidden="true">
        <path
          d="M-13.29,-32.38 A35 35 0 0 0 -11.97,32.89 L-6.84,18.79 A20 20 0 0 1 -7.28,-18.63 A13.5 13.5 0 0 1 -13.29,-32.38 Z"
          fill="currentColor"
        />
        <path
          d="M13.29,-32.38 A35 35 0 0 1 11.97,32.89 L6.84,18.79 A20 20 0 0 0 7.28,-18.63 A13.5 13.5 0 0 0 13.29,-32.38 Z"
          fill="currentColor"
        />
        <circle cx="0" cy="-30" r="8.5" style={{ fill: "var(--vg-dot,currentColor)" }} />
      </svg>
      <span className="logo-word">VerityGate</span>
      <span className="logo-product">tasks</span>
    </span>
  );
}
