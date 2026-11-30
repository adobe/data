// © 2026 Adobe. MIT License. See /LICENSE for details.
import { architectureOf } from "../index.js";

// A todos feature's model, a component and a system adding todos, and main, the app, running the system.
const files: Record<string, string> = {
    "features/todos/model/README.md": "# model\n\nThe todos' data.\n",
    "features/todos/model/index.ts": "export * from './component.title.js';\nexport * from './system.add-todo.js';\n",
    "features/todos/model/component.title.ts": "/** A todo's title. */\nexport const title = Symbol();\n",
    "features/todos/model/system.add-todo.ts": "import { System } from '@adobe/ecs';\n\n/** Adds a todo. */\nexport const addTodo: System = System.create({}, () => {});\n",
    "features/main/view/README.md": "# view\n\nThe app, starting the todos.\n",
    "features/main/view/index.ts": "export {};\n",
    "features/main/view/entry.page.ts": "import { addTodo } from '../../todos/model/index.js';\n\nworld.run(addTodo);\n\ndeclare const world: { run(system: unknown): void };\n",
};

export const main = async (): Promise<void> => {
    const map = await architectureOf(files, "todos");
    for (const [id, node] of Object.entries(map.nodes).sort(([a], [b]) => a.localeCompare(b))) {
        console.log(`${id}${node.parent === undefined ? "" : ` in ${node.parent}`}`);
    }
};
