// © 2026 Adobe. MIT License. See /LICENSE for details.
import { configureStore, createSlice } from "@reduxjs/toolkit";
import { legacy_createStore } from "redux";
import type { ParticleMove } from "../particle-move.js";
import { createParticles, positionsOf } from "./objects.js";

type Particles = ReturnType<typeof createParticles>;

/** A hand-written Redux reducer returning a new array with a spread copy of each moved particle: one dispatch per move. */
export const redux = (): ParticleMove => {
    const reducer = (state: Particles = [], action: { type: string; particles?: Particles }): Particles => {
        if (action.type === "load") return action.particles ?? [];
        if (action.type !== "move") return state;
        const next = new Array<Particles[number]>(state.length);
        for (let i = 0; i < state.length; i++) {
            const p = state[i]!;
            next[i] = p.visible && p.enabled
                ? { ...p, positionX: p.positionX + p.velocityX, positionY: p.positionY + p.velocityY, positionZ: p.positionZ + p.velocityZ }
                : p;
        }
        return next;
    };
    const store = legacy_createStore(reducer);
    return {
        setup: count => { store.dispatch({ type: "load", particles: createParticles(count) }); },
        move: () => { store.dispatch({ type: "move" }); },
        positions: () => positionsOf(store.getState()),
    };
};

/** Redux Toolkit as documented: a slice whose reducer mutates an Immer draft, development checks off. */
export const reduxToolkit = (): ParticleMove => {
    const slice = createSlice({
        name: "particles",
        initialState: [] as Particles,
        reducers: {
            load: (_state, action: { payload: Particles }) => action.payload,
            move: state => {
                for (let i = 0; i < state.length; i++) {
                    const p = state[i]!;
                    if (p.visible && p.enabled) {
                        p.positionX += p.velocityX;
                        p.positionY += p.velocityY;
                        p.positionZ += p.velocityZ;
                    }
                }
            },
        },
    });
    const store = configureStore({
        reducer: slice.reducer,
        middleware: getDefault => getDefault({ immutableCheck: false, serializableCheck: false }),
    });
    return {
        setup: count => { store.dispatch(slice.actions.load(createParticles(count))); },
        move: () => { store.dispatch(slice.actions.move()); },
        positions: () => positionsOf(store.getState()),
    };
};
