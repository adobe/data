# model

Todos: their labels, whether each is done, and their order.

The components are a todo's data. `Todo`, in `todo/`, is the archetype's TypeSpace: `Todo.components` is what a todo
spawns with, and its type is a todo's row. Its systems with input are what a user does: `Todo.add`, `Todo.toggle`,
`Todo.edit`, `Todo.remove`, `Todo.move`, `Todo.toggleAll`, `Todo.clearCompleted` and `Todo.generate`. They change data
and know nothing of the DOM; `Todo.ordered` lists the todos in order, and `Todo.byDoneInOrder` those done or not, in
order.
