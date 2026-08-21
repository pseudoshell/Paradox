import Image from 'next/image';
import Link from 'next/link';

interface AuthShellProps {
  children?: React.ReactNode;
  description?: string;
  footer?: React.ReactNode;
  title: string;
}

export function AuthShell({
  children,
  description,
  footer,
  title,
}: AuthShellProps) {
  return (
    <div className="mx-auto w-full max-w-[300px]">
      <Link
        href="/"
        className="mb-12 flex items-center gap-2 text-foreground"
        aria-label="Paradox home"
      >
        <Image
          src="/chaticons/paradox-original.png"
          alt=""
          width={26}
          height={26}
          className="h-[26px] w-[26px] rounded-[8px]"
          priority
        />
        <span className="text-[15px] font-semibold tracking-[-0.02em]">Paradox</span>
      </Link>

      <h1 className="text-[22px] font-semibold tracking-[-0.03em] text-foreground">
        {title}
      </h1>
      {description ? (
        <p className="mt-1.5 text-[13px] leading-5 text-muted-foreground">
          {description}
        </p>
      ) : null}

      <div className="mt-7">{children}</div>

      {footer ? (
        <div className="mt-6 text-[13px] text-muted-foreground">
          {footer}
        </div>
      ) : null}
    </div>
  );
}
