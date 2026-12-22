import { useId, type ReactNode, type TextareaHTMLAttributes, type InputHTMLAttributes, type SelectHTMLAttributes } from 'react';
import { cx } from '@/lib/cx';

const CONTROL =
  'w-full rounded-[var(--radius-sm)] border border-[var(--color-line-strong)] bg-[var(--color-paper-raised)] px-3 text-[var(--color-ink)] ' +
  'placeholder:text-[var(--color-ink-muted)] transition-colors ' +
  'hover:border-[var(--color-ink-muted)] focus:border-[var(--color-pine)] focus:outline-none ' +
  'disabled:cursor-not-allowed disabled:bg-[var(--color-paper-sunken)] disabled:opacity-60';

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  optional?: boolean;
  children: (id: string, describedBy: string | undefined) => ReactNode;
  className?: string;
}

export function Field({ label, hint, error, optional, children, className }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = error ? errorId : hint ? hintId : undefined;

  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="flex items-baseline justify-between gap-2 text-[0.8125rem] font-medium">
        <span>{label}</span>
        {optional ? <span className="text-[0.6875rem] font-normal text-[var(--color-ink-muted)]">Optional</span> : null}
      </label>
      {children(id, describedBy)}
      {error ? (
        <p id={errorId} role="alert" className="text-[0.75rem] text-[var(--color-danger)]">
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-[0.75rem] text-[var(--color-ink-muted)]">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(CONTROL, 'h-9 text-sm', className)} {...rest} />;
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(CONTROL, 'resize-y py-2 text-sm leading-relaxed', className)} {...rest} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(CONTROL, 'h-9 text-sm', className)} {...rest}>
      {children}
    </select>
  );
}
