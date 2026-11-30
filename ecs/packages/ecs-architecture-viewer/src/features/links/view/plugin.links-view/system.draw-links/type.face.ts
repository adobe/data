// © 2026 Adobe. MIT License. See /LICENSE for details.

/**
 * A side of a border links run alongside: a line down (`vertical`) or across, at `line`, from `from` to `to`, facing
 * the way links keep `clearance` off it; whether it pairs with a face across a narrow gap, links then keeping to the
 * gap's midline; the index of what it's a side of, `owner`; and whether it faces into its owner, `inner`.
 */
export type Face = {
    readonly vertical: boolean; readonly line: number; readonly from: number; readonly to: number; readonly facing: -1 | 1;
    readonly clearance: number; readonly pairs: boolean; readonly owner: number; readonly inner: boolean;
};
