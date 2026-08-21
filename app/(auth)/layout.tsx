export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-zinc-50 px-4 py-10 dark:bg-zinc-950">
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.42] dark:opacity-[0.16]"
        aria-hidden="true"
        style={{
          backgroundImage:
            'radial-gradient(circle at 1px 1px, hsl(var(--foreground) / 0.12) 1px, transparent 0)',
          backgroundSize: '24px 24px',
          maskImage: 'linear-gradient(to bottom, black, transparent 80%)',
        }}
      />
      <div
        className="pointer-events-none absolute left-1/2 top-[-220px] h-[500px] w-[700px] -translate-x-1/2 rounded-full bg-cyan-400/[0.09] blur-3xl dark:bg-cyan-400/[0.05]"
        aria-hidden="true"
      />
      <div className="relative z-10 w-full">{children}</div>
    </main>
  );
}
