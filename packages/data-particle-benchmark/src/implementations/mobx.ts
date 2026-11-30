// © 2026 Adobe. MIT License. See /LICENSE for details.
import { observable, runInAction } from "mobx";
import { shuffle, type ParticleMove } from "../particle-move.js";
import { createParticles, positionsOf } from "./objects.js";

/** Each particle a MobX observable object, moved in one action. */
export const mobx = (options: { shuffled: boolean }): ParticleMove => {
    let particles: ReturnType<typeof createParticles> = [];
    return {
        setup: count => {
            particles = createParticles(count).map(p => observable(p));
            if (options.shuffled) shuffle(particles);
        },
        move: () => runInAction(() => {
            for (let i = 0; i < particles.length; i++) {
                const p = particles[i]!;
                if (p.visible && p.enabled) {
                    p.positionX += p.velocityX;
                    p.positionY += p.velocityY;
                    p.positionZ += p.velocityZ;
                }
            }
        }),
        positions: () => positionsOf(particles),
    };
};
