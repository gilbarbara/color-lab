import { CheckIcon, PlusIcon, XIcon } from '@phosphor-icons/react';

import { MAX_COLORS } from '~/config/globals';
import useApp from '~/hooks/useApp';
import useGenerator from '~/hooks/useGenerator';
import useGeneratorStore from '~/hooks/useGeneratorStore';
import { trackEvent } from '~/utils/analytics';
import { hasDraftChanges } from '~/utils/generator';

import Button from '~/components/Button';

import type { ColorEntry } from '~/types';

interface DraftActionsProps {
  className?: string;
  original: ColorEntry;
  source: 'color' | 'scale';
}

export default function DraftActions(props: DraftActionsProps) {
  const { className, original, source } = props;
  const { addDraft, colorCount, discardDraft, replaceWithDraft } = useGenerator(
    'addDraft',
    'colorCount',
    'discardDraft',
    'replaceWithDraft',
  );
  // Selects the answer, not the draft, so a slider drag re-renders this only when it flips.
  const hasChanges = useGeneratorStore(state => {
    const draft = state.drafts[original.id];

    return !!draft && hasDraftChanges(original, draft, state.globalOptions);
  });
  const { requestColorScroll } = useApp('requestColorScroll');

  const handleReplace = () => {
    trackEvent(`${source}:draft_replace`);
    replaceWithDraft(original.id);
    requestColorScroll(original.id);
  };

  const handleAdd = () => {
    const id = addDraft(original.id);

    trackEvent(`${source}:draft_add`);

    if (id) requestColorScroll(id);
  };

  const handleDiscard = () => {
    trackEvent(`${source}:draft_discard`);
    discardDraft(original.id);
    requestColorScroll(original.id);
  };

  return (
    <div
      aria-label={`${original.name} draft actions`}
      className="flex items-center gap-2"
      role="group"
    >
      <Button
        aria-label={`Replace ${original.name} with its draft`}
        className={className}
        isDisabled={!hasChanges || original.isLocked}
        onPress={handleReplace}
        size="menu"
        startContent={<CheckIcon />}
        variant="flat"
      >
        Replace
      </Button>
      <Button
        aria-label={`Add ${original.name} draft to the palette`}
        className={className}
        isDisabled={colorCount >= MAX_COLORS}
        onPress={handleAdd}
        size="menu"
        startContent={<PlusIcon />}
        variant="flat"
      >
        Add
      </Button>
      <Button
        aria-label={`Discard ${original.name} draft`}
        className={className}
        onPress={handleDiscard}
        size="menu"
        startContent={<XIcon />}
        variant="light"
      >
        Discard
      </Button>
    </div>
  );
}
