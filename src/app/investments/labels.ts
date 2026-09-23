import type { AssetClass } from '../../domain/investments';

/** Display names for asset classes (shared by Investments and the dashboard). */
export const ASSET_CLASS_LABELS: Readonly<Record<AssetClass | 'unclassified', string>> = {
  stocks: 'Stocks', bonds: 'Bonds', cash: 'Cash', 'real-estate': 'Real estate', crypto: 'Crypto', other: 'Other', unclassified: 'Unclassified',
};
