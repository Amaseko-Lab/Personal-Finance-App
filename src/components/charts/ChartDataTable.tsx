/**
 * The exact, accessible table equivalent of a chart.
 *
 * Every chart in the application is backed by one of these (see
 * `src/viz/models.ts`): the SVG is never the sole representation. This renders
 * a real semantic `<table>` — `<caption>`, `<thead>`/`<tbody>`, `scope` for
 * both column and row headers, exact values, tabular numerals for financial
 * columns, and a visible `−` sign convention in the cell text itself (never
 * colour alone).
 *
 * One DOM serves desktop and small screens (no duplicated content); responsive
 * reflow lives in CSS only.
 */
import type { ReactElement } from 'react';
import type { ChartTableModel } from '../../viz/models';
import './charts.css';

export interface ChartDataTableProps {
  readonly table: ChartTableModel;
  readonly id: string;
  /** Visually hide the caption while keeping it announced. */
  readonly captionHidden?: boolean;
}

export function ChartDataTable({ table, id, captionHidden = false }: ChartDataTableProps): ReactElement {
  return (
    <table id={id} className="meridian-chart__table">
      <caption className={captionHidden ? 'meridian-chart__caption--hidden' : undefined}>
        {table.caption}
      </caption>
      <thead>
        <tr>
          {table.columns.map((column) => (
            <th
              key={column.id}
              scope="col"
              className={column.numeric ? 'meridian-chart__cell--numeric' : undefined}
            >
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.length === 0 ? (
          <tr>
            <td colSpan={table.columns.length} className="meridian-chart__empty-cell">
              {table.emptyMessage}
            </td>
          </tr>
        ) : (
          table.rows.map((row) => (
            <tr key={row.id}>
              {row.cells.map((cell, index) => {
                const column = table.columns[index]!;
                const className = column.numeric ? 'meridian-chart__cell--numeric' : undefined;
                if (index === 0) {
                  // The first cell is the row label → announce as a row header.
                  return <th key={column.id} scope="row" className={className}>{cell.text}</th>;
                }
                return <td key={column.id} className={className}>{cell.text}</td>;
              })}
            </tr>
          ))
        )}
      </tbody>
    </table>
  );
}