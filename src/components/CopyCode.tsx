import { cn } from '@heroui/react';
import { CopyIcon } from '@phosphor-icons/react';

import { trackEvent } from '~/utils/analytics';
import { copyToClipboard } from '~/utils/clipboard';

import Button from '~/components/Button';
import Tooltip from '~/components/Tooltip';

interface CopyCodeProps {
  className?: string;
  event: string;
  format?: 'HEX' | 'OKLCH';
  name: string;
  value: string;
}

export default function CopyCode(props: CopyCodeProps) {
  const { className, event, format = 'OKLCH', name, value } = props;
  const content = `Copy ${format} code`;

  const handleClickCopy = () => {
    copyToClipboard(value);
    trackEvent(event);
  };

  return (
    <Tooltip content={content}>
      <Button
        aria-label={`${content} for ${name}`}
        className={cn('text-lg text-foreground-500', className)}
        data-allow-inactive
        isIconOnly
        onPress={handleClickCopy}
        size="sm"
        variant="light"
      >
        <CopyIcon />
      </Button>
    </Tooltip>
  );
}
