import { Popover, PopoverContent, PopoverTrigger, useDisclosure } from '@heroui/react';

import useApp from '~/hooks/useApp';
import { trackEvent } from '~/utils/analytics';
import { isP3Supported } from '~/utils/gamut';

import Badge from '~/components/Badge';
import Button from '~/components/Button';
import Tooltip from '~/components/Tooltip';

import Gamut from './Gamut';
import Icon from './Icon';
import View from './View';

export default function PaletteDisplayMenu() {
  const { gamut } = useApp('gamut');
  const { isOpen, onClose, onOpen } = useDisclosure();

  const showBadge = gamut === 'srgb' && isP3Supported();

  const handleOpenChange = (open: boolean) => {
    if (open) {
      onOpen();
      trackEvent('app:display_menu');
    } else {
      onClose();
    }
  };

  return (
    <Popover
      backdrop="opaque"
      isNonModal={false}
      isOpen={isOpen}
      onOpenChange={handleOpenChange}
      placement="bottom-start"
      showArrow
    >
      <Tooltip content="Display Options" placement="bottom">
        <div className="max-w-fit">
          <PopoverTrigger>
            <Button
              aria-label={showBadge ? 'Display Options, SRGB active' : 'Display Options'}
              className="@max-2xl:button-menu-square"
              size="menu"
              startContent={
                <Badge color="warning" isInvisible={!showBadge}>
                  <Icon />
                </Badge>
              }
              variant="light"
            >
              <span className="hidden @2xl:inline">Display</span>
            </Button>
          </PopoverTrigger>
        </div>
      </Tooltip>
      <PopoverContent className="p-4">
        <div className="w-64 text-md" data-testid="DisplayMenu">
          <View onChange={onClose} />
          <Gamut onChange={onClose} />
        </div>
      </PopoverContent>
    </Popover>
  );
}
