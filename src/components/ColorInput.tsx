import { useDebounce, useSetState } from '@gilbarbara/hooks';
import { Input } from '@heroui/react';
import { type ColorMode } from '@transience/color-picker';
import { convertCSS, isValidColor, parseCSS } from 'colorizr';

import { INVALID_INPUT_DELAY_MS } from '~/config/ui';
import { formatOklch } from '~/utils/color';

import CopyCode from '~/components/CopyCode';

interface ColorInputProps {
  color: string;
  isReadOnly?: boolean;
  mode: ColorMode;
  name: string;
  onChange: (value: string) => void;
}

interface ColorInputState {
  editInput: string;
  isEditingInput: boolean;
  isSettled: boolean;
}

/** Returns the color to store, or null when the text isn't one we accept. */
function parseColorInput(value: string): string | null {
  const trimmed = value.trim();

  if (/^(?:[\da-f]{3}){1,2}$/i.test(trimmed)) {
    return `#${trimmed}`;
  }

  // Only accept 3/6-char hex (no RGBA) to avoid transparent colors
  if (/^#[\da-f]+$/i.test(trimmed) && trimmed.length !== 4 && trimmed.length !== 7) {
    return null;
  }

  if (!isValidColor(trimmed)) {
    return null;
  }

  // toOklch drops the alpha, so a transparent color would be stored as a solid one
  return (parseCSS(trimmed, 'oklch').alpha ?? 1) < 1 ? null : trimmed;
}

export default function ColorInput(props: ColorInputProps) {
  const { color, isReadOnly = false, mode, name, onChange } = props;
  const [{ editInput, isEditingInput, isSettled }, setState] = useSetState<ColorInputState>({
    editInput: '',
    isEditingInput: false,
    isSettled: false,
  });

  const isOklch = mode === 'oklch';
  const formatted = isOklch ? formatOklch(color) : convertCSS(color, 'hex');
  const display = isEditingInput ? editInput : formatted;
  const isInvalid =
    isEditingInput && isSettled && !!editInput.trim() && !parseColorInput(editInput);

  // Flag invalid text once typing pauses, not on every partial value along the way.
  useDebounce(() => setState({ isSettled: true }), INVALID_INPUT_DELAY_MS, [editInput]);

  const handleFocus = () => {
    setState({ isEditingInput: true, editInput: display, isSettled: false });
  };

  const handleBlur = () => {
    setState({ isEditingInput: false });
  };

  const handleChange = (value: string) => {
    const accepted = parseColorInput(value);
    const isBareHex = accepted === `#${value.trim()}`;

    setState({ editInput: isBareHex ? accepted : value, isSettled: false });

    if (accepted) {
      onChange(accepted);
    }
  };

  return (
    <Input
      aria-label={`Color value for ${name}`}
      classNames={{
        inputWrapper: 'h-8 min-h-8 px-2',
      }}
      endContent={
        <CopyCode
          className="data-[hover=true]:bg-transparent data-[hover=true]:text-foreground -mr-2"
          event="color:copy"
          format={isOklch ? 'OKLCH' : 'HEX'}
          name={name}
          value={formatted}
        />
      }
      isInvalid={isInvalid}
      isReadOnly={isReadOnly}
      onBlur={handleBlur}
      onFocus={handleFocus}
      onValueChange={handleChange}
      type="text"
      value={display}
      variant="bordered"
    />
  );
}
