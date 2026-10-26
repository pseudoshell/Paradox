// Route segment config cannot live in a client page, and the nonce-based CSP
// needs a request-scoped document, so the segment opts out of prerendering here.
export const dynamic = 'force-dynamic';

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
