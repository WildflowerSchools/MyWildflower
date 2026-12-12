// A member's own vote on a decision or a draft resolution, and the votes cast so far (Matt, Dec 11 2026: the app
// records the vote, and each board member's meeting page asks them to vote).
import type { Vote } from "./api";

const LABEL = { yes: "Yes", no: "No", abstain: "Abstain" } as const;

export function VoteBox({ votes, names, myId, open, onVote }: {
  votes: Vote[]; names: Record<string, string>; myId: string | null; open: boolean;
  onVote: (v: "yes" | "no" | "abstain" | null) => void;
}) {
  const mine = myId ? votes.find((v) => v.memberId === myId)?.vote ?? null : null;
  const count = (k: Vote["vote"]) => votes.filter((v) => v.vote === k).length;
  return (
    <div className="rounded-lg border border-[#F0F0F0] bg-white p-3 text-sm">
      {myId && open ? (
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="font-semibold">Your vote</span>
          {(["yes", "no", "abstain"] as const).map((k) => (
            <button key={k} className={`rounded-md border px-3 py-1 text-xs ${mine === k ? "border-[#007E77] bg-[#007E77] text-white" : "border-[#EAEAEA] bg-white text-[#1A1A1A]"}`} onClick={() => onVote(mine === k ? null : k)}>{LABEL[k]}</button>
          ))}
          {mine ? <span className="text-xs text-[#6B6B6B]">Click again to take it back.</span> : null}
        </div>
      ) : null}
      {votes.length ? (
        <p className="text-xs text-[#6B6B6B]">Votes in the app: {count("yes")} yes, {count("no")} no, {count("abstain")} abstaining ({votes.map((v) => `${names[v.memberId] ?? "a member"}: ${LABEL[v.vote].toLowerCase()}`).join(", ")}).</p>
      ) : <p className="text-xs text-[#6B6B6B]">{open ? "No votes in the app yet. Voting members can vote here, or the secretary records the count." : "No votes were cast in the app."}</p>}
    </div>
  );
}
