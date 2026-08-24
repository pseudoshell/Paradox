export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Auth screens are dark-only: the .dark scope flips the design tokens for
  // this subtree regardless of the app theme.
  return (
    <main className="dark flex min-h-dvh items-center justify-center bg-background px-4 py-10">
      <div className="w-full">{children}</div>
    </main>
  );
}
