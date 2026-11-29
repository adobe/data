// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Query, System } from "@adobe/ecs";
import { node } from "../../../../model/index.js";
import { closedLayers, expanded, focus, toggledFolds } from "../../model/index.js";
import { searchOf } from "./function.search-of.js";
import { viewOf } from "./function.view-of.js";

/**
 * Writes the view shown to the page's query as it changes: a new entry in the history where the folder shown alone
 * changed, so going back shows the one before, and in place of the current one otherwise.
 */
export const writeLocation: System = System.create({
    readonly: true,
    resources: { changed: [focus, expanded, closedLayers, toggledFolds] },
    lookup: { nodes: { query: Query.create({ with: [node] }) } },
}, ({ lookup, resources }) => {
    const shown = resources[focus];
    const view = {
        focus: shown === null ? null : lookup.nodes(shown)?.[node].id ?? null,
        expanded: [...resources[expanded]], closed: [...resources[closedLayers]], toggled: [...resources[toggledFolds]],
    };
    const { location, history } = globalThis;
    const search = searchOf(view, location.search);
    if (search === location.search) return;
    const url = `${location.pathname}${search}${location.hash}`;
    if (viewOf(search).focus !== viewOf(location.search).focus) history.pushState(history.state, "", url);
    else history.replaceState(history.state, "", url);
});
