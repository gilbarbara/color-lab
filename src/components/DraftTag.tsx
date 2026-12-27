import { cn } from '@heroui/react';

interface DraftTagProps {
  className?: string;
}

/** Marks a color as a draft. Deliberately colorless, so it can't skew the comparison next to it. */
export default function DraftTag({ className }: DraftTagProps) {
  return (
    <span
      className={cn(
        'shrink-0 px-2 py-0.5 border border-dashed border-foreground-500 rounded-md text-tiny font-medium text-foreground',
        className,
      )}
    >
      Draft
    </span>
  );
}
