import { Money } from '../domain/money';

/**
 * Stage 1A app shell — deliberately minimal, just enough to prove the
 * Vite + React + TypeScript scaffold runs and that the domain Money primitive
 * is wired through. No styling, no navigation, no dashboard.
 */
export default function App() {
  const opening = Money.fromDecimalString('1000.00', 'USD');

  return (
    <main>
      <h1>Meridian</h1>
      <p>Stage 1A scaffold is running.</p>
      <p>
        Money primitive smoke: {opening.format('en-US')} from{' '}
        {opening.minorUnits.toString()} minor units.
      </p>
    </main>
  );
}