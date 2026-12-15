// Waits for the next thing the human does on the swipe page that needs the agent, prints it, and exits.
// Usage: node listen.ts <url>   (the URL serve.ts printed)
// Prints one of:
//   question <id>: <text>      answer it with answer.ts, then listen again
//   action <id> (<label>): <prompt>   do what the prompt says, report with answer.ts, then listen again
//   more                       the human wants another deck: refresh, then listen again
//   quiet                      nothing happened for a while: listen again
//   done ...                   the deck is swiped through and every question answered
//   gone                       the server is not running

export {};

const url = process.argv[2];
if (!url) {
  console.log("usage: node listen.ts <url printed by serve.ts>");
  process.exit(2);
}

let ev: { type: string; id?: string; title?: string; question?: string; label?: string; prompt?: string; removed?: string[]; kept?: string[] };
try {
  const res = await fetch(new URL("api/listen", url));
  ev = await res.json();
} catch {
  console.log("gone: the server is not running");
  process.exit(0);
}

const names = (ids: string[] = []) => ids.join(", ") || "none";
if (ev.type === "question") {
  console.log(`question ${ev.id}: ${ev.question}`);
  console.log(`card: .swipe-left/candidates/${ev.id}.json (${ev.title})`);
} else if (ev.type === "action") {
  console.log(`action ${ev.id} (${ev.label}): ${ev.prompt}`);
  console.log(`card: .swipe-left/candidates/${ev.id}.json (${ev.title})`);
} else if (ev.type === "more") {
  console.log("more: the human wants another deck. Run Refresh with this run's focus, then listen again.");
} else if (ev.type === "done") {
  console.log(`done. removed: ${names(ev.removed)}. kept: ${names(ev.kept)}.`);
} else {
  console.log("quiet: listen again");
}
