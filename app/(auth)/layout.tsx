import Image from 'next/image';
import Link from 'next/link';

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Auth screens are dark-only: the .dark scope flips the design tokens for
  // this subtree regardless of the app theme.
  return (
    <main className="dark relative flex min-h-dvh items-center justify-center bg-background px-4 py-10 text-foreground">
      <Link
        href="/"
        className="absolute left-6 top-6 flex items-center gap-2 text-foreground"
        aria-label="Paradox home"
      >
        <Image
          src="/chaticons/paradox-original.png"
          alt=""
          width={32}
          height={32}
          className="h-8 w-8 rounded-[9px]"
          priority
        />
        <span className="text-[17px] font-semibold tracking-[-0.02em]">Paradox</span>
      </Link>
      <div className="w-full">{children}</div>
      <p className="absolute bottom-6 left-6 max-w-[220px] text-[13px] leading-5 text-muted-foreground">
        By continuing, you agree to the{' '}
        <span className="font-medium text-foreground">Terms</span> and{' '}
        <span className="font-medium text-foreground">Privacy policy</span>.
      </p>
    </main>
  );
}
