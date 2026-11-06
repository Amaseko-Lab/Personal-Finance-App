import { Link } from 'react-router';
import { EmptyState, InfoTip } from '../../components/ui';
import { useIsPhone } from '../shell/useIsPhone';
import './FirstRunWelcome.css';

const PRIVACY = 'Everything you enter stays on this device unless you choose to sync or use an AI provider.';

/** The same first step on Overview and Transactions; no facts are created here. On a phone the privacy line is short, with the full sentence behind an Info tap. */
export function FirstRunWelcome() {
  const phone = useIsPhone();
  return <EmptyState
    title="Welcome to Meridian"
    guidance={phone
      ? <div className="meridian-with-info"><span>Your data stays on this device.</span><InfoTip label="your data">{PRIVACY}</InfoTip></div>
      : PRIVACY}
    action={<div className="first-run-actions">
      <Link className="first-run-action first-run-action--primary" to="/transactions?setup=account">Set up an account</Link>
      <Link className="first-run-action" to="/transactions?setup=import">Import a statement</Link>
    </div>}
  />;
}

export function NoTransactionsState() {
  const phone = useIsPhone();
  return <EmptyState title="Your account is ready"
    {...(phone ? {} : { guidance: 'Record your first transaction to start building your overview.' })}
    action={<Link className="first-run-action first-run-action--primary" to="/add">Add your first transaction</Link>} />;
}
