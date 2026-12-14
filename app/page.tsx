import Image from "next/image";

function Mark() {
  return (
    <svg viewBox="0 0 30 30" aria-hidden="true" className="h-6 w-6 fill-[#33A7F5]">
      <path d="M4.2 10.3 10.3 4h11.5L7.5 18.3H4.2zM25.8 19.7 19.7 26H8.2l14.3-14.3h3.3z" />
    </svg>
  );
}

function Arrow() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-1">
      <path d="M3 10h13m-5-5 5 5-5 5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" />
    </svg>
  );
}

function AppleIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6 fill-white"><path d="M16.7 12.8c0-2 1.6-3 1.7-3.1a3.8 3.8 0 0 0-3-1.6c-1.3-.1-2.5.8-3.1.8s-1.6-.8-2.7-.8a4 4 0 0 0-3.4 2.1c-1.5 2.6-.4 6.5 1.1 8.6.7 1 1.5 2.1 2.5 2.1s1.4-.7 2.7-.7 1.7.7 2.8.7 1.8-1 2.5-2a9.6 9.6 0 0 0 1.2-2.5 3.6 3.6 0 0 1-2.3-3.6ZM14.6 6.7a3.8 3.8 0 0 0 .9-2.7 3.9 3.9 0 0 0-2.5 1.3 3.6 3.6 0 0 0-.9 2.6 3.2 3.2 0 0 0 2.5-1.2Z" /></svg>;
}

function PlayIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="h-6 w-6 fill-white"><path d="M4.8 3.8c-.4.3-.6.8-.6 1.5v13.4c0 .7.2 1.2.6 1.5l8-8.2-8-8.2ZM14 13l-2 2 5 3 2.8-1.6c.8-.5.8-1.3 0-1.8L14 11.7l-2-2 2 3.3ZM4.8 3.8 14 13l2.9-2.9-9-5.2c-1.1-.6-2.3-.8-3.1-1.1ZM4.8 20.2 14 11l2.9 2.9-9 5.2c-1.1.6-2.3.8-3.1 1.1Z" /></svg>;
}

function StoreBadge({ children, name }: { children: React.ReactNode; name: string }) {
  return (
    <a href="/signup" aria-label={`Get started on ${name}`} className="group inline-flex min-h-11 items-center gap-2 rounded-full bg-[#111] px-4 text-white transition duration-200 hover:bg-[#202326] hover:ring-1 hover:ring-[#33A7F5]/60 hover:shadow-[0_0_18px_rgba(51,167,245,0.16)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#33A7F5]">
      {children}
      <span className="flex flex-col leading-tight"><span className="text-[10px] text-white/65">Download on the</span><span className="text-sm">{name}</span></span>
    </a>
  );
}

export default function Home() {
  return (
    <main className="relative min-h-svh overflow-hidden bg-[#07090b] text-[#FAF9F6]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_18%_90%,rgba(4,74,108,0.58),transparent_48%),radial-gradient(ellipse_at_61%_55%,rgba(8,43,59,0.28),transparent_44%),linear-gradient(110deg,#050708_0%,#080b0d_58%,#111_100%)]" />

      <header className="relative z-20 mx-auto flex h-[84px] w-full items-center justify-between px-6 sm:px-10 lg:px-[4.8vw]">
        <a href="#top" aria-label="PaySplit home" className="flex items-center gap-2 text-sm font-medium text-white transition-opacity hover:opacity-75"><Mark />Paysplit</a>
        <nav aria-label="Main navigation" className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-8 text-sm text-white/90 md:flex lg:gap-11">
          <a href="#about" className="transition-colors hover:text-[#33A7F5]">About PaySplit</a>
          <a href="#blog" className="transition-colors hover:text-[#33A7F5]">Blog</a>
          <a href="#contact" className="transition-colors hover:text-[#33A7F5]">Contact</a>
        </nav>
        <div className="flex items-center gap-5 text-sm">
          <a href="/login" className="group hidden items-center text-white/90 transition-colors hover:text-[#33A7F5] sm:inline-flex">Login<Arrow /></a>
          <a href="/signup" className="group inline-flex min-h-11 items-center rounded-xl bg-[#33A7F5] px-4 text-sm text-white transition duration-200 hover:bg-[#1595e8] hover:shadow-[0_6px_24px_rgba(51,167,245,0.28)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">Get Started<Arrow /></a>
        </div>
      </header>

      <section id="top" className="relative h-[calc(100svh-84px)] min-h-[620px]">
        <div className="absolute inset-x-0 top-[21%] z-10 px-6 sm:px-10 lg:px-[3.9vw]">
          <div className="max-w-[610px]">
            <h1 className="text-[clamp(2.75rem,4.45vw,4rem)] font-normal leading-[0.96] tracking-[-0.045em] text-white">We automate<br />salary partitions<br />that ignite<br />financial clarity.</h1>
            <div className="mt-6 flex flex-wrap gap-2">
              <StoreBadge name="App Store"><AppleIcon /></StoreBadge>
              <StoreBadge name="Google play"><PlayIcon /></StoreBadge>
            </div>
          </div>
        </div>

        <div aria-hidden="true" className="pointer-events-none absolute right-[-5vw] top-[55%] z-[2] aspect-[3792/2303] w-[108vw] md:right-[11.2vw] md:top-[22.8%] md:h-[calc(100svh-290px)] md:w-auto">
          <Image src="/paysplit-laptop.png" alt="" fill priority className="object-contain" sizes="(max-width: 768px) 110vw, 70vw" />
          <div className="absolute left-[34.1%] top-[2%] h-[91.3%] w-[64.5%]">
            <Image src="/paysplit-dashboard-preview.png" alt="" fill className="object-contain" sizes="(max-width: 768px) 75vw, 46vw" />
          </div>
        </div>
        <Image src="/paysplit-floor-texture.png" alt="" aria-hidden="true" width={4096} height={955} className="pointer-events-none absolute -bottom-[26.7vh] left-[5.5vw] z-[3] h-[41.2vh] w-[111vw] max-w-none object-fill" sizes="111vw" />
      </section>
    </main>
  );
}
