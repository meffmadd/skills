# .swipe-left

This folder belongs to the `swipe-left` agent skill. It holds a ranked list of possible simplifications of this repository, and the human's decisions about them.

- `candidates/<id>.json`: one candidate each: the code it points at, why it may be more than the code needs, and its `status` (`open`, `keep` or `remove`) and `chat`, which record the human's swipes, questions and answers.
- `settings.json`: the actions a left swipe can trigger, each a button `label` and the `prompt` the agent follows. Ask your agent to add, change or remove one.

A `remove` is a record of a decision, not a change to the code. Leave `status` and `chat` as the human made them; the skill's own scripts write both. `/swipe-left refresh` rebuilds the list and `/swipe-left` opens it to swipe. Deleting the folder loses the decisions and nothing else.
