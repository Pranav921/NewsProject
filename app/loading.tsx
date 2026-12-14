// Mirrors the homepage's main regions: header, filters, lead story, card grid and footer.
export default function Loading() {
  return (
    <div className="mx-auto flex min-h-screen w-full flex-1 animate-pulse flex-col gap-4 px-3 py-4 sm:px-6 sm:py-6 lg:px-7 2xl:px-8">
      <div className="-mx-3 -mt-4 flex min-h-[52px] items-center justify-between border-b border-[var(--border)] bg-white px-3 py-2 sm:-mx-6 sm:-mt-6 sm:px-6 lg:-mx-7 2xl:-mx-8">
        <div className="h-8 w-36 rounded-full bg-slate-100" />
        <div className="hidden h-10 w-72 rounded-xl bg-slate-100 md:block" />
      </div>

      <main aria-busy="true" aria-label="Loading headlines" className="space-y-4">
        <div className="grid grid-cols-2 gap-2 border-y border-[var(--border)] bg-white px-3 py-2.5 md:grid-cols-5">
          <div className="col-span-2 h-11 rounded-[8px] bg-slate-100 md:col-span-1" />
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-11 rounded-[8px] bg-slate-100" />
          ))}
        </div>

        <div className="hidden h-64 rounded-[12px] bg-[var(--hero-dark)] md:block" />

        <div className="grid gap-[10px] md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="rounded-[10px] border border-[var(--border)] bg-white p-4">
              <div className="h-3 w-24 rounded-full bg-slate-100" />
              <div className="mt-3 h-5 rounded-lg bg-slate-100" />
              <div className="mt-2 h-5 w-4/5 rounded-lg bg-slate-100" />
              <div className="mt-4 h-14 rounded-lg bg-slate-100" />
              <div className="mt-4 h-8 w-48 rounded-[6px] bg-slate-100" />
            </div>
          ))}
        </div>
      </main>

      <div className="h-24 rounded-[1.2rem] border border-slate-200 bg-white" />
    </div>
  );
}
