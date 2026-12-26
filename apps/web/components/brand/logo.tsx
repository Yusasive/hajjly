import Link from 'next/link';

/** Horizontal logo. Never narrower than 110px (brand guideline, "Give it room"). */
export function Logo({ reversed = false, width = 144 }: { reversed?: boolean; width?: number }) {
  return <img src={reversed ? '/brand/logo-reversed.svg' : '/brand/logo-colour.svg'} alt="Hajjly" width={width} height={Math.round((width * 114.2) / 450.4)} />;
}

export function LogoLink({ href = '/', ...logo }: { href?: string; reversed?: boolean; width?: number }) {
  return (
    <Link href={href} aria-label="Hajjly home" className="inline-flex min-h-11 items-center">
      <Logo {...logo} />
    </Link>
  );
}
