// © 2026 Adobe. MIT License. See /LICENSE for details.
import { isEnabled, isVisible, shuffle, type ParticleMove } from "../particle-move.js";

type Particle = {
    color: number; mass: number;
    positionX: number; positionY: number; positionZ: number;
    velocityX: number; velocityY: number; velocityZ: number;
    visible?: true; enabled?: true;
};

export const createParticles = (count: number): Particle[] => {
    const particles: Particle[] = [];
    for (let i = 0; i < count; i++) {
        const particle: Particle = {
            color: 0xff00ff, mass: 10,
            positionX: i + 1, positionY: i + 1, positionZ: i + 1,
            velocityX: -i, velocityY: -i, velocityZ: -i,
        };
        if (isVisible(i)) particle.visible = true;
        if (isEnabled(i)) particle.enabled = true;
        particles.push(particle);
    }
    return particles;
};

export const positionsOf = (particles: readonly Particle[]): number[] => {
    const values: number[] = [];
    for (const p of particles) if (p.visible && p.enabled) values.push(p.positionX, p.positionY, p.positionZ);
    return values;
};

/** Plain mutable objects, scanned and filtered on flags; shuffled to scatter them in memory. */
export const vanilla = (options: { shuffled: boolean }): ParticleMove => {
    let particles: Particle[] = [];
    return {
        setup: count => { particles = createParticles(count); if (options.shuffled) shuffle(particles); },
        move: () => {
            for (let i = 0; i < particles.length; i++) {
                const p = particles[i]!;
                if (p.visible && p.enabled) {
                    p.positionX += p.velocityX;
                    p.positionY += p.velocityY;
                    p.positionZ += p.velocityZ;
                }
            }
        },
        positions: () => positionsOf(particles),
    };
};

/** Plain objects replaced by a spread copy on each move. */
export const immutable = (options: { shuffled: boolean }): ParticleMove => {
    let particles: Particle[] = [];
    return {
        setup: count => { particles = createParticles(count); if (options.shuffled) shuffle(particles); },
        move: () => {
            for (let i = 0; i < particles.length; i++) {
                const p = particles[i]!;
                if (p.visible && p.enabled) {
                    particles[i] = { ...p, positionX: p.positionX + p.velocityX, positionY: p.positionY + p.velocityY, positionZ: p.positionZ + p.velocityZ };
                }
            }
        },
        positions: () => positionsOf(particles),
    };
};
