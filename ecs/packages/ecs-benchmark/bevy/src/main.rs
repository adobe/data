// © 2026 Adobe. MIT License. See /LICENSE for details.
//! The ecs_benchmark suite's scenarios on Bevy's ECS, timed as Google Benchmark times the suite's C++ libraries, written
//! as its JSON report of each benchmark's median.
//!
//!   ecs-benchmark-bevy --lane single|threads --sizes <a,b,…> --repetitions <n> --out <file> [--threads <n>]

use bevy_ecs::prelude::*;
use bevy_ecs::schedule::SingleThreadedExecutor;
use bevy_tasks::{ComputeTaskPool, TaskPoolBuilder};
use std::hint::black_box;
use std::time::{Duration, Instant};

// ---- The suite's components ----

/// `random_xoshiro128`, xoshiro128** 1.1, seeded as the suite seeds it.
#[derive(Clone, Copy)]
struct Random([u32; 4]);

impl Random {
    fn new(seed: u32) -> Self {
        Random([seed.wrapping_add(3), seed.wrapping_add(5), seed.wrapping_add(7), seed.wrapping_add(11)])
    }

    #[inline]
    fn next(&mut self) -> u32 {
        let s = &mut self.0;
        let result = s[1].wrapping_mul(5).rotate_left(7).wrapping_mul(9);
        let t = s[1] << 9;
        s[2] ^= s[0];
        s[3] ^= s[1];
        s[1] ^= s[2];
        s[0] ^= s[3];
        s[2] ^= t;
        s[3] = s[3].rotate_left(11);
        result
    }

    #[inline]
    fn range(&mut self, low: u32, high: u32) -> u32 {
        let r = high.wrapping_sub(low).wrapping_add(1);
        (self.next() % r).wrapping_add(low)
    }
}

#[derive(Component, Clone, Copy, Default)]
struct Position {
    x: f32,
    y: f32,
}

#[derive(Component, Clone, Copy)]
struct Velocity {
    x: f32,
    y: f32,
}

impl Default for Velocity {
    fn default() -> Self {
        Velocity { x: 1.0, y: 1.0 }
    }
}

#[derive(Component, Clone, Copy)]
struct Data {
    thingy: i32,
    dingy: f64,
    mingy: bool,
    seed: u32,
    rng: Random,
    numgy: u32,
}

impl Default for Data {
    fn default() -> Self {
        const DEFAULT_SEED: u32 = 340383;
        let mut rng = Random::new(DEFAULT_SEED);
        let numgy = rng.next();
        Data { thingy: 0, dingy: 0.0, mingy: false, seed: DEFAULT_SEED, rng, numgy }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum PlayerType {
    Npc,
    Monster,
    Hero,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum StatusEffect {
    Spawn,
    Dead,
    Alive,
}

#[derive(Component, Clone, Copy)]
struct Player {
    #[allow(dead_code)]
    rng: Random,
    kind: PlayerType,
}

#[derive(Component, Clone, Copy)]
struct Health {
    hp: i32,
    maxhp: i32,
    status: StatusEffect,
}

#[derive(Component, Clone, Copy, Default)]
struct Damage {
    atk: i32,
    def: i32,
}

#[derive(Component, Clone, Copy)]
struct Sprite {
    character: u8,
}

const FRAME_BUFFER_WIDTH: usize = 320;
const FRAME_BUFFER_HEIGHT: usize = 240;

#[derive(Resource)]
struct FrameBuffer(Vec<u8>);

impl FrameBuffer {
    #[inline]
    fn draw(&mut self, x: i32, y: i32, c: u8) {
        if y >= 0 && (y as usize) < FRAME_BUFFER_HEIGHT && x >= 0 && (x as usize) < FRAME_BUFFER_WIDTH {
            self.0[x as usize + y as usize * FRAME_BUFFER_WIDTH] = c;
        }
    }
}

/// Whether the row systems run their rows on the compute pool's threads, with `par_iter_mut`.
#[derive(Resource)]
struct Parallel(bool);

const TIME_DELTA: f32 = 1.0 / 60.0;

/// The seed of the `i`th player's generator: the suite seeds it from its address, this spreads seeds over 32 bits
/// as addresses are, as `src/model/function.player-seed.ts` does.
fn player_seed(i: usize) -> u32 {
    (i as u32).wrapping_add(1).wrapping_mul(0x9E37_79B9)
}

/// `HeroMonsterEntityFactory::setComponents`.
fn hero_monster(seed: u32, kind: Option<PlayerType>) -> (Position, Player, Health, Damage, Sprite) {
    let mut rng = Random::new(seed);
    let kind = kind.unwrap_or_else(|| match rng.range(1, 100) {
        rate if rate <= 3 => PlayerType::Npc,
        rate if rate <= 30 => PlayerType::Hero,
        _ => PlayerType::Monster,
    });
    let (maxhp, def, atk) = match kind {
        PlayerType::Hero => (rng.range(5, 15), rng.range(2, 6), rng.range(4, 10)),
        PlayerType::Monster => (rng.range(4, 12), rng.range(2, 8), rng.range(3, 9)),
        PlayerType::Npc => (rng.range(6, 12), rng.range(3, 8), 0),
    };
    let x = rng.range(0, 320 + 100) as f32 - 100.0;
    let y = rng.range(0, 240 + 100) as f32 - 100.0;
    (
        Position { x, y },
        Player { rng, kind },
        Health { hp: 0, maxhp: maxhp as i32, status: StatusEffect::Spawn },
        Damage { atk: atk as i32, def: def as i32 },
        Sprite { character: b'_' },
    )
}

// ---- The suite's systems ----

#[inline]
fn update_position(position: &mut Position, velocity: &Velocity) {
    position.x += velocity.x * TIME_DELTA;
    position.y += velocity.y * TIME_DELTA;
}

#[inline]
fn update_data(data: &mut Data) {
    data.thingy = (data.thingy + 1) % 1_000_000;
    data.dingy += 0.0001 * TIME_DELTA as f64;
    data.mingy = !data.mingy;
    data.numgy = data.rng.next();
}

#[inline]
fn update_more_complex(position: &Position, direction: &mut Velocity, data: &mut Data) {
    if data.thingy % 10 == 0 {
        if position.x > position.y {
            direction.x = data.rng.range(3, 19) as f32 - 10.0;
            direction.y = data.rng.range(0, 5) as f32;
        } else {
            direction.x = data.rng.range(0, 5) as f32;
            direction.y = data.rng.range(3, 19) as f32 - 10.0;
        }
    }
}

#[inline]
fn update_health(health: &mut Health) {
    if health.hp <= 0 && health.status != StatusEffect::Dead {
        health.hp = 0;
        health.status = StatusEffect::Dead;
    } else if health.status == StatusEffect::Dead && health.hp == 0 {
        health.hp = health.maxhp;
        health.status = StatusEffect::Spawn;
    } else if health.hp >= health.maxhp && health.status != StatusEffect::Alive {
        health.hp = health.maxhp;
        health.status = StatusEffect::Alive;
    } else {
        health.status = StatusEffect::Alive;
    }
}

#[inline]
fn update_damage(health: &mut Health, damage: &Damage) {
    let total = damage.atk - damage.def;
    if health.hp > 0 && total > 0 {
        health.hp = (health.hp - total).max(0);
    }
}

#[inline]
fn update_sprite(sprite: &mut Sprite, player: &Player, health: &Health) {
    sprite.character = match health.status {
        StatusEffect::Alive => match player.kind {
            PlayerType::Hero => b'@',
            PlayerType::Monster => b'k',
            PlayerType::Npc => b'h',
        },
        StatusEffect::Dead => b'|',
        StatusEffect::Spawn => b'_',
    };
}

fn movement_system(mut query: Query<(&mut Position, &Velocity)>, parallel: Res<Parallel>) {
    if parallel.0 {
        query.par_iter_mut().for_each(|(mut position, velocity)| update_position(&mut position, velocity));
    } else {
        for (mut position, velocity) in &mut query {
            update_position(&mut position, velocity);
        }
    }
}

fn data_system(mut query: Query<&mut Data>, parallel: Res<Parallel>) {
    if parallel.0 {
        query.par_iter_mut().for_each(|mut data| update_data(&mut data));
    } else {
        for mut data in &mut query {
            update_data(&mut data);
        }
    }
}

fn more_complex_system(mut query: Query<(&Position, &mut Velocity, &mut Data)>, parallel: Res<Parallel>) {
    if parallel.0 {
        query.par_iter_mut().for_each(|(position, mut direction, mut data)| update_more_complex(position, &mut direction, &mut data));
    } else {
        for (position, mut direction, mut data) in &mut query {
            update_more_complex(position, &mut direction, &mut data);
        }
    }
}

fn health_system(mut query: Query<&mut Health>, parallel: Res<Parallel>) {
    if parallel.0 {
        query.par_iter_mut().for_each(|mut health| update_health(&mut health));
    } else {
        for mut health in &mut query {
            update_health(&mut health);
        }
    }
}

fn damage_system(mut query: Query<(&mut Health, &Damage)>, parallel: Res<Parallel>) {
    if parallel.0 {
        query.par_iter_mut().for_each(|(mut health, damage)| update_damage(&mut health, damage));
    } else {
        for (mut health, damage) in &mut query {
            update_damage(&mut health, damage);
        }
    }
}

fn sprite_system(mut query: Query<(&mut Sprite, &Player, &Health)>, parallel: Res<Parallel>) {
    if parallel.0 {
        query.par_iter_mut().for_each(|(mut sprite, player, health)| update_sprite(&mut sprite, player, health));
    } else {
        for (mut sprite, player, health) in &mut query {
            update_sprite(&mut sprite, player, health);
        }
    }
}

/// On one thread on every lane, as the C++ libraries keep it: cores writing the frame buffer at once contend for it.
fn render_system(query: Query<(&Position, &Sprite)>, mut frame_buffer: ResMut<FrameBuffer>) {
    for (position, sprite) in &query {
        frame_buffer.draw(position.x as i32, position.y as i32, sprite.character);
    }
}

// ---- The suite's applications and entities ----

/// `Application`: a world and its systems, run in the suite's order, one after another, each over its rows.
struct App {
    world: World,
    schedule: Schedule,
}

impl App {
    fn new(complex: bool, parallel: bool) -> Self {
        let mut world = World::new();
        world.insert_resource(FrameBuffer(vec![0; FRAME_BUFFER_WIDTH * FRAME_BUFFER_HEIGHT]));
        world.insert_resource(Parallel(parallel));
        let mut schedule = Schedule::default();
        schedule.set_executor(SingleThreadedExecutor::default());
        if complex {
            schedule.add_systems((movement_system, data_system, more_complex_system, health_system, damage_system, sprite_system, render_system).chain());
        } else {
            schedule.add_systems((movement_system, data_system).chain());
        }
        schedule.initialize(&mut world).expect("the schedule initializes");
        App { world, schedule }
    }

    #[inline]
    fn update(&mut self) {
        self.schedule.run(&mut self.world);
    }
}

/// `EntityFactory::create`: components one, two and three.
fn create(world: &mut World) -> Entity {
    world.spawn((Position::default(), Velocity::default(), Data::default())).id()
}

/// `EntityFactory::createMinimal`: components one and two.
fn create_minimal(world: &mut World) -> Entity {
    world.spawn((Position::default(), Velocity::default())).id()
}

/// `HeroMonsterEntityFactory::addComponents` and `initComponents`.
fn add_hero_monster(world: &mut World, entity: Entity, seed: u32, kind: Option<PlayerType>) {
    world.entity_mut(entity).insert(hero_monster(seed, kind));
}

/// `BM_SystemsUpdate`'s entities: each with components one, two and three, and a random hero, monster or NPC.
fn systems_entities(app: &mut App, count: usize) {
    let entities: Vec<Entity> = (0..count).map(|_| create(&mut app.world)).collect();
    for (i, entity) in entities.into_iter().enumerate() {
        add_hero_monster(&mut app.world, entity, player_seed(i), None);
    }
}

/// `BM_SystemsUpdateMixedEntities`'s entities: `createEntitiesWithMixedComponents`, then heroes and monsters of some.
fn mixed_entities(app: &mut App, count: usize) {
    let world = &mut app.world;
    let mut entities = Vec::with_capacity(count);
    let mut j = 0;
    for i in 0..count {
        let entity = create(world);
        entities.push(entity);
        if count < 100 || (i >= 2 * count / 4 && i <= 3 * count / 4) {
            if count < 100 || j % 10 == 0 {
                if i % 7 == 0 {
                    world.entity_mut(entity).remove::<Position>();
                }
                if i % 11 == 0 {
                    world.entity_mut(entity).remove::<Velocity>();
                }
                if i % 13 == 0 {
                    world.entity_mut(entity).remove::<Data>();
                }
            }
            j += 1;
        }
    }
    let mut j = 0;
    for (i, &entity) in entities.iter().enumerate() {
        if (count < 100 && i == 0) || count >= 100 || i >= count / 8 {
            if (count < 100 && i == 0) || count >= 100 || j % 2 == 0 {
                let seed = player_seed(i);
                if i == 0 {
                    add_hero_monster(world, entity, seed, Some(PlayerType::Hero));
                } else if i % 6 == 0 {
                    add_hero_monster(world, entity, seed, None);
                } else if i % 4 == 0 {
                    add_hero_monster(world, entity, seed, Some(PlayerType::Hero));
                } else if i % 2 == 0 {
                    add_hero_monster(world, entity, seed, Some(PlayerType::Monster));
                }
            }
            j += 1;
        }
    }
}

// ---- The benchmarks, each timing `iterations` of its loop as Google Benchmark's state loop does ----

type Benchmark = fn(usize, u64, bool) -> Duration;

fn frames(complex: bool, mixed: bool, count: usize, iterations: u64, parallel: bool) -> Duration {
    let mut app = App::new(complex, parallel);
    if mixed {
        mixed_entities(&mut app, count);
    } else {
        systems_entities(&mut app, count);
    }
    let start = Instant::now();
    for _ in 0..iterations {
        app.update();
    }
    start.elapsed()
}

fn systems_update(count: usize, iterations: u64, parallel: bool) -> Duration {
    frames(false, false, count, iterations, parallel)
}

fn systems_update_mixed(count: usize, iterations: u64, parallel: bool) -> Duration {
    frames(false, true, count, iterations, parallel)
}

fn complex_systems_update(count: usize, iterations: u64, parallel: bool) -> Duration {
    frames(true, false, count, iterations, parallel)
}

fn complex_systems_update_mixed(count: usize, iterations: u64, parallel: bool) -> Duration {
    frames(true, true, count, iterations, parallel)
}

/// Each iteration a new world, made untimed, as the suite makes a new registry; its drop ends the timed part, as the
/// registry's destructor runs at the end of the suite's iteration.
fn create_entities(count: usize, iterations: u64, _: bool) -> Duration {
    let mut total = Duration::ZERO;
    for _ in 0..iterations {
        let mut world = World::new();
        let start = Instant::now();
        for _ in 0..count {
            create_minimal(&mut world);
        }
        drop(world);
        total += start.elapsed();
    }
    total
}

fn destroy_entities(count: usize, iterations: u64, _: bool) -> Duration {
    let mut total = Duration::ZERO;
    for _ in 0..iterations {
        let mut world = World::new();
        let entities: Vec<Entity> = (0..count).map(|_| create_minimal(&mut world)).collect();
        let start = Instant::now();
        for &entity in &entities {
            world.despawn(entity);
        }
        drop(world);
        total += start.elapsed();
    }
    total
}

/// Checked gets: `get` is `None` where the entity is dead or lacks the component; one field of each is read into a sum
/// kept with `black_box`, as the suite's patched gets do. Two and three components find the entity once, with
/// `get_entity`, and get each from its `EntityRef`.
fn unpack_one(count: usize, iterations: u64, _: bool) -> Duration {
    let mut world = World::new();
    let entities: Vec<Entity> = (0..count).map(|_| create_minimal(&mut world)).collect();
    let start = Instant::now();
    for _ in 0..iterations {
        let mut sum = 0.0f64;
        for &entity in &entities {
            if let Some(one) = world.get::<Position>(entity) {
                sum += f64::from(one.x);
            }
        }
        black_box(sum);
    }
    start.elapsed()
}

fn unpack_two(count: usize, iterations: u64, _: bool) -> Duration {
    let mut world = World::new();
    let entities: Vec<Entity> = (0..count).map(|_| create_minimal(&mut world)).collect();
    let start = Instant::now();
    for _ in 0..iterations {
        let mut sum = 0.0f64;
        for &entity in &entities {
            if let Ok(found) = world.get_entity(entity) {
                if let Some(one) = found.get::<Position>() {
                    sum += f64::from(one.x);
                }
                if let Some(two) = found.get::<Velocity>() {
                    sum += f64::from(two.x);
                }
            }
        }
        black_box(sum);
    }
    start.elapsed()
}

/// `createEntitiesWithHalfComponents`: every other entity has component three, and only those are kept to get.
fn unpack_three(count: usize, iterations: u64, _: bool) -> Duration {
    let mut world = World::new();
    let mut entities = Vec::with_capacity(count);
    for i in 0..count {
        if i % 2 == 0 {
            entities.push(create(&mut world));
        } else {
            create_minimal(&mut world);
        }
    }
    let start = Instant::now();
    for _ in 0..iterations {
        let mut sum = 0.0f64;
        for &entity in &entities {
            if let Ok(found) = world.get_entity(entity) {
                if let Some(one) = found.get::<Position>() {
                    sum += f64::from(one.x);
                }
                if let Some(two) = found.get::<Velocity>() {
                    sum += f64::from(two.x);
                }
                if let Some(three) = found.get::<Data>() {
                    sum += f64::from(three.seed);
                }
            }
        }
        black_box(sum);
    }
    start.elapsed()
}

fn remove_add_component(count: usize, iterations: u64, _: bool) -> Duration {
    let mut world = World::new();
    let entities: Vec<Entity> = (0..count).map(|_| create_minimal(&mut world)).collect();
    let start = Instant::now();
    for _ in 0..iterations {
        for &entity in &entities {
            let mut entity = world.entity_mut(entity);
            entity.remove::<Position>();
            entity.insert(Position::default());
        }
    }
    start.elapsed()
}

/// The sum of `x + y` of each `Position` changed since the system last ran.
#[derive(Resource, Default)]
struct ChangedSum(f64);

fn sum_changed(query: Query<&Position, Changed<Position>>, mut sum: ResMut<ChangedSum>) {
    sum.0 = query.iter().map(|position| f64::from(position.x) + f64::from(position.y)).sum();
}

/// `BM_ChangedComponents`: each frame sets the `Position` of a different 1/128 of the entities, those whose index's low
/// seven bits are the frame's, to `{frame & 1023, index}` through `get_mut`, then a system filtered by `Changed<Position>` sums
/// `x + y` of the positions changed since it last ran. Its first run, untimed, takes in the positions as spawned.
fn changed_components(count: usize, iterations: u64, _: bool) -> Duration {
    let mut world = World::new();
    let entities: Vec<Entity> = (0..count).map(|_| create_minimal(&mut world)).collect();
    world.init_resource::<ChangedSum>();
    let mut schedule = Schedule::default();
    schedule.set_executor(SingleThreadedExecutor::default());
    schedule.add_systems(sum_changed);
    schedule.run(&mut world);
    let start = Instant::now();
    for frame in 0..iterations as usize {
        for j in (frame & 127..count).step_by(128) {
            if let Some(mut position) = world.get_mut::<Position>(entities[j]) {
                *position = Position { x: (frame & 1023) as f32, y: j as f32 };
            }
        }
        schedule.run(&mut world);
        black_box(world.resource::<ChangedSum>().0);
    }
    let elapsed = start.elapsed();
    let last = iterations as usize - 1;
    let expected: f64 = (last & 127..count).step_by(128).map(|j| ((last & 1023) + j) as f64).sum();
    assert_eq!(world.resource::<ChangedSum>().0, expected, "the last frame sums exactly the positions it changed");
    elapsed
}

const FRAME_BENCHMARKS: [(&str, Benchmark); 4] = [
    ("BM_SystemsUpdate", systems_update),
    ("BM_SystemsUpdateMixedEntities", systems_update_mixed),
    ("BM_ComplexSystemsUpdate", complex_systems_update),
    ("BM_ComplexSystemsUpdateMixedEntities", complex_systems_update_mixed),
];

const ENTITY_BENCHMARKS: [(&str, Benchmark); 7] = [
    ("BM_CreateEntities", create_entities),
    ("BM_DestroyEntities", destroy_entities),
    ("BM_UnpackOneComponent", unpack_one),
    ("BM_UnpackTwoComponents", unpack_two),
    ("BM_UnpackThreeComponents", unpack_three),
    ("BM_RemoveAddComponent", remove_add_component),
    ("BM_ChangedComponents", changed_components),
];

// ---- Google Benchmark's timing ----

const MIN_TIME: f64 = 0.5;
const MAX_ITERATIONS: u64 = 1_000_000_000;

/// Google Benchmark's search for an iteration count whose run takes at least `MIN_TIME`, and that run's time.
fn find_iterations(benchmark: Benchmark, count: usize, parallel: bool) -> (u64, Duration) {
    let mut iterations = 1u64;
    loop {
        let elapsed = benchmark(count, iterations, parallel);
        let seconds = elapsed.as_secs_f64();
        if seconds >= MIN_TIME || iterations >= MAX_ITERATIONS {
            return (iterations, elapsed);
        }
        let multiplier = if seconds / MIN_TIME > 0.1 { MIN_TIME * 1.4 / seconds.max(1e-9) } else { 10.0 };
        let next = (iterations as f64 * multiplier).round() as u64;
        iterations = next.max(iterations + 1).min(MAX_ITERATIONS);
    }
}

fn median(mut values: Vec<f64>) -> f64 {
    values.sort_by(f64::total_cmp);
    let middle = values.len() / 2;
    if values.len() % 2 == 1 { values[middle] } else { (values[middle - 1] + values[middle]) / 2.0 }
}

struct Options {
    parallel: bool,
    sizes: Vec<usize>,
    repetitions: usize,
    out: String,
    threads: usize,
    /// Runs only the benchmarks whose names start with it.
    filter: Option<String>,
}

fn options() -> Options {
    let args: Vec<String> = std::env::args().collect();
    let value = |name: &str| args.iter().position(|arg| arg == name).map(|at| args[at + 1].clone());
    Options {
        parallel: value("--lane").as_deref() == Some("threads"),
        sizes: value("--sizes").expect("--sizes").split(',').map(|size| size.parse().expect("a count of entities")).collect(),
        repetitions: value("--repetitions").map_or(3, |n| n.parse().expect("a count of repetitions")),
        out: value("--out").expect("--out"),
        filter: value("--filter"),
        threads: value("--threads").map_or_else(|| std::thread::available_parallelism().map_or(1, |n| n.get()), |n| n.parse().expect("a count of threads")),
    }
}

fn main() {
    let options = options();
    ComputeTaskPool::get_or_init(|| TaskPoolBuilder::new().num_threads(if options.parallel { options.threads } else { 1 }).build());
    let benchmarks: Vec<(&str, Benchmark)> = if options.parallel { FRAME_BENCHMARKS.to_vec() } else { FRAME_BENCHMARKS.iter().chain(ENTITY_BENCHMARKS.iter()).copied().collect() };
    let mut entries = Vec::new();
    for (name, benchmark) in benchmarks {
        if options.filter.as_deref().is_some_and(|prefix| !name.starts_with(prefix)) {
            continue;
        }
        for &count in &options.sizes {
            let run_name = format!("{name}/{count}");
            // The first repetition finds the iteration count, which the others reuse, as Google Benchmark does.
            let (iterations, first) = find_iterations(benchmark, count, options.parallel);
            let mut times = vec![first.as_secs_f64() * 1e9 / iterations as f64];
            for _ in 1..options.repetitions {
                times.push(benchmark(count, iterations, options.parallel).as_secs_f64() * 1e9 / iterations as f64);
            }
            let time = median(times);
            println!("{run_name:<48} {time:>16.1} ns {iterations:>12}");
            entries.push(format!(
                "    {{\n      \"name\": \"{run_name}_median\",\n      \"run_name\": \"{run_name}\",\n      \"run_type\": \"aggregate\",\n      \"repetitions\": {},\n      \"aggregate_name\": \"median\",\n      \"iterations\": {iterations},\n      \"real_time\": {time},\n      \"time_unit\": \"ns\"\n    }}",
                options.repetitions
            ));
        }
    }
    let report = format!("{{\n  \"context\": {{}},\n  \"benchmarks\": [\n{}\n  ]\n}}\n", entries.join(",\n"));
    std::fs::write(&options.out, report).expect("the report is written");
}
