# Stride task workspace

Project ID: 14
Board number: 11
Internal task id (tool calls only): 459

If this folder is selected in a chat and the user has not named another task, treat it as the assignment to execute this Stride task.

Read D:\ProductDev\stride\docs\agent-contracts\cli.md and run python D:\ProductDev\stride\stride.py task show 459 for the current title, description, dependencies, criteria, feedback, and review state. Do not rely on this file for mutable task details. If blocked_by is not empty, wait for prerequisites.

This folder is `.stride/11` — named by the board number, and renamed automatically when task numbers shift. In conversation call this task by its board number and title; the internal id is only for tool calls. Keep this task's notes, evidence, and other task files here. Copy a standalone deliverable into this folder with `task output add`. When the deliverable is not a standalone file, record the directory to open. Load stride-workbench from the Stride plugin and follow it: webpage/text/image/video → task page 查看, not filesystem paths in chat; installers/archives may use path / 打开路径. Keep only current outputs — after feedback, remove outdated outputs then add replacements; acceptance evidence may accumulate round by round. Make source changes in their proper project locations. Write acceptance evidence as the conclusion only, and leave the process in the conversation. Write the description, criteria and conclusion as concrete plain-language results: what the task makes, what each criterion verifies, what was observed; a test/build/scan pass is written as what it proves about the product, not as a command name plus pass counts. Verify the work, record that conclusion, check satisfied criteria, and submit through the task mode's normal Stride workflow. A reply about this task includes only [打开任务](https://stride.jeffrey-hub-private.com/projects/14?task=11). Do not also append the project link. Use this Chinese label.
