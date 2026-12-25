interface SettingToggleProps {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** A labelled on/off switch row; the label and the hint are read with the control. */
export function SettingToggle({ id, label, hint, checked, onChange }: SettingToggleProps) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <label htmlFor={id} className="text-sm font-medium text-foreground">{label}</label>
        <p id={`${id}-hint`} className="mt-1 text-xs text-muted-foreground">{hint}</p>
      </div>
      <label className="relative inline-flex min-h-11 shrink-0 cursor-pointer items-center">
        <input
          id={id}
          type="checkbox"
          role="switch"
          aria-describedby={`${id}-hint`}
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
          className="peer sr-only"
        />
        <div className="peer relative h-6 w-11 rounded-full border border-muted-foreground/60 bg-background transition-colors peer-focus-visible:ring-4 peer-focus-visible:ring-ring/40 peer-checked:border-primary peer-checked:bg-primary after:absolute after:top-1/2 after:h-4 after:w-4 after:-translate-y-1/2 after:rounded-full after:bg-muted-foreground after:content-[''] after:transition-transform after:start-[3px] peer-checked:ltr:after:translate-x-5 peer-checked:rtl:after:-translate-x-5 peer-checked:after:bg-primary-foreground" />
      </label>
    </div>
  );
}
