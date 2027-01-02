/**
 * Shown when a page crashes, instead of React Router's developer error screen.
 * It uses no React hooks or shared components, so it still works if they are what failed.
 */
export function RouteErrorPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-white px-6 text-center">
      <h1 className="text-2xl font-extrabold text-ink">Something went wrong</h1>
      <p className="max-w-md text-sm font-semibold text-mute">
        This page didn’t load properly. Refresh it to continue. If it keeps
        happening, please contact support.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-pill bg-brand px-6 py-3 text-sm font-extrabold text-white transition hover:bg-brand-dark"
        >
          Refresh page
        </button>
        <a
          href="/"
          className="rounded-pill border-[1.5px] border-line px-6 py-3 text-sm font-extrabold text-ink"
        >
          Go to home page
        </a>
      </div>
    </main>
  );
}
