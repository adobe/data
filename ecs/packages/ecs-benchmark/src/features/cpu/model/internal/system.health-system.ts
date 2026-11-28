// © 2026 Adobe. MIT License. See /LICENSE for details.
import { Query, System } from "@adobe/ecs";
import { health, statusEffect } from "../../../../model/index.js";

/** `HealthSystem`: the dead respawn, the spawned come alive. */
export const healthSystem: System = System.create({ kernel: true, components: { query: Query.create({ with: [health] }) } }, row => {
    const value = row[health];
    if (value.hp <= 0 && value.status !== statusEffect.dead) row[health] = { hp: 0, maxhp: value.maxhp, status: statusEffect.dead };
    else if (value.status === statusEffect.dead && value.hp === 0) row[health] = { hp: value.maxhp, maxhp: value.maxhp, status: statusEffect.spawn };
    else if (value.hp >= value.maxhp && value.status !== statusEffect.alive) row[health] = { hp: value.maxhp, maxhp: value.maxhp, status: statusEffect.alive };
    else row[health] = { hp: value.hp, maxhp: value.maxhp, status: statusEffect.alive };
});
