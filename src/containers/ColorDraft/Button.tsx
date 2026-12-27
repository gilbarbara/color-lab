import { cn } from '@heroui/react';
import { GitForkIcon } from '@phosphor-icons/react';

import useGenerator from '~/hooks/useGenerator';
import useScrollToColor from '~/hooks/useScrollToColor';
import { trackEvent } from '~/utils/analytics';

import Button from '~/components/Button';
import Tooltip from '~/components/Tooltip';

import type { ColorEntry } from '~/types';

interface DraftButtonProps {
  colorEntry: ColorEntry;
  hasDraft: boolean;
}

export default function DraftButton(props: DraftButtonProps) {
  const { colorEntry, hasDraft } = props;
  const { createDraft } = useGenerator('createDraft');
  const scrollToColor = useScrollToColor();

  const handlePress = () => {
    trackEvent('scale:draft', { created: !hasDraft });

    // Returns the existing draft when there is one, so this doubles as "go to draft".
    const id = createDraft(colorEntry.id);

    if (id) scrollToColor(id);
  };

  return (
    <Tooltip content={hasDraft ? 'Go to draft' : 'Create draft'}>
      <Button
        aria-label={
          hasDraft ? `Go to ${colorEntry.name} draft` : `Create draft of ${colorEntry.name}`
        }
        isIconOnly
        onPress={handlePress}
        size="menu"
        variant={hasDraft ? 'solid' : 'light'}
      >
        <GitForkIcon
          className={cn('text-lg rotate-180', {
            'text-foreground-500': !hasDraft,
          })}
        />
      </Button>
    </Tooltip>
  );
}
