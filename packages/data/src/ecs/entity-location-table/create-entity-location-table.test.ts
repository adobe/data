// © 2026 Adobe. MIT License. See /LICENSE for details.
import { describe, it, expect } from 'vitest';
import { createEntityLocationTable, remapSerializedArchetypeIds } from './create-entity-location-table.js';
import { Entity } from '../entity/entity.js';
import { GENERATION_MASK, generationOf, toEntity, toLocalIndex } from '../entity/persistence-sharing.js';

describe('createEntityLocationTable', () => {
    it('should create entities with quadrant-encoded ids (quadrant 0)', () => {
        const table = createEntityLocationTable();

        const entity0 = table.create({ archetype: 1, row: 10 });
        const entity1 = table.create({ archetype: 2, row: 20 });
        const entity2 = table.create({ archetype: 3, row: 30 });

        // quadrant 0 packs local index n into id (n << 2): 0, 4, 8, …
        expect(entity0).toBe(0);
        expect(entity1).toBe(4);
        expect(entity2).toBe(8);
    });

    it('should store and retrieve entity locations correctly', () => {
        const table = createEntityLocationTable();

        const entity = table.create({ archetype: 42, row: 123 });
        const location = table.locate(entity);

        expect(location).toEqual({ archetype: 42, row: 123 });
    });

    it('should reuse deleted entity ids', () => {
        const table = createEntityLocationTable();

        const entity0 = table.create({ archetype: 1, row: 10 });
        const entity1 = table.create({ archetype: 2, row: 20 });
        const entity2 = table.create({ archetype: 3, row: 30 });

        // Delete entity1
        table.delete(entity1);

        // Create a new entity - should reuse entity1's slot at the next generation
        const entity3 = table.create({ archetype: 4, row: 40 });
        expect(toLocalIndex(entity3)).toBe(toLocalIndex(entity1));
        expect(generationOf(entity3)).toBe(generationOf(entity1) + 1);
        expect(table.locate(entity1)).toBeNull(); // the stale id no longer resolves

        // Verify the new entity's location
        const location = table.locate(entity3);
        expect(location).toEqual({ archetype: 4, row: 40 });
    });

    it('should reuse multiple deleted entities in LIFO order', () => {
        const table = createEntityLocationTable();

        // Create initial entities
        const entity0 = table.create({ archetype: 1, row: 10 });
        const entity1 = table.create({ archetype: 2, row: 20 });
        const entity2 = table.create({ archetype: 3, row: 30 });
        const entity3 = table.create({ archetype: 4, row: 40 });

        // Delete entities in sequence
        table.delete(entity1); // First deletion
        table.delete(entity2); // Second deletion
        table.delete(entity0); // Third deletion

        // Recreate entities - should get IDs in reverse deletion order
        const newEntity1 = table.create({ archetype: 5, row: 50 });
        expect(toLocalIndex(newEntity1)).toBe(toLocalIndex(entity0)); // Should get entity0's id (last deleted)
        expect(table.locate(newEntity1)).toEqual({ archetype: 5, row: 50 });

        const newEntity2 = table.create({ archetype: 6, row: 60 });
        expect(toLocalIndex(newEntity2)).toBe(toLocalIndex(entity2)); // Should get entity2's id (second-to-last deleted)
        expect(table.locate(newEntity2)).toEqual({ archetype: 6, row: 60 });

        const newEntity3 = table.create({ archetype: 7, row: 70 });
        expect(toLocalIndex(newEntity3)).toBe(toLocalIndex(entity1)); // Should get entity1's id (first deleted)
        expect(table.locate(newEntity3)).toEqual({ archetype: 7, row: 70 });

        // Creating one more should create a new ID since free list is empty
        const newEntity4 = table.create({ archetype: 8, row: 80 });
        expect(newEntity4).toBe(entity3 + 4); // fresh id: next local index in quadrant 0
        expect(table.locate(newEntity4)).toEqual({ archetype: 8, row: 80 });
    });

    it('should return invalid location for out of bounds or deleted entities', () => {
        const table = createEntityLocationTable();

        // Out of bounds
        const outOfBoundsLocation = table.locate(999);
        expect(outOfBoundsLocation).toEqual(null);

        // Deleted entity
        const entity = table.create({ archetype: 1, row: 10 });
        table.delete(entity);
        const deletedLocation = table.locate(entity);
        expect(deletedLocation).toBe(null);
    });

    it('should grow capacity when adding many entities', () => {
        const initialCapacity = 16;
        const table = createEntityLocationTable(initialCapacity);
        const entities: Entity[] = [];

        // Create more entities than initial capacity
        for (let i = 0; i < initialCapacity + 5; i++) {
            const entity = table.create({ archetype: i, row: i * 10 });
            entities.push(entity);
            // Verify entity was created in quadrant 0 and round-trips
            expect(entity & 0b11).toBe(0);
            const location = table.locate(entity);
            expect(location).toEqual({ archetype: i, row: i * 10 });
        }

        // Delete some entities that span across the initial capacity boundary
        table.delete(entities[initialCapacity - 1]);
        table.delete(entities[initialCapacity]);
        table.delete(entities[initialCapacity + 1]);

        // Create new entities and verify they reuse the deleted IDs
        const newEntity1 = table.create({ archetype: 100, row: 1000 });
        const newEntity2 = table.create({ archetype: 101, row: 1010 });
        const newEntity3 = table.create({ archetype: 102, row: 1020 });

        // Verify the entities were reused in LIFO order
        expect(toLocalIndex(newEntity1)).toBe(toLocalIndex(entities[initialCapacity + 1]));
        expect(toLocalIndex(newEntity2)).toBe(toLocalIndex(entities[initialCapacity]));
        expect(toLocalIndex(newEntity3)).toBe(toLocalIndex(entities[initialCapacity - 1]));

        // Verify their locations are correct
        expect(table.locate(newEntity1)).toEqual({ archetype: 100, row: 1000 });
        expect(table.locate(newEntity2)).toEqual({ archetype: 101, row: 1010 });
        expect(table.locate(newEntity3)).toEqual({ archetype: 102, row: 1020 });
    });

    it('should update entity locations correctly', () => {
        const table = createEntityLocationTable();

        // Create an initial entity
        const entity = table.create({ archetype: 1, row: 10 });
        expect(table.locate(entity)).toEqual({ archetype: 1, row: 10 });

        // Update the entity location
        table.update(entity, { archetype: 2, row: 20 });
        expect(table.locate(entity)).toEqual({ archetype: 2, row: 20 });

        // Update again to verify multiple updates work
        table.update(entity, { archetype: 3, row: 30 });
        expect(table.locate(entity)).toEqual({ archetype: 3, row: 30 });

        // Create another entity and verify the first one remains unchanged
        const entity2 = table.create({ archetype: 4, row: 40 });
        expect(table.locate(entity)).toEqual({ archetype: 3, row: 30 });
        expect(table.locate(entity2)).toEqual({ archetype: 4, row: 40 });
    });

    it("should return null when locating an id that was never created", () => {
        const table = createEntityLocationTable();
        expect(table.locate(400)).toBeNull();
    });
});

describe('quadrant-encoded entity location table', () => {
    it('packs the quadrant into each id (quadrant 1)', () => {
        const table = createEntityLocationTable(16, 1);

        const entity0 = table.create({ archetype: 1, row: 10 });
        const entity1 = table.create({ archetype: 2, row: 20 });
        const entity2 = table.create({ archetype: 3, row: 30 });

        // quadrant 1 packs local index n into id ((n << 2) | 1): 1, 5, 9, …
        expect(entity0).toBe(1);
        expect(entity1).toBe(5);
        expect(entity2).toBe(9);

        expect(table.locate(entity0)).toEqual({ archetype: 1, row: 10 });
        expect(table.locate(entity1)).toEqual({ archetype: 2, row: 20 });
        expect(table.locate(entity2)).toEqual({ archetype: 3, row: 30 });
    });

    it('keeps quadrant id-spaces disjoint under the & 0x3 mask', () => {
        for (const q of [0, 1, 2, 3]) {
            const table = createEntityLocationTable(16, q);
            const e = table.create({ archetype: 1, row: 0 });
            expect(e & 0b11).toBe(q);
        }
    });
});

describe('remapSerializedArchetypeIds', () => {
    it('throws naming entity index and archetype id when an occupied slot exceeds archetypeIdMap', () => {
        const table = createEntityLocationTable();
        table.create({ archetype: 0, row: 0 });
        table.create({ archetype: 5, row: 0 });
        const data = table.toData(true);

        expect(() => remapSerializedArchetypeIds(data, [2])).toThrow(
            /entity index 1.*archetype id 5/,
        );
    });

    it('ignores stale values beyond nextIndex left behind by reset', () => {
        const table = createEntityLocationTable();
        table.create({ archetype: 9, row: 0 });
        table.reset();
        const data = table.toData(true);

        expect(() => remapSerializedArchetypeIds(data, [0])).not.toThrow();
    });
});
describe('entity generations', () => {
    it('detects a stale id after its slot is reused', () => {
        const table = createEntityLocationTable();
        const stale = table.create({ archetype: 1, row: 0 });
        table.delete(stale);
        const reused = table.create({ archetype: 2, row: 0 });
        expect(reused).not.toBe(stale);
        expect(table.locate(stale)).toBeNull();
        expect(table.locate(reused)).toEqual({ archetype: 2, row: 0 });
        table.delete(stale); // a stale delete leaves the live occupant alone
        expect(table.locate(reused)).toEqual({ archetype: 2, row: 0 });
    });

    it('claim revives a deleted id on the next create', () => {
        const table = createEntityLocationTable();
        const a = table.create({ archetype: 1, row: 0 });
        const b = table.create({ archetype: 1, row: 1 });
        table.delete(a);
        table.delete(b);
        table.claim(a); // not the free-list head
        expect(table.create({ archetype: 3, row: 0 })).toBe(a);
        expect(toLocalIndex(table.create({ archetype: 3, row: 1 }))).toBe(toLocalIndex(b));
    });

    it('claim right after delete restores the generation the slot had', () => {
        const table = createEntityLocationTable();
        const a = table.create({ archetype: 1, row: 0 });
        table.delete(a);
        table.claim(a);
        expect(table.create({ archetype: 1, row: 0 })).toBe(a);
    });

    it('claim returns false and changes nothing for a slot in use', () => {
        const table = createEntityLocationTable();
        const a = table.create({ archetype: 1, row: 0 });
        expect(table.claim(a)).toBe(false);
        expect(table.locate(a)).toEqual({ archetype: 1, row: 0 });
        const b = table.create({ archetype: 1, row: 1 });
        expect(b).not.toBe(a);
        expect(toLocalIndex(b)).toBe(1);
    });

    it('reset leaves ids issued before it stale', () => {
        const table = createEntityLocationTable();
        const a = table.create({ archetype: 1, row: 0 });
        table.reset();
        const b = table.create({ archetype: 1, row: 0 });
        expect(toLocalIndex(b)).toBe(toLocalIndex(a));
        expect(table.locate(a)).toBeNull();
    });

    it('round-trips generations through toData/fromData', () => {
        const source = createEntityLocationTable();
        const a = source.create({ archetype: 1, row: 0 });
        source.delete(a);
        const live = source.create({ archetype: 1, row: 0 });
        const target = createEntityLocationTable();
        target.fromData(source.toData(true));
        expect(target.locate(live)).toEqual({ archetype: 1, row: 0 });
        expect(target.locate(a)).toBeNull();
    });

    it('retires a slot at the last generation instead of wrapping', () => {
        const table = createEntityLocationTable();
        table.claim(toEntity(0, 0, GENERATION_MASK - 1));
        const last = table.create({ archetype: 1, row: 0 });
        expect(generationOf(last)).toBe(GENERATION_MASK - 1);
        table.delete(last);
        const next = table.create({ archetype: 1, row: 1 });
        expect(toLocalIndex(next)).toBe(1); // slot 0 is never issued again
        expect(table.locate(last)).toBeNull();
        table.reset();
        expect(toLocalIndex(table.create({ archetype: 1, row: 0 }))).toBe(1);
    });

    it('loads a table stored without generations at generation 0, with free slots at 1', () => {
        const source = createEntityLocationTable();
        const kept = source.create({ archetype: 1, row: 0 });
        const deleted = source.create({ archetype: 1, row: 1 });
        source.delete(deleted);
        const { generations: _generations, ...stored } = source.toData(true) as Record<string, unknown>;
        const table = createEntityLocationTable();
        table.fromData(stored);
        expect(table.locate(kept)).toEqual({ archetype: 1, row: 0 });
        const reused = table.create({ archetype: 1, row: 1 });
        expect(reused).toBe(toEntity(toLocalIndex(deleted), 0, 1));
    });
});
