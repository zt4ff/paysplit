import Image from "next/image";
import Link from "next/link";

export const NAV_ITEMS = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "Transactions", href: null },
  { label: "Destination", href: "/destinations" },
  { label: "Split Rules", href: "/rules" },
] as const;

export function Icon({ name, size, className = "" }: { name: string; size: number; className?: string }) {
  return <Image src={`/dashboard/${name}.svg`} alt="" width={size} height={size} unoptimized className={`shrink-0 ${className}`} style={{ width: size, height: size }} />;
}

export default function AppHeader({ active, firstName }: { active: (typeof NAV_ITEMS)[number]["label"]; firstName: string }) {
  return (
    <header className="sticky top-0 z-[4] flex h-[63px] w-full shrink-0 items-center justify-between border-b border-[#e4e4e4] bg-white px-4 sm:px-9">
      <Link href="/dashboard" className="flex items-center gap-[9px] text-base font-medium lg:w-[216px]"><Icon name="logo" size={30} />Paysplit</Link>
      <nav aria-label="Main navigation" className="flex h-[62px] items-end overflow-x-auto">
        {NAV_ITEMS.map((item) => item.label === active
          ? <Link key={item.label} href={item.href ?? "#"} aria-current="page" className="whitespace-nowrap border-b-4 border-[#33a7f5] px-3 pb-[19px] pt-[23px] text-sm font-semibold leading-none">{item.label}</Link>
          : item.href
            ? <Link key={item.label} href={item.href} className="whitespace-nowrap px-3 pb-[23px] pt-[23px] text-sm leading-none transition-colors hover:text-[#33a7f5]">{item.label}</Link>
            : <span key={item.label} aria-disabled="true" title="Coming soon" className="hidden cursor-default whitespace-nowrap px-3 pb-[23px] pt-[23px] text-sm leading-none text-[#9a9a9a] md:block">{item.label}</span>)}
      </nav>
      <div className="flex items-center justify-end gap-3 lg:w-[216px]">
        <button type="button" aria-label="Search" className="hidden size-10 items-center justify-center rounded-xl border border-[#e4e4e4] transition-colors hover:bg-[#f9f9f9] sm:flex"><Icon name="search" size={20} /></button>
        <button type="button" aria-label="Notifications" className="hidden size-10 items-center justify-center rounded-xl border border-[#e4e4e4] transition-colors hover:bg-[#f9f9f9] sm:flex"><Icon name="notification" size={20} /></button>
        <button type="button" aria-label="Profile" className="flex h-10 items-center gap-2 rounded-xl border border-[#e4e4e4] px-3 text-sm transition-colors hover:bg-[#f9f9f9]">
          <span className="flex size-[23px] items-center justify-center rounded-full bg-[#eaf6ff] text-[11px] font-semibold text-[#33a7f5]">{(firstName || "P").slice(0, 1).toUpperCase()}</span>
          {firstName}
        </button>
      </div>
    </header>
  );
}
