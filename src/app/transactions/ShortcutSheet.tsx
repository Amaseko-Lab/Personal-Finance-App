/**
 * The ledger's keyboard shortcut reference ("?"), with the switch that turns
 * single-key shortcuts off (WCAG 2.1.4). A modal `Dialog`: focus starts on the
 * switch's checkbox and returns to whatever opened it.
 */

import { useId, type ReactElement } from 'react';
import { Button, Checkbox, Dialog } from '../../components/ui';

const SHORTCUTS: readonly {
  readonly keys: readonly string[];
  /** How two keys combine: alternatives (" / ") or a chord (" + "). */
  readonly joiner?: string;
  readonly action: string;
}[] = [
  { keys: ['/'], action: 'Search the ledger' },
  { keys: ['n'], action: 'Add a transaction' },
  { keys: ['j', 'k'], joiner: ' / ', action: 'Next / previous row' },
  { keys: ['x'], action: 'Select or unselect the row' },
  { keys: ['e'], action: 'Edit the row (Enter on the row also edits)' },
  { keys: ['Delete'], action: 'Delete the row (Undo follows)' },
  { keys: ['Esc'], action: 'Clear the selection' },
  { keys: ['Ctrl', 'Z'], joiner: ' + ', action: 'Undo the last delete (⌘ + Z on a Mac)' },
  { keys: ['?'], action: 'Show these shortcuts' },
];

export interface ShortcutSheetProps {
  readonly open: boolean;
  readonly singleKey: boolean;
  readonly onSingleKeyChange: (enabled: boolean) => void;
  readonly onClose: () => void;
}

export function ShortcutSheet({ open, singleKey, onSingleKeyChange, onClose }: ShortcutSheetProps): ReactElement {
  const titleId = useId();
  return (
    <Dialog open={open} labelledBy={titleId} onDismiss={onClose}>
      <h2 id={titleId} className="meridian-dialog__title">
        Keyboard shortcuts
      </h2>
      <div className="meridian-dialog__body">
        <dl className="txn-shortcuts">
          {SHORTCUTS.map(({ keys, joiner = ' ', action }) => (
            <div key={action} className="txn-shortcuts__row">
              <dt>
                {keys.map((key, i) => (
                  <span key={key}>
                    {i > 0 && joiner}
                    <kbd>{key}</kbd>
                  </span>
                ))}
              </dt>
              <dd>{action}</dd>
            </div>
          ))}
        </dl>
        <Checkbox
          label="Single-key shortcuts"
          hint="Turn off if you use speech input or keys fire by accident. Esc, Delete and Ctrl+Z keep working."
          checked={singleKey}
          onChange={(event) => onSingleKeyChange(event.target.checked)}
        />
      </div>
      <div className="meridian-dialog__actions">
        <Button onClick={onClose}>Close</Button>
      </div>
    </Dialog>
  );
}
