export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Auth screens are dark-only: the .dark scope flips the design tokens for
  // this subtree regardless of the app theme.
  return (
    <main className="flex min-h-dvh items-center justify-center bg-zinc-950 px-4 py-10">
      <div className="dark w-full">{children}</div>
    </main>
  );
}
