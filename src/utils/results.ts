/** What a results strip under a device card shows. Pure data; see src/ui/results-panel.ts. */

export type ResultsRow =
  | { type: 'heading'; text: string }
  /** revealIndex: position in the frame's list of outlined elements; null = nothing to scroll to. */
  | { type: 'item'; label: string; detail: string; revealIndex: number | null }
  | { type: 'more'; count: number };

export interface ResultsContent {
  summary: string;
  tone: 'neutral' | 'warning' | 'error';
  rows: ResultsRow[];
}
