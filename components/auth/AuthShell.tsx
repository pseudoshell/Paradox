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
    <div className="w-full max-w-[420px]">
      <Link
        href="/"
        className="mx-auto mb-8 flex w-fit items-center gap-2.5 text-foreground"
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

      <section className="rounded-[24px] border border-foreground/[0.08] bg-background/90 p-6 shadow-[0_24px_80px_-32px_rgba(0,0,0,0.28)] backdrop-blur-xl sm:p-8">
        <div className="mb-7">
          <h1 className="text-2xl font-semibold tracking-[-0.035em] text-foreground">
            {title}
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {description}
          </p>
        </div>

        {children}

        {footer ? (
          <div className="mt-6 border-t border-foreground/[0.07] pt-5 text-center text-sm text-muted-foreground">
            {footer}
          </div>
        ) : null}
      </section>

      <p className="mt-6 text-center text-xs leading-5 text-muted-foreground/80">
        Your account keeps chats and generated work available across devices.
      </p>
    </div>
  );
}
