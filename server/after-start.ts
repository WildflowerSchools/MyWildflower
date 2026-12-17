// Work that should wait until the app is up. Getting ready is a busy minute on the live machine, and anything started
// in the middle of it (the Library's search index is 110 MB of numbers to read and parse) takes its time from the steps
// people are waiting on. A module hands such work here; server/index.ts runs it once the site is answering.

type Job = () => unknown;
let waiting: Job[] | null = [];

/** Run this once start-up has finished. Called after that moment, it runs right away. Errors are the job's to handle. */
export function afterStart(job: Job): void {
  if (waiting) waiting.push(job);
  else run(job);
}

/** Called once by server/index.ts when the app starts answering. */
export function startUpDone(): void {
  const jobs = waiting ?? [];
  waiting = null;
  // One at a time, with a gap, so the first requests are not queued behind all of them.
  jobs.forEach((job, i) => setTimeout(() => run(job), 500 * (i + 1)));
}

function run(job: Job): void {
  try {
    const r = job();
    if (r && typeof (r as Promise<unknown>).catch === "function") (r as Promise<unknown>).catch((e) => console.warn("[start] a job after start-up failed:", (e as Error).message));
  } catch (e) {
    console.warn("[start] a job after start-up failed:", (e as Error).message);
  }
}
