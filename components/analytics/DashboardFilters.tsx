import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

type FilterProps = { items: string[]; value: string; choose: (value: string) => void; label: string };

export function Group({items, value, choose, label}: FilterProps) {
  return <ToggleGroup type="single" size="sm" spacing={0.5} aria-label={label} value={value}
    onValueChange={next => { if (next) choose(next); }}
    className="pp-options max-w-full flex-wrap">
    {items.map(item => <ToggleGroupItem key={item} value={item}
      className="pp-choice px-2.5 text-[13px] text-muted-foreground max-sm:px-1.5 max-sm:text-xs">
      {item}
    </ToggleGroupItem>)}
  </ToggleGroup>;
}

export function Picker({items, value, choose, label}: FilterProps) {
  return <Select value={value} onValueChange={choose}>
    <SelectTrigger aria-label={label} size="sm" className="rounded-lg border-border px-2.5 text-[13px] text-card-foreground shadow-none hover:bg-muted">
      <SelectValue>{value}</SelectValue>
    </SelectTrigger>
    <SelectContent align="start" className="pp-frame bg-card">
      {items.map(item => <SelectItem key={item} value={item} className="pp-choice h-9 text-[13px]">{item}</SelectItem>)}
    </SelectContent>
  </Select>;
}
