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
        className="mb-4 flex items-center text-foreground"
        aria-label="Paradox home"
      >
        <Image
          src="/chaticons/paradox-original.png"
          alt="Paradox"
          width={38}
          height={38}
          className="h-[38px] w-[38px] rounded-[10px]"
          priority
        />
      </Link>

      <h1 className="text-[22px] font-semibold tracking-[-0.03em] text-foreground">
        {title}
      </h1>
      {description ? (
        <p className="mt-1.5 text-[13px] leading-5 text-muted-foreground">
          {description}
        </p>
      ) : null}

      <div className="mt-6">{children}</div>

      {footer ? (
        <div className="mt-6 text-center text-[13px] text-muted-foreground">
          {footer}
        </div>
      ) : null}
    </div>
  );
}
