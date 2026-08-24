export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Auth screens are dark-only: the .dark scope flips the design tokens for
  // this subtree regardless of the app theme.
  return (
    <main className="relative flex min-h-dvh items-center justify-center bg-background px-4 py-10">
      <div className="w-full">{children}</div>
      <p className="absolute bottom-6 left-6 text-[11px] leading-4 text-muted-foreground/70">
        By continuing, you agree to the{' '}
        <span className="font-medium text-muted-foreground">Terms</span> and{' '}
        <span className="font-medium text-muted-foreground">Privacy policy</span>.
      </p>
    </main>
  );
}
