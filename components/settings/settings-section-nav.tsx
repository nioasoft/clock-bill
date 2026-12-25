"use client";

import { useEffect, useRef, useState } from "react";

interface SettingsSectionNavItem {
  id: string;
  label: string;
}

interface SettingsSectionNavProps {
  ariaLabel: string;
  items: SettingsSectionNavItem[];
}

/** The section the reader is in: the last one whose top passed under the bar. */
function currentSection(ids: string[], barBottom: number): string | undefined {
  const atPageEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
  if (atPageEnd && window.scrollY > 0) {
    // The last sections may be too short to ever reach the bar.
    const target = window.location.hash.slice(1);
    return ids.includes(target) ? target : ids.at(-1);
  }
  const passed = ids.filter((id) => {
    const top = document.getElementById(id)?.getBoundingClientRect().top;
    return top !== undefined && top <= barBottom + 40;
  });
  return passed.at(-1) ?? ids[0];
}

/** Links to the sections of a tab. Stays on screen and marks the current one. */
export function SettingsSectionNav({ ariaLabel, items }: SettingsSectionNavProps) {
  const navRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const ids = items.map((item) => item.id).join(",");
  const [active, setActive] = useState<string | undefined>(items[0]?.id);

  useEffect(() => {
    const update = () => {
      const bottom = navRef.current?.getBoundingClientRect().bottom ?? 0;
      setActive(currentSection(ids.split(","), bottom));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    window.addEventListener("hashchange", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("hashchange", update);
    };
  }, [ids]);

  // Keep the marked link visible, moving only the bar and never the page.
  useEffect(() => {
    const track = trackRef.current;
    const link = track?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!track || !link) return;
    const [box, own] = [track.getBoundingClientRect(), link.getBoundingClientRect()];
    if (own.left < box.left) track.scrollBy({ left: own.left - box.left - 16 });
    else if (own.right > box.right) track.scrollBy({ left: own.right - box.right + 16 });
  }, [active]);

  return (
    <nav
      ref={navRef}
      aria-label={ariaLabel}
      className="sticky top-16 z-20 -mx-4 mb-6 border-y border-border bg-background px-4 py-1.5 sm:mx-0 sm:rounded-[var(--radius)] sm:border sm:px-1.5 lg:top-2"
    >
      <div ref={trackRef} className="flex max-w-full gap-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {items.map((item) => (
          <a
            key={item.id}
            href={`#${item.id}`}
            aria-current={item.id === active ? "true" : undefined}
            className={`inline-flex min-h-11 shrink-0 touch-manipulation items-center rounded-[calc(var(--radius)-2px)] px-3 py-2 text-sm font-medium transition-[background-color,color] hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
              item.id === active ? "bg-muted text-foreground" : "text-muted-foreground"
            }`}
          >
            {item.label}
          </a>
        ))}
      </div>
    </nav>
  );
}

export type { SettingsSectionNavItem };
