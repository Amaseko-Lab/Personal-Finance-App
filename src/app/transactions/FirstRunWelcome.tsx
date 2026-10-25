import { Link } from 'react-router';
import { EmptyState } from '../../components/ui';
import './FirstRunWelcome.css';

/** The same first step on Overview and Transactions; no facts are created here. */
export function FirstRunWelcome() {
  return <EmptyState
    title="Welcome to Meridian"
    guidance="Everything you enter stays on this device unless you choose to sync or use an AI provider."
    action={<div className="first-run-actions">
      <Link className="first-run-action first-run-action--primary" to="/transactions?setup=account">Set up an account</Link>
      <Link className="first-run-action" to="/transactions?setup=import">Import a statement</Link>
    </div>}
  />;
}

export function NoTransactionsState() {
  return <EmptyState title="Your account is ready"
    guidance="Record your first transaction to start building your overview."
    action={<Link className="first-run-action first-run-action--primary" to="/transactions" state={{ addTransaction: true }}>Add your first transaction</Link>} />;
}
