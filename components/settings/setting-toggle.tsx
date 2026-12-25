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
        <div className="peer relative h-6 w-11 rounded-full bg-muted peer-focus:outline-none peer-focus:ring-4 peer-focus:ring-primary/30 peer-checked:bg-primary after:absolute after:top-1/2 after:h-5 after:w-5 after:-translate-y-1/2 after:rounded-full after:border after:border-border after:bg-card after:content-[''] after:transition-transform ltr:after:left-[2px] rtl:after:right-[2px] peer-checked:ltr:after:translate-x-full peer-checked:rtl:after:-translate-x-full peer-checked:after:border-primary-foreground" />
      </label>
    </div>
  );
}
