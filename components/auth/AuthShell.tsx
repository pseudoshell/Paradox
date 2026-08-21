import Image from 'next/image';
import Link from 'next/link';

interface AuthShellProps {
  children?: React.ReactNode;
  description: string;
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
    <div className="mx-auto w-full max-w-[400px]">
      <Link
        href="/"
        className="mx-auto mb-14 flex w-fit items-center gap-2.5 text-foreground"
        aria-label="Paradox home"
      >
        <Image
          src="/chaticons/paradox-original.png"
          alt=""
          width={32}
          height={32}
          className="h-8 w-8 rounded-[10px]"
          priority
        />
        <span className="text-[17px] font-semibold tracking-[-0.025em]">Paradox</span>
      </Link>

      <section>
        <div className="mb-8">
          <h1 className="text-[26px] font-semibold tracking-[-0.035em] text-foreground">
            {title}
          </h1>
          {description ? (
            <p className="mt-2.5 text-sm leading-6 text-muted-foreground">
              {description}
            </p>
          ) : null}
        </div>

        {children}

        {footer ? (
          <div className="mt-7 text-center text-sm text-muted-foreground">
            {footer}
          </div>
        ) : null}
      </section>

      <p className="mt-12 text-center text-xs leading-5 text-muted-foreground/80">
        Your account keeps chats and generated work available across devices.
      </p>
    </div>
  );
}
