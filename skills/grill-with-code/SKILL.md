---
name: grill-with-code
description: A relentless interview to sharpen a plan or design, with every option shown as code.
disable-model-invocation: true
---

Call the Skill tool with "grilling", and run its rounds with these two changes.

**Show the options as code.** Wherever an option can be written as code, sketch it under the option: the type, signature, call site or diff it would mean, in this codebase's language and with its real names and files. Give each option of a question its own sketch of the same spot, so the user compares code rather than descriptions, and point your recommendation at one of them. Read the code you sketch against first. A sketch is short and shows only the lines that differ between the options; prose carries the questions code cannot express, such as a priority, a scope cut, or a name nothing uses yet.

**The conversation is the record.** Leave the repository untouched: the sketches live in your messages, and no ADR, glossary, notes or code file is written. The decisions stay in the chat until the user acts on them.
