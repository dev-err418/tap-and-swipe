"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowRight, CornerDownLeft, LayoutGrid } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";

const tools = [
  { id: "product", label: "Product pulse", href: process.env.NODE_ENV === "development" ? "/analytics" : "/", anchor: "#product-pulse" },
  { id: "meta-ads", label: "Meta ads", href: "/meta-ads", anchor: "#meta-ads" },
  { id: "content", label: "Content studio", href: "/content", anchor: "#content-studio" },
  { id: "reel-radar", label: "Reel radar", href: "/reel-radar", anchor: "#reel-radar" },
] as const;

const subscribe = () => () => {};
const shortcut = () => /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K";

export function DashboardTools({ current = "product" }: { current?: typeof tools[number]["id"] }) {
  const keys = useSyncExternalStore(subscribe, shortcut, () => "⌘ K");
  const [open, setOpen] = useState(false);
  const links = useRef<(HTMLAnchorElement | null)[]>([]);

  useEffect(() => {
    function toggle(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.shiftKey || event.altKey ||
          !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "k") return;
      if (event.target instanceof HTMLElement &&
          (event.target.isContentEditable || event.target.closest("input, textarea, select, [role=listbox]"))) return;
      event.preventDefault();
      setOpen(current => !current);
    }
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, []);

  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <Button variant="outline" size="sm" aria-keyshortcuts="Meta+K Control+K"
        className="pp-tools shadow-none gap-2 rounded-lg bg-card text-[13px] text-card-foreground">
        <LayoutGrid aria-hidden className="size-3.5 text-muted-foreground"/>
        Tools
        <Kbd aria-hidden className="ml-1 max-sm:hidden">{keys}</Kbd>
      </Button>
    </DialogTrigger>
    <DialogContent showCloseButton={false} aria-describedby={undefined}
      className="pp-frame gap-0 overflow-hidden bg-card p-0 text-card-foreground"
      onOpenAutoFocus={event => {
        event.preventDefault();
        links.current[tools.findIndex(tool => tool.id === current)]?.focus();
      }}>
      <DialogTitle className="px-5 pt-4 pb-1 text-xs font-medium text-muted-foreground">Tools</DialogTitle>
      <nav aria-label="Dashboard tools" className="max-h-[60dvh] overflow-y-auto p-2">
        {tools.map(({ id, label, href, anchor }, index) =>
          <DialogClose key={href} asChild>
            <a href={current === id ? anchor : href} aria-current={current === id ? "page" : undefined}
              ref={link => { links.current[index] = link; }}
              onKeyDown={event => {
                const last = tools.length - 1;
                const target = { ArrowDown: index === last ? 0 : index + 1,
                  ArrowUp: index === 0 ? last : index - 1, Home: 0, End: last }[event.key];
                if (target === undefined) return;
                event.preventDefault();
                links.current[target]?.focus();
              }}
              onPointerMove={event => {
                if (event.pointerType === "mouse" && document.activeElement !== event.currentTarget)
                  event.currentTarget.focus({preventScroll:true});
              }}
              className="pp-choice flex h-9 items-center gap-2 px-3 text-sm font-medium outline-none">
              <ArrowRight aria-hidden className="size-4 text-muted-foreground"/>
              {label}
            </a>
          </DialogClose>
        )}
      </nav>
      <div aria-hidden className="pp-foot">
        <Kbd><CornerDownLeft/></Kbd>
        Open tool
      </div>
    </DialogContent>
  </Dialog>;
}
